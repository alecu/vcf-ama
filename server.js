const http = require("node:http");
const { spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

const HOST = process.env.HOST || "0.0.0.0";
const PORT = Number(process.env.PORT || 3000);
const MODERATOR_TOKEN = process.env.MODERATOR_TOKEN || "letmein";
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || "").trim().replace(/\/$/, "");
const DATA_DIR = path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "store.json");
const PUBLIC_DIR = path.join(__dirname, "public");

const initialStore = {
  event: {
    name: "Preguntas en Vivo | VCF Latam",
    description: "Mandá y votá las preguntas más valiosas para la entrevista de VCF Latam.",
    updatedAt: new Date().toISOString()
  },
  questions: [],
  votes: {}
};

let store = structuredClone(initialStore);
let writeQueue = Promise.resolve();
let runtimePublicBaseUrl = PUBLIC_BASE_URL;
let cloudflaredProcess = null;
let shuttingDown = false;

async function ensureStore() {
  await fs.mkdir(DATA_DIR, { recursive: true });

  try {
    const raw = await fs.readFile(DATA_FILE, "utf8");
    const parsed = JSON.parse(raw);
    store = {
      ...structuredClone(initialStore),
      ...parsed,
      questions: Array.isArray(parsed.questions) ? parsed.questions : [],
      votes: parsed.votes && typeof parsed.votes === "object" ? parsed.votes : {}
    };

    if (
      store.event?.name === "Live Interview Questions" ||
      store.event?.name === "VCF Latam Live Questions"
    ) {
      store.event.name = initialStore.event.name;
    }

    if (
      store.event?.description ===
        "Submit and upvote the most useful questions for the interview." ||
      store.event?.description ===
        "Submit and upvote the most useful questions for the VCF Latam interview."
    ) {
      store.event.description = initialStore.event.description;
    }
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw error;
    }

    await persistStore();
  }
}

function persistStore() {
  store.event.updatedAt = new Date().toISOString();
  writeQueue = writeQueue.then(() =>
    fs.writeFile(DATA_FILE, JSON.stringify(store, null, 2), "utf8")
  );
  return writeQueue;
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  response.end(JSON.stringify(payload));
}

function sendText(response, statusCode, text) {
  response.writeHead(statusCode, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store"
  });
  response.end(text);
}

function sanitizeQuestion(question) {
  return {
    id: question.id,
    text: question.text,
    author: question.author,
    createdAt: question.createdAt,
    updatedAt: question.updatedAt,
    status: question.status,
    pinned: Boolean(question.pinned),
    voteCount: Number(question.voteCount || 0)
  };
}

function getVisibleQuestions() {
  return store.questions
    .filter((question) => question.status !== "hidden")
    .sort(compareQuestions)
    .map(sanitizeQuestion);
}

function getModeratorQuestions() {
  return store.questions.slice().sort(compareQuestions).map(sanitizeQuestion);
}

function compareQuestions(left, right) {
  if (Boolean(left.pinned) !== Boolean(right.pinned)) {
    return left.pinned ? -1 : 1;
  }

  if ((right.voteCount || 0) !== (left.voteCount || 0)) {
    return (right.voteCount || 0) - (left.voteCount || 0);
  }

  return new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime();
}

function getJoinUrls(request) {
  const requestHost = request.headers["x-forwarded-host"] || request.headers.host;
  const urls = new Set();

  if (runtimePublicBaseUrl) {
    urls.add(runtimePublicBaseUrl);
  }

  if (requestHost) {
    urls.add(`http://${requestHost}`);
  }

  Object.values(os.networkInterfaces()).forEach((entries) => {
    (entries || []).forEach((entry) => {
      if (entry && entry.family === "IPv4" && !entry.internal) {
        urls.add(`http://${entry.address}:${PORT}`);
      }
    });
  });

  urls.add(`http://localhost:${PORT}`);
  urls.add(`http://127.0.0.1:${PORT}`);

  return [...urls];
}

function updateRuntimePublicBaseUrl(candidateUrl) {
  if (!candidateUrl) {
    return;
  }

  runtimePublicBaseUrl = candidateUrl.replace(/\/$/, "");
  console.log(`Public join URL: ${runtimePublicBaseUrl}`);
}

function watchCloudflaredStream(stream) {
  let buffer = "";

  stream.on("data", (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || "";

    lines.forEach((line) => {
      const match = line.match(/https:\/\/[a-z0-9.-]+\.trycloudflare\.com/i);
      if (match) {
        updateRuntimePublicBaseUrl(match[0]);
      }
    });
  });
}

function startCloudflareQuickTunnel() {
  if (PUBLIC_BASE_URL) {
    return;
  }

  cloudflaredProcess = spawn(
    "cloudflared",
    ["tunnel", "--url", `http://127.0.0.1:${PORT}`],
    {
      stdio: ["ignore", "pipe", "pipe"]
    }
  );

  cloudflaredProcess.on("error", (error) => {
    console.error("Could not start cloudflared:", error.message);
  });

  cloudflaredProcess.on("exit", (code, signal) => {
    if (!shuttingDown) {
      console.error(`cloudflared stopped unexpectedly (code: ${code}, signal: ${signal})`);
    }
    cloudflaredProcess = null;
  });

  watchCloudflaredStream(cloudflaredProcess.stdout);
  watchCloudflaredStream(cloudflaredProcess.stderr);
  console.log("Starting Cloudflare Quick Tunnel...");
}

function stopCloudflareQuickTunnel() {
  if (cloudflaredProcess && !cloudflaredProcess.killed) {
    cloudflaredProcess.kill("SIGTERM");
  }
}

function attachShutdownHandlers(server) {
  const handleSignal = (signal) => {
    if (shuttingDown) {
      return;
    }

    shuttingDown = true;
    stopCloudflareQuickTunnel();
    server.close(() => {
      process.exit(0);
    });

    setTimeout(() => {
      process.exit(0);
    }, 1_000).unref();
  };

  process.on("SIGINT", handleSignal);
  process.on("SIGTERM", handleSignal);
}

function parseRequestBody(request) {
  return new Promise((resolve, reject) => {
    let body = "";

    request.on("data", (chunk) => {
      body += chunk;

      if (body.length > 1_000_000) {
        reject(new Error("Request body too large"));
        request.destroy();
      }
    });

    request.on("end", () => {
      if (!body) {
        resolve({});
        return;
      }

      try {
        resolve(JSON.parse(body));
      } catch (error) {
        reject(new Error("Invalid JSON body"));
      }
    });

    request.on("error", reject);
  });
}

function getDeviceId(request) {
  const deviceId = request.headers["x-device-id"];
  if (typeof deviceId === "string" && deviceId.trim()) {
    return deviceId.trim().slice(0, 100);
  }
  return null;
}

function checkModerator(request) {
  const authHeader = request.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return false;
  }

  const token = authHeader.slice("Bearer ".length).trim();
  return token === MODERATOR_TOKEN;
}

async function serveStatic(requestPath, response) {
  const normalized = requestPath === "/" ? "/index.html" : requestPath;
  const safePath = path.normalize(normalized).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(PUBLIC_DIR, safePath);

  if (!filePath.startsWith(PUBLIC_DIR)) {
    sendText(response, 403, "Forbidden");
    return;
  }

  try {
    const content = await fs.readFile(filePath);
    const extension = path.extname(filePath).toLowerCase();
    const contentType =
      {
        ".html": "text/html; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".js": "application/javascript; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".svg": "image/svg+xml",
        ".png": "image/png",
        ".ico": "image/x-icon"
      }[extension] || "application/octet-stream";

    response.writeHead(200, {
      "Content-Type": contentType,
      "Cache-Control": "no-store"
    });
    response.end(content);
  } catch (error) {
    if (error.code === "ENOENT") {
      sendText(response, 404, "Not found");
      return;
    }

    console.error("Static file error:", error);
    sendText(response, 500, "Internal server error");
  }
}

async function handleApi(request, response, url) {
  if (request.method === "GET" && url.pathname === "/api/health") {
    sendJson(response, 200, { ok: true, updatedAt: store.event.updatedAt });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/questions") {
    sendJson(response, 200, {
      event: store.event,
      questions: getVisibleQuestions()
    });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/share") {
    sendJson(response, 200, {
      event: store.event,
      joinUrls: getJoinUrls(request)
    });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/questions") {
    const body = await parseRequestBody(request);
    const text = typeof body.text === "string" ? body.text.trim() : "";
    const author = typeof body.author === "string" ? body.author.trim() : "";

    if (text.length < 8 || text.length > 280) {
      sendJson(response, 400, {
        error: "Las preguntas deben tener entre 8 y 280 caracteres."
      });
      return;
    }

    const duplicate = store.questions.find(
      (question) => question.text.toLowerCase() === text.toLowerCase()
    );

    if (duplicate) {
      sendJson(response, 409, {
        error: "Esa pregunta ya existe.",
        question: sanitizeQuestion(duplicate)
      });
      return;
    }

    const now = new Date().toISOString();
    const question = {
      id: crypto.randomUUID(),
      text,
      author: author.slice(0, 40) || "Anonymous",
      createdAt: now,
      updatedAt: now,
      status: "open",
      pinned: false,
      voteCount: 0
    };

    store.questions.push(question);
    await persistStore();

    sendJson(response, 201, { question: sanitizeQuestion(question) });
    return;
  }

  if (request.method === "POST" && url.pathname.match(/^\/api\/questions\/[^/]+\/vote$/)) {
    const id = url.pathname.split("/")[3];
    const deviceId = getDeviceId(request);

    if (!deviceId) {
      sendJson(response, 400, { error: "Hace falta un identificador de dispositivo para votar." });
      return;
    }

    const question = store.questions.find((item) => item.id === id);
    if (!question || question.status === "hidden") {
      sendJson(response, 404, { error: "No encontramos esa pregunta." });
      return;
    }

    const votesForDevice = store.votes[deviceId] || [];
    const hasVoted = votesForDevice.includes(id);

    if (hasVoted) {
      store.votes[deviceId] = votesForDevice.filter((questionId) => questionId !== id);
      question.voteCount = Math.max(0, Number(question.voteCount || 0) - 1);
    } else {
      store.votes[deviceId] = [...votesForDevice, id];
      question.voteCount = Number(question.voteCount || 0) + 1;
    }

    question.updatedAt = new Date().toISOString();
    await persistStore();

    sendJson(response, 200, {
      question: sanitizeQuestion(question),
      hasVoted: !hasVoted
    });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/admin/questions") {
    if (!checkModerator(request)) {
      sendJson(response, 401, { error: "Unauthorized" });
      return;
    }

    sendJson(response, 200, {
      event: store.event,
      joinUrls: getJoinUrls(request),
      questions: getModeratorQuestions()
    });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/admin/export") {
    if (!checkModerator(request)) {
      sendJson(response, 401, { error: "Unauthorized" });
      return;
    }

    sendJson(response, 200, {
      event: store.event,
      exportedAt: new Date().toISOString(),
      questions: getModeratorQuestions(),
      votes: store.votes
    });
    return;
  }

  if (
    request.method === "PATCH" &&
    url.pathname.match(/^\/api\/admin\/questions\/[^/]+$/)
  ) {
    if (!checkModerator(request)) {
      sendJson(response, 401, { error: "Unauthorized" });
      return;
    }

    const id = url.pathname.split("/")[4];
    const question = store.questions.find((item) => item.id === id);

    if (!question) {
      sendJson(response, 404, { error: "Question not found." });
      return;
    }

    const body = await parseRequestBody(request);
    const allowedStatuses = new Set(["open", "asked", "hidden"]);

    if (body.status && allowedStatuses.has(body.status)) {
      question.status = body.status;
    }

    if (typeof body.pinned === "boolean") {
      question.pinned = body.pinned;
    }

    question.updatedAt = new Date().toISOString();
    await persistStore();

    sendJson(response, 200, { question: sanitizeQuestion(question) });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/admin/reset") {
    if (!checkModerator(request)) {
      sendJson(response, 401, { error: "Unauthorized" });
      return;
    }

    const body = await parseRequestBody(request);
    if (body.confirm !== "RESET") {
      sendJson(response, 400, { error: "Reset confirmation failed." });
      return;
    }

    store.questions = [];
    store.votes = {};
    await persistStore();

    sendJson(response, 200, { ok: true, event: store.event });
    return;
  }

  sendJson(response, 404, { error: "Not found" });
}

async function handleRequest(request, response) {
  const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);

  try {
    if (url.pathname.startsWith("/api/")) {
      await handleApi(request, response, url);
      return;
    }

    await serveStatic(url.pathname, response);
  } catch (error) {
    console.error("Request error:", error);
    sendJson(response, 500, { error: "Internal server error" });
  }
}

async function main() {
  await ensureStore();

  const server = http.createServer((request, response) => {
    handleRequest(request, response);
  });

  server.listen(PORT, HOST, () => {
    console.log(`Question board running on http://${HOST}:${PORT}`);
    console.log(`Moderator token: ${MODERATOR_TOKEN}`);
    if (PUBLIC_BASE_URL) {
      console.log(`Public join URL: ${PUBLIC_BASE_URL}`);
    }
    startCloudflareQuickTunnel();
  });

  attachShutdownHandlers(server);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
