import { handleAdminQuestions } from "../lib/handlers.js";

export function GET(request) {
  return handleAdminQuestions(request);
}
