import { handleAdminReset } from "../lib/handlers.js";

export function POST(request) {
  return handleAdminReset(request);
}
