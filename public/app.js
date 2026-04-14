const questionForm = document.querySelector("#question-form");
const questionInput = document.querySelector("#question");
const authorInput = document.querySelector("#author");
const formMessage = document.querySelector("#form-message");
const questionList = document.querySelector("#question-list");
const questionTemplate = document.querySelector("#question-template");
const eventName = document.querySelector("#event-name");
const eventDescription = document.querySelector("#event-description");

const DEVICE_KEY = "vcf-device-id";
const VOTES_KEY = "vcf-voted-questions";

function getDeviceId() {
  let deviceId = localStorage.getItem(DEVICE_KEY);

  if (!deviceId) {
    deviceId = crypto.randomUUID();
    localStorage.setItem(DEVICE_KEY, deviceId);
  }

  return deviceId;
}

function getVotes() {
  try {
    return JSON.parse(localStorage.getItem(VOTES_KEY) || "[]");
  } catch (error) {
    return [];
  }
}

function setVotes(votes) {
  localStorage.setItem(VOTES_KEY, JSON.stringify(votes));
}

function setFormMessage(text, type = "") {
  formMessage.textContent = text;
  formMessage.className = `form-message ${type}`.trim();
}

function formatStatus(question) {
  if (question.status === "asked") {
    return { label: "Hecha", value: "asked" };
  }

  if (question.pinned) {
    return { label: "Destacada", value: "starred" };
  }

  return { label: "Abierta", value: "open" };
}

function renderQuestions(questions) {
  questionList.innerHTML = "";
  const votedIds = new Set(getVotes());

  if (!questions.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "Todav\u00eda no hay preguntas. Sum\u00e1 la primera.";
    questionList.append(empty);
    return;
  }

  questions.forEach((question) => {
    const fragment = questionTemplate.content.cloneNode(true);
    const item = fragment.querySelector(".question-item");
    const voteButton = fragment.querySelector(".vote-button");
    const voteCount = fragment.querySelector(".vote-count");
    const statusTag = fragment.querySelector(".question-status");
    const status = formatStatus(question);

    fragment.querySelector(".question-author").textContent = question.author;
    fragment.querySelector(".question-text").textContent = question.text;
    statusTag.textContent = status.label;
    statusTag.dataset.status = status.value;
    voteCount.textContent = question.voteCount;
    voteButton.dataset.id = question.id;
    voteButton.setAttribute(
      "aria-label",
      votedIds.has(question.id) ? "Sacar voto de la pregunta" : "Votar pregunta"
    );

    if (votedIds.has(question.id)) {
      voteButton.classList.add("voted");
    }

    voteButton.addEventListener("click", () => toggleVote(question.id, voteButton));
    item.dataset.id = question.id;
    questionList.append(fragment);
  });
}

async function loadQuestions() {
  const response = await fetch("/api/questions", { cache: "no-store" });
  const payload = await response.json();
  if (payload.event) {
    eventName.textContent = payload.event.name;
    eventDescription.textContent = payload.event.description;
    document.title = `${payload.event.name} | VCF Latam`;
  }
  renderQuestions(payload.questions || []);
}

async function toggleVote(questionId, button) {
  button.disabled = true;

  try {
    const response = await fetch(`/api/questions/${questionId}/vote`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Device-ID": getDeviceId()
      }
    });
    const payload = await response.json();

    if (!response.ok) {
      throw new Error(payload.error || "No pudimos actualizar tu voto.");
    }

    const votes = new Set(getVotes());
    if (payload.hasVoted) {
      votes.add(questionId);
    } else {
      votes.delete(questionId);
    }
    setVotes([...votes]);
    await loadQuestions();
  } catch (error) {
    setFormMessage(error.message, "error");
  } finally {
    button.disabled = false;
  }
}

questionForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  setFormMessage("");

  try {
    const response = await fetch("/api/questions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        author: authorInput.value,
        text: questionInput.value
      })
    });
    const payload = await response.json();

    if (!response.ok) {
      throw new Error(payload.error || "No pudimos enviar tu pregunta.");
    }

    questionForm.reset();
    setFormMessage("Tu pregunta ya est\u00e1 publicada en el tablero.", "success");
    await loadQuestions();
  } catch (error) {
    setFormMessage(error.message, "error");
  }
});

loadQuestions().catch((error) => {
  setFormMessage(error.message || "No pudimos cargar las preguntas.", "error");
});

setInterval(() => {
  loadQuestions().catch(() => {});
}, 7000);
