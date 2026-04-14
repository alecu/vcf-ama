import {
  createQuestionFromRequest,
  ensureModerator,
  exportBoard,
  getAdminQuestions,
  getEvent,
  getJoinUrls,
  getVisibleQuestions,
  resetBoard,
  toggleVoteFromRequest,
  updateQuestionFromRequest
} from "./store.js";
import { errorResponse, HttpError, jsonResponse } from "./http.js";

export async function handleHealth() {
  try {
    const event = await getEvent();
    return jsonResponse({ ok: true, updatedAt: event.updatedAt });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleQuestions(request) {
  try {
    if (request.method === "GET") {
      const [event, questions] = await Promise.all([getEvent(), getVisibleQuestions()]);
      return jsonResponse({ event, questions });
    }

    if (request.method === "POST") {
      const question = await createQuestionFromRequest(request);
      return jsonResponse({ question }, 201);
    }

    throw new HttpError(405, "Method not allowed");
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleShare(request) {
  try {
    const event = await getEvent();
    return jsonResponse({
      event,
      joinUrls: getJoinUrls(request)
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleQuestionVote(request, questionId) {
  try {
    if (request.method !== "POST") {
      throw new HttpError(405, "Method not allowed");
    }

    return jsonResponse(await toggleVoteFromRequest(request, questionId));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleAdminQuestions(request) {
  try {
    ensureModerator(request);
    const [event, questions] = await Promise.all([getEvent(), getAdminQuestions()]);
    return jsonResponse({
      event,
      joinUrls: getJoinUrls(request),
      questions
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleAdminQuestion(request, questionId) {
  try {
    if (request.method !== "PATCH") {
      throw new HttpError(405, "Method not allowed");
    }

    const question = await updateQuestionFromRequest(request, questionId);
    return jsonResponse({ question });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleAdminExport(request) {
  try {
    return jsonResponse(await exportBoard(request));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleAdminReset(request) {
  try {
    if (request.method !== "POST") {
      throw new HttpError(405, "Method not allowed");
    }

    return jsonResponse(await resetBoard(request));
  } catch (error) {
    return errorResponse(error);
  }
}
