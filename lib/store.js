import crypto from "node:crypto";
import { DEFAULT_EVENT, MODERATOR_TOKEN, PUBLIC_BASE_URL } from "./constants.js";
import { query, withTransaction } from "./db.js";
import { HttpError, getOrigin, parseJson, requireModerator } from "./http.js";

function toIso(value) {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapQuestion(row) {
  return {
    id: row.id,
    text: row.text,
    author: row.author,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    status: row.status,
    pinned: Boolean(row.pinned),
    voteCount: Number(row.vote_count || 0)
  };
}

function questionOrderSql(includeHidden = false) {
  return `
    SELECT
      q.id,
      q.text,
      q.author,
      q.created_at,
      q.updated_at,
      q.status,
      q.pinned,
      COALESCE(COUNT(v.question_id), 0)::INT AS vote_count
    FROM questions q
    LEFT JOIN votes v ON v.question_id = q.id
    ${includeHidden ? "" : "WHERE q.status <> 'hidden'"}
    GROUP BY q.id
    ORDER BY q.pinned DESC, vote_count DESC, q.created_at ASC
  `;
}

export async function getEvent() {
  const result = await query(
    "SELECT name, description, updated_at FROM event_config WHERE id = 1 LIMIT 1"
  );
  const row = result.rows[0] || {
    name: DEFAULT_EVENT.name,
    description: DEFAULT_EVENT.description,
    updated_at: new Date().toISOString()
  };

  return {
    name: row.name,
    description: row.description,
    updatedAt: toIso(row.updated_at)
  };
}

export function getJoinUrls(request) {
  const urls = new Set();

  if (PUBLIC_BASE_URL) {
    urls.add(PUBLIC_BASE_URL);
  }

  urls.add(getOrigin(request));

  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    urls.add(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
  }

  return [...urls];
}

export async function getVisibleQuestions() {
  const result = await query(questionOrderSql(false));
  return result.rows.map(mapQuestion);
}

export async function getAdminQuestions() {
  const result = await query(questionOrderSql(true));
  return result.rows.map(mapQuestion);
}

export async function createQuestionFromRequest(request) {
  const body = await parseJson(request);
  const text = typeof body.text === "string" ? body.text.trim() : "";
  const author = typeof body.author === "string" ? body.author.trim() : "";

  if (text.length < 8 || text.length > 280) {
    throw new HttpError(400, "Las preguntas deben tener entre 8 y 280 caracteres.");
  }

  const duplicateResult = await query(
    `
      SELECT q.id, q.text, q.author, q.created_at, q.updated_at, q.status, q.pinned,
             COALESCE(COUNT(v.question_id), 0)::INT AS vote_count
      FROM questions q
      LEFT JOIN votes v ON v.question_id = q.id
      WHERE LOWER(q.text) = LOWER($1)
      GROUP BY q.id
      LIMIT 1
    `,
    [text]
  );

  if (duplicateResult.rows[0]) {
    throw new HttpError(409, "Esa pregunta ya existe.");
  }

  const id = crypto.randomUUID();
  const result = await query(
    `
      INSERT INTO questions (id, text, author, status, pinned)
      VALUES ($1, $2, $3, 'open', FALSE)
      RETURNING id, text, author, created_at, updated_at, status, pinned, 0::INT AS vote_count
    `,
    [id, text, author.slice(0, 40) || "Anónimo"]
  );

  return mapQuestion(result.rows[0]);
}

export async function toggleVoteFromRequest(request, questionId) {
  const deviceId = request.headers.get("x-device-id");

  if (!deviceId || !deviceId.trim()) {
    throw new HttpError(400, "Hace falta un identificador de dispositivo para votar.");
  }

  return withTransaction(async (client) => {
    const questionResult = await client.query(
      "SELECT id, status FROM questions WHERE id = $1 FOR UPDATE",
      [questionId]
    );
    const question = questionResult.rows[0];

    if (!question || question.status === "hidden") {
      throw new HttpError(404, "No encontramos esa pregunta.");
    }

    const existingVote = await client.query(
      "SELECT 1 FROM votes WHERE question_id = $1 AND device_id = $2",
      [questionId, deviceId.trim().slice(0, 100)]
    );

    let hasVoted;
    if (existingVote.rows[0]) {
      await client.query("DELETE FROM votes WHERE question_id = $1 AND device_id = $2", [
        questionId,
        deviceId.trim().slice(0, 100)
      ]);
      hasVoted = false;
    } else {
      await client.query(
        "INSERT INTO votes (question_id, device_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
        [questionId, deviceId.trim().slice(0, 100)]
      );
      hasVoted = true;
    }

    const updatedQuestion = await client.query(
      `
        SELECT
          q.id,
          q.text,
          q.author,
          q.created_at,
          q.updated_at,
          q.status,
          q.pinned,
          COALESCE(COUNT(v.question_id), 0)::INT AS vote_count
        FROM questions q
        LEFT JOIN votes v ON v.question_id = q.id
        WHERE q.id = $1
        GROUP BY q.id
      `,
      [questionId]
    );

    return {
      question: mapQuestion(updatedQuestion.rows[0]),
      hasVoted
    };
  });
}

export function ensureModerator(request) {
  requireModerator(request, MODERATOR_TOKEN);
}

export async function updateQuestionFromRequest(request, questionId) {
  ensureModerator(request);
  const body = await parseJson(request);
  const allowedStatuses = new Set(["open", "asked", "hidden"]);

  const result = await query(
    `
      UPDATE questions
      SET
        status = CASE
          WHEN $2::TEXT IS NOT NULL AND $2 = ANY(ARRAY['open', 'asked', 'hidden']) THEN $2
          ELSE status
        END,
        pinned = CASE
          WHEN $3::BOOLEAN IS NULL THEN pinned
          ELSE $3
        END,
        updated_at = NOW()
      WHERE id = $1
      RETURNING id
    `,
    [
      questionId,
      typeof body.status === "string" && allowedStatuses.has(body.status) ? body.status : null,
      typeof body.pinned === "boolean" ? body.pinned : null
    ]
  );

  if (!result.rows[0]) {
    throw new HttpError(404, "Question not found.");
  }

  const questionResult = await query(
    `
      SELECT
        q.id,
        q.text,
        q.author,
        q.created_at,
        q.updated_at,
        q.status,
        q.pinned,
        COALESCE(COUNT(v.question_id), 0)::INT AS vote_count
      FROM questions q
      LEFT JOIN votes v ON v.question_id = q.id
      WHERE q.id = $1
      GROUP BY q.id
    `,
    [questionId]
  );

  return mapQuestion(questionResult.rows[0]);
}

export async function exportBoard(request) {
  ensureModerator(request);
  const [event, questionsResult, votesResult] = await Promise.all([
    getEvent(),
    query(questionOrderSql(true)),
    query("SELECT device_id, question_id FROM votes ORDER BY device_id, created_at ASC")
  ]);

  const votes = {};
  votesResult.rows.forEach((row) => {
    if (!votes[row.device_id]) {
      votes[row.device_id] = [];
    }
    votes[row.device_id].push(row.question_id);
  });

  return {
    event,
    exportedAt: new Date().toISOString(),
    questions: questionsResult.rows.map(mapQuestion),
    votes
  };
}

export async function resetBoard(request) {
  ensureModerator(request);
  const body = await parseJson(request);

  if (body.confirm !== "RESET") {
    throw new HttpError(400, "Reset confirmation failed.");
  }

  await withTransaction(async (client) => {
    await client.query("DELETE FROM votes");
    await client.query("DELETE FROM questions");
  });

  return {
    ok: true,
    event: await getEvent()
  };
}
