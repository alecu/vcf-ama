import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ensureSchema, withTransaction } from "../lib/db.js";
import { DEFAULT_EVENT } from "../lib/constants.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const storePath = path.join(__dirname, "..", "data", "store.json");

async function main() {
  await ensureSchema();

  const raw = await fs.readFile(storePath, "utf8");
  const store = JSON.parse(raw);

  await withTransaction(async (client) => {
    await client.query("DELETE FROM votes");
    await client.query("DELETE FROM questions");
    await client.query(
      `
        INSERT INTO event_config (id, name, description)
        VALUES (1, $1, $2)
        ON CONFLICT (id)
        DO UPDATE SET
          name = EXCLUDED.name,
          description = EXCLUDED.description,
          updated_at = NOW()
      `,
      [
        store.event?.name || DEFAULT_EVENT.name,
        store.event?.description || DEFAULT_EVENT.description
      ]
    );

    for (const question of store.questions || []) {
      await client.query(
        `
          INSERT INTO questions (id, text, author, created_at, updated_at, status, pinned)
          VALUES ($1, $2, $3, $4, $5, $6, $7)
        `,
        [
          question.id,
          question.text,
          question.author,
          question.createdAt,
          question.updatedAt,
          question.status,
          Boolean(question.pinned)
        ]
      );
    }

    for (const [deviceId, questionIds] of Object.entries(store.votes || {})) {
      for (const questionId of questionIds) {
        await client.query(
          "INSERT INTO votes (question_id, device_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
          [questionId, deviceId]
        );
      }
    }
  });

  console.log("Store import completed.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
