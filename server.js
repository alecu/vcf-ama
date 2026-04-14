import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  handleAdminExport,
  handleAdminQuestion,
  handleAdminQuestions,
  handleAdminReset,
  handleHealth,
  handleQuestionVote,
  handleQuestions,
  handleShare
} from "./lib/handlers.js";
import { HttpError, errorResponse } from "./lib/http.js";
import { MODERATOR_TOKEN } from "./lib/constants.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");
const HOST = process.env.HOST || "0.0.0.0";
const PORT = Number(process.env.PORT || 3000);

function getContentType(filePath) {
  const extension = path.extname(filePath).toLowerCase();

  return (
    {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "application/javascript; charset=utf-8",
      ".json": "application/json; charset=utf-8",
      ".svg": "image/svg+xml"
    }[extension] || "application/octet-stream"
  );
}

async function serveStatic(requestPath) {
  const normalized = requestPath === "/" ? "/index.html" : requestPath;
  const safePath = path.normalize(normalized).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(PUBLIC_DIR, safePath);

  if (!filePath.startsWith(PUBLIC_DIR)) {
    return new Response("Forbidden", { status: 403 });
  }

  try {
    const content = await fs.readFile(filePath);
    return new Response(content, {
      status: 200,
      headers: {
        "Content-Type": getContentType(filePath),
        "Cache-Control": "no-store"
      }
    });
  } catch (error) {
    if (error.code === "ENOENT") {
      return new Response("Not found", { status: 404 });
    }

    return new Response("Internal server error", { status: 500 });
  }
}

async function routeApi(request) {
  const url = new URL(request.url);

  if (request.method === "GET" && url.pathname === "/api/health") {
    return handleHealth();
  }

  if (url.pathname === "/api/questions") {
    return handleQuestions(request);
  }

  if (request.method === "GET" && url.pathname === "/api/share") {
    return handleShare(request);
  }

  const voteMatch = url.pathname.match(/^\/api\/questions\/([^/]+)\/vote$/);
  if (voteMatch) {
    return handleQuestionVote(request, voteMatch[1]);
  }

  if (request.method === "GET" && url.pathname === "/api/admin/questions") {
    return handleAdminQuestions(request);
  }

  if (request.method === "GET" && url.pathname === "/api/admin/export") {
    return handleAdminExport(request);
  }

  const adminQuestionMatch = url.pathname.match(/^\/api\/admin\/questions\/([^/]+)$/);
  if (adminQuestionMatch) {
    return handleAdminQuestion(request, adminQuestionMatch[1]);
  }

  if (request.method === "POST" && url.pathname === "/api/admin/reset") {
    return handleAdminReset(request);
  }

  return errorResponse(new HttpError(404, "Not found"));
}

async function nodeRequestToWebRequest(request) {
  const chunks = [];

  for await (const chunk of request) {
    chunks.push(chunk);
  }

  const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined;
  const headers = new Headers();

  Object.entries(request.headers).forEach(([key, value]) => {
    if (Array.isArray(value)) {
      value.forEach((entry) => headers.append(key, entry));
    } else if (typeof value === "string") {
      headers.set(key, value);
    }
  });

  return new Request(`http://${request.headers.host || `localhost:${PORT}`}${request.url}`, {
    method: request.method,
    headers,
    body
  });
}

async function sendWebResponse(response, nodeResponse) {
  nodeResponse.writeHead(response.status, Object.fromEntries(response.headers.entries()));

  if (!response.body) {
    nodeResponse.end();
    return;
  }

  const arrayBuffer = await response.arrayBuffer();
  nodeResponse.end(Buffer.from(arrayBuffer));
}

const server = http.createServer(async (request, response) => {
  try {
    const webRequest = await nodeRequestToWebRequest(request);
    const url = new URL(webRequest.url);

    const webResponse = url.pathname.startsWith("/api/")
      ? await routeApi(webRequest)
      : await serveStatic(url.pathname);

    await sendWebResponse(webResponse, response);
  } catch (error) {
    console.error(error);
    response.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify({ error: "Internal server error" }));
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Question board running on http://${HOST}:${PORT}`);
  console.log(`Moderator token: ${MODERATOR_TOKEN}`);
});
