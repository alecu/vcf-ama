import { HttpError, errorResponse } from "../lib/http.js";
import { handleQuestionVote } from "../lib/handlers.js";

export async function POST(request) {
  try {
    const url = new URL(request.url);
    const questionId = url.searchParams.get("id");

    if (!questionId) {
      throw new HttpError(400, "Question id is required.");
    }

    return await handleQuestionVote(request, questionId);
  } catch (error) {
    return errorResponse(error);
  }
}
