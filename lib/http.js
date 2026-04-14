export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

export function jsonResponse(payload, status = 200) {
  return Response.json(payload, {
    status,
    headers: {
      "Cache-Control": "no-store"
    }
  });
}

export function errorResponse(error) {
  if (error instanceof HttpError) {
    return jsonResponse({ error: error.message }, error.status);
  }

  console.error(error);
  return jsonResponse({ error: "Internal server error" }, 500);
}

export async function parseJson(request) {
  const contentLength = request.headers.get("content-length");

  if (!contentLength || contentLength === "0") {
    return {};
  }

  try {
    return await request.json();
  } catch (error) {
    throw new HttpError(400, "Invalid JSON body");
  }
}

export function getOrigin(request) {
  const forwardedProto = request.headers.get("x-forwarded-proto");
  const forwardedHost = request.headers.get("x-forwarded-host");

  if (forwardedProto && forwardedHost) {
    return `${forwardedProto}://${forwardedHost}`;
  }

  return new URL(request.url).origin;
}

export function requireModerator(request, expectedToken) {
  const authorization = request.headers.get("authorization") || "";
  if (!authorization.startsWith("Bearer ")) {
    throw new HttpError(401, "Unauthorized");
  }

  const token = authorization.slice("Bearer ".length).trim();
  if (token !== expectedToken) {
    throw new HttpError(401, "Unauthorized");
  }
}
