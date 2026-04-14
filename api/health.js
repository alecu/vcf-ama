import { handleHealth } from "../lib/handlers.js";

export function GET() {
  return handleHealth();
}
