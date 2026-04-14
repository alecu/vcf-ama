import { handleShare } from "../lib/handlers.js";

export function GET(request) {
  return handleShare(request);
}
