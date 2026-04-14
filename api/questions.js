import { handleQuestions } from "../lib/handlers.js";

export function GET(request) {
  return handleQuestions(request);
}

export function POST(request) {
  return handleQuestions(request);
}
