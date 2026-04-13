const presenterEventName = document.querySelector("#presenter-event-name");
const presenterEventDescription = document.querySelector("#presenter-event-description");
const presenterJoinUrl = document.querySelector("#presenter-join-url");
const presenterQr = document.querySelector("#presenter-qr");
const presenterList = document.querySelector("#presenter-list");
const presenterTemplate = document.querySelector("#presenter-question-template");

function chooseJoinUrl(urls) {
  if (!urls.length) {
    return window.location.origin;
  }

  return urls[0];
}

function formatStatus(question) {
  if (question.status === "asked") {
    return { label: "Hecha", value: "asked" };
  }

  return { label: "Abierta", value: "open" };
}

function renderJoinPanel(joinUrls) {
  const joinUrl = chooseJoinUrl(joinUrls);
  presenterJoinUrl.textContent = joinUrl;
  presenterQr.className = "qr-code presenter-qr";
  window.VCFQr.render(presenterQr, joinUrl);
}

function renderQuestions(questions) {
  presenterList.innerHTML = "";
  const topQuestions = questions.slice(0, 8);

  if (!topQuestions.length) {
    presenterList.innerHTML =
      '<div class="empty-state presenter-empty">Las preguntas van a aparecer ac\u00e1 a medida que participe la audiencia.</div>';
    return;
  }

  topQuestions.forEach((question, index) => {
    const fragment = presenterTemplate.content.cloneNode(true);
    const status = formatStatus(question);
    const statusTag = fragment.querySelector(".question-status");
    const moderatorBadge = fragment.querySelector(".presenter-moderator-badge");

    fragment.querySelector(".presenter-question-rank").textContent = String(index + 1).padStart(2, "0");
    fragment.querySelector(".question-author").textContent = question.author;
    fragment.querySelector(".presenter-question-text").textContent = question.text;
    fragment.querySelector(".presenter-vote-count").textContent = question.voteCount;
    statusTag.textContent = status.label;
    statusTag.dataset.status = status.value;
    moderatorBadge.hidden = !question.pinned;

    presenterList.append(fragment);
  });
}

async function loadPresenterData() {
  const [questionsResponse, shareResponse] = await Promise.all([
    fetch("/api/questions", { cache: "no-store" }),
    fetch("/api/share", { cache: "no-store" })
  ]);
  const questionsPayload = await questionsResponse.json();
  const sharePayload = await shareResponse.json();

  if (!questionsResponse.ok) {
    throw new Error(questionsPayload.error || "No pudimos cargar la vista de presentaci\u00f3n.");
  }

  if (!shareResponse.ok) {
    throw new Error(sharePayload.error || "No pudimos cargar el c\u00f3digo QR.");
  }

  if (questionsPayload.event) {
    presenterEventName.textContent = questionsPayload.event.name;
    presenterEventDescription.textContent = questionsPayload.event.description;
    document.title = `${questionsPayload.event.name} | VCF Latam`;
  }

  renderJoinPanel(sharePayload.joinUrls || []);
  renderQuestions(questionsPayload.questions || []);
}

loadPresenterData().catch((error) => {
  presenterList.innerHTML = `<div class="empty-state presenter-empty">${error.message}</div>`;
});

setInterval(() => {
  loadPresenterData().catch(() => {});
}, 7000);
