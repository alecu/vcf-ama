const loginForm = document.querySelector("#login-form");
const tokenInput = document.querySelector("#token");
const loginMessage = document.querySelector("#login-message");
const adminList = document.querySelector("#admin-list");
const adminTemplate = document.querySelector("#admin-question-template");
const adminEventName = document.querySelector("#admin-event-name");
const adminEventDescription = document.querySelector("#admin-event-description");
const joinUrlSelect = document.querySelector("#join-url-select");
const qrCode = document.querySelector("#qr-code");
const copyLinkButton = document.querySelector("#copy-link-button");
const exportButton = document.querySelector("#export-button");
const resetButton = document.querySelector("#reset-button");
const opsMessage = document.querySelector("#ops-message");

const TOKEN_KEY = "vcf-moderator-token";

function getToken() {
  return localStorage.getItem(TOKEN_KEY) || "";
}

function setToken(token) {
  localStorage.setItem(TOKEN_KEY, token);
}

function setLoginMessage(text, type = "") {
  loginMessage.textContent = text;
  loginMessage.className = `form-message ${type}`.trim();
}

function setOpsMessage(text, type = "") {
  opsMessage.textContent = text;
  opsMessage.className = `form-message ${type}`.trim();
}

function formatAdminStatus(question) {
  if (question.status === "hidden") {
    return { label: "Hidden", value: "hidden" };
  }

  if (question.status === "asked") {
    return { label: "Asked", value: "asked" };
  }

  if (question.pinned) {
    return { label: "Starred", value: "starred" };
  }

  return { label: "Open", value: "open" };
}

async function fetchAdminQuestions() {
  const token = getToken();
  if (!token) {
    adminList.innerHTML = '<div class="empty-state">Enter the moderator token to load the dashboard.</div>';
    return;
  }

  const response = await fetch("/api/admin/questions", {
    headers: {
      Authorization: `Bearer ${token}`
    },
    cache: "no-store"
  });

  if (response.status === 401) {
    throw new Error("Moderator token rejected.");
  }

  const payload = await response.json();

  if (!response.ok) {
    throw new Error(payload.error || "Unable to load dashboard.");
  }

  if (payload.event) {
    adminEventName.textContent = payload.event.name;
    adminEventDescription.textContent = payload.event.description;
    document.title = `${payload.event.name} | Moderator`;
  }

  renderJoinUrls(payload.joinUrls || []);
  renderAdminQuestions(payload.questions || []);
}

function choosePrimaryJoinUrl(urls) {
  if (!urls.length) {
    return "";
  }

  const currentOrigin = window.location.origin;
  const secureRemoteUrl = urls.find((url) => url.startsWith("https://"));
  const remoteUrl = urls.find(
    (url) => !url.includes("localhost") && !url.includes("127.0.0.1")
  );

  if (secureRemoteUrl) {
    return secureRemoteUrl;
  }

  if (urls.includes(currentOrigin)) {
    return currentOrigin;
  }

  return remoteUrl || urls[0];
}

function renderJoinUrls(urls) {
  joinUrlSelect.innerHTML = "";

  if (!urls.length) {
    qrCode.className = "qr-code empty-state";
    qrCode.textContent = "No join URL detected yet.";
    return;
  }

  const primary = choosePrimaryJoinUrl(urls);
  urls.forEach((url) => {
    const option = document.createElement("option");
    option.value = url;
    option.textContent = url;
    if (url === primary) {
      option.selected = true;
    }
    joinUrlSelect.append(option);
  });

  updateQrCode(primary);
}

function updateQrCode(url) {
  if (!url) {
    qrCode.className = "qr-code empty-state";
    qrCode.textContent = "No join URL available.";
    return;
  }

  qrCode.className = "qr-code";
  window.VCFQr.render(qrCode, url);
}

function renderAdminQuestions(questions) {
  adminList.innerHTML = "";

  if (!questions.length) {
    adminList.innerHTML = '<div class="empty-state">No questions have been submitted yet.</div>';
    return;
  }

  questions.forEach((question) => {
    const fragment = adminTemplate.content.cloneNode(true);
    const item = fragment.querySelector(".admin-item");
    const statusTag = fragment.querySelector(".question-status");
    const votePill = fragment.querySelector(".vote-pill");
    const status = formatAdminStatus(question);
    const pinButton = fragment.querySelector('[data-action="pin"]');

    fragment.querySelector(".question-author").textContent = question.author;
    fragment.querySelector(".question-text").textContent = question.text;
    statusTag.textContent = status.label;
    statusTag.dataset.status = status.value;
    votePill.textContent = `${question.voteCount} votes`;
    pinButton.textContent = question.pinned ? "Unstar" : "Star";
    item.dataset.id = question.id;

    fragment.querySelectorAll("[data-action]").forEach((button) => {
      button.addEventListener("click", () => {
        const action = button.dataset.action;
        const update =
          action === "pin"
            ? { pinned: !question.pinned }
            : action === "hide"
              ? { status: "hidden" }
              : { status: action };

        updateQuestion(question.id, update);
      });
    });

    adminList.append(fragment);
  });
}

async function updateQuestion(id, update) {
  try {
    const response = await fetch(`/api/admin/questions/${id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${getToken()}`
      },
      body: JSON.stringify(update)
    });
    const payload = await response.json();

    if (!response.ok) {
      throw new Error(payload.error || "Unable to update question.");
    }

    await fetchAdminQuestions();
  } catch (error) {
    setLoginMessage(error.message, "error");
  }
}

async function exportBoard() {
  try {
    const response = await fetch("/api/admin/export", {
      headers: {
        Authorization: `Bearer ${getToken()}`
      },
      cache: "no-store"
    });
    const payload = await response.json();

    if (!response.ok) {
      throw new Error(payload.error || "Unable to export board.");
    }

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json"
    });
    const downloadUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");

    link.href = downloadUrl;
    link.download = `vcf-latam-questions-${stamp}.json`;
    link.click();
    URL.revokeObjectURL(downloadUrl);
    setOpsMessage("Export downloaded.", "success");
  } catch (error) {
    setOpsMessage(error.message, "error");
  }
}

async function resetBoard() {
  const confirmation = window.prompt('Type RESET to clear all questions and votes.');
  if (confirmation !== "RESET") {
    setOpsMessage("Reset canceled.", "error");
    return;
  }

  try {
    const response = await fetch("/api/admin/reset", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${getToken()}`
      },
      body: JSON.stringify({ confirm: confirmation })
    });
    const payload = await response.json();

    if (!response.ok) {
      throw new Error(payload.error || "Unable to reset board.");
    }

    setOpsMessage("Board reset successfully.", "success");
    await fetchAdminQuestions();
  } catch (error) {
    setOpsMessage(error.message, "error");
  }
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  setToken(tokenInput.value.trim());

  try {
    await fetchAdminQuestions();
    setLoginMessage("Moderator dashboard unlocked.", "success");
  } catch (error) {
    setLoginMessage(error.message, "error");
  }
});

joinUrlSelect.addEventListener("change", () => {
  updateQrCode(joinUrlSelect.value);
});

copyLinkButton.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(joinUrlSelect.value);
    setOpsMessage("Join link copied.", "success");
  } catch (error) {
    setOpsMessage("Unable to copy the join link.", "error");
  }
});

exportButton.addEventListener("click", () => {
  exportBoard();
});

resetButton.addEventListener("click", () => {
  resetBoard();
});

tokenInput.value = getToken();

fetchAdminQuestions().catch((error) => {
  setLoginMessage(error.message, "error");
});

setInterval(() => {
  fetchAdminQuestions().catch(() => {});
}, 7000);
