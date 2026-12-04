const form = document.querySelector("#complaint-form");
const input = document.querySelector("#complaint");
const submitButton = document.querySelector("#submit-button");
const submitLabel = document.querySelector("#submit-label");
const clearButton = document.querySelector("#clear-button");
const newComplaintButton = document.querySelector("#new-complaint-button");
const status = document.querySelector("#status");
const apiStatus = document.querySelector("#api-status");
const characterCount = document.querySelector("#character-count");
const errorPanel = document.querySelector("#error-panel");
const errorMessageElement = document.querySelector("#error-message");
const errorCategories = document.querySelector("#error-categories");
const resultPanel = document.querySelector("#result");
const teamName = document.querySelector("#team-name");
const teamCode = document.querySelector("#team-code");
const confidenceValue = document.querySelector("#confidence-value");
const confidenceMeter = document.querySelector("#confidence-meter");
const confidenceFill = document.querySelector("#confidence-fill");
const confidenceNote = document.querySelector("#confidence-note");
const routeStatus = document.querySelector("#route-status");
const issues = document.querySelector("#issues");
const issueCount = document.querySelector("#issue-count");
const emptyIssues = document.querySelector("#empty-issues");
const scenarioRow = document.querySelector("#scenario-row");
const scenario = document.querySelector("#scenario");
const requestRow = document.querySelector("#request-row");
const requestId = document.querySelector("#request-id");
const explanationMessage = document.querySelector("#explanation-message");
const explanationSource = document.querySelector("#explanation-source");
const explanationLink = document.querySelector("#explanation-link");

const MAX_LENGTH = 20000;
const MIN_LENGTH = 10;
const REQUEST_TIMEOUT_MS = 30000;
const TEAM_NAMES = Object.freeze({
  T01: "Credit Reporting Team",
  T02: "Debt Collection Team",
  T03: "Credit Card Team",
  T04: "Banking Accounts Team",
  T05: "Money Transfers & Digital Currency Team",
  T06: "Mortgage Team",
  T07: "Student Loan Team",
  T08: "Vehicle Finance Team",
  T09: "Personal & Short-Term Loans Team",
  T10: "Prepaid Card Team",
  T11: "Debt & Credit Management Team"
});
let explanationGeneration = 0;

function resolveApiBaseUrl(value) {
  if (typeof value !== "string" || !value.trim()) return "";

  try {
    const url = new URL(value.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    return url.href.replace(/\/+$/, "");
  } catch {
    return "";
  }
}

const apiBaseUrl = resolveApiBaseUrl(window.CLARICASE_CONFIG?.apiBaseUrl);
apiStatus.textContent = apiBaseUrl ? "API URL configured" : "API URL not set";
apiStatus.classList.toggle("is-configured", Boolean(apiBaseUrl));

function updateCharacterCount() {
  const length = input.value.length;
  characterCount.textContent = `${length.toLocaleString()} / ${MAX_LENGTH.toLocaleString()}`;
  characterCount.classList.toggle("is-near-limit", length >= MAX_LENGTH * 0.9);
  characterCount.classList.toggle("is-at-limit", length >= MAX_LENGTH);
  clearButton.disabled = length === 0 || submitButton.disabled;
}

function setStatus(message, state = "idle") {
  status.textContent = message;
  status.dataset.state = state;
}

function clearErrors() {
  errorPanel.hidden = true;
  errorMessageElement.textContent = "";
  errorCategories.replaceChildren();
  errorCategories.hidden = true;
}

function showError(message, categories = []) {
  clearErrors();
  errorMessageElement.textContent = message;

  const safeCategories = categories.filter(
    (category) => typeof category === "string" && category.trim()
  );
  if (safeCategories.length) {
    for (const category of safeCategories) {
      const item = document.createElement("li");
      item.textContent = category.replaceAll("_", " ");
      errorCategories.append(item);
    }
    errorCategories.hidden = false;
  }

  errorPanel.hidden = false;
  setStatus("The prediction could not be completed.", "error");
}

function getErrorDetails(payload, statusCode) {
  const detail = payload?.detail;
  if (detail && typeof detail === "object" && !Array.isArray(detail)) {
    return {
      message: detail.message || detail.error_code ||
        `The API returned HTTP ${statusCode}.`,
      categories: Array.isArray(detail.categories) ? detail.categories : []
    };
  }

  if (typeof detail === "string") {
    return { message: detail, categories: [] };
  }

  if (Array.isArray(detail)) {
    const messages = detail
      .map((entry) => entry?.msg)
      .filter((entry) => typeof entry === "string");
    return {
      message: messages.join("; ") || `The API returned HTTP ${statusCode}.`,
      categories: []
    };
  }

  if (typeof payload?.error_code === "string") {
    return { message: payload.error_code, categories: [] };
  }

  return {
    message: `The API returned HTTP ${statusCode}. Please try again.`,
    categories: []
  };
}

function isValidPrediction(prediction) {
  return Boolean(
    prediction &&
    typeof prediction === "object" &&
    typeof prediction.team === "string" &&
    prediction.team.trim() &&
    Number.isFinite(prediction.team_confidence) &&
    prediction.team_confidence >= 0 &&
    prediction.team_confidence <= 1 &&
    typeof prediction.auto_route === "boolean" &&
    Array.isArray(prediction.top_issues)
  );
}

function formatTeamName(team) {
  return TEAM_NAMES[team] || `Team ${team}`;
}

function formatIssueName(issue) {
  if (typeof issue !== "string" || !issue.trim()) return "Unspecified issue";
  return issue.trim();
}

function renderIssues(topIssues) {
  issues.replaceChildren();
  const validIssues = topIssues.filter(
    (issue) => issue && typeof issue === "object" &&
      typeof issue.issue === "string" && issue.issue.trim()
  );

  issueCount.textContent = validIssues.length
    ? `${validIssues.length} suggestion${validIssues.length === 1 ? "" : "s"}`
    : "";
  emptyIssues.hidden = validIssues.length > 0;

  validIssues.forEach((issue, index) => {
    const row = document.createElement("li");
    row.className = "issue-item";

    const rank = document.createElement("span");
    rank.className = "issue-rank";
    rank.setAttribute("aria-label", `Suggestion ${index + 1}`);
    rank.textContent = String(index + 1).padStart(2, "0");

    const name = document.createElement("span");
    name.className = "issue-name";
    name.textContent = formatIssueName(issue.issue);

    const probability = document.createElement("span");
    probability.className = "issue-probability";
    probability.textContent = Number.isFinite(issue.prob)
      ? `${(issue.prob * 100).toFixed(1)}%`
      : "—";

    row.append(rank, name, probability);
    issues.append(row);
  });
}

function renderPrediction(prediction) {
  const confidence = prediction.team_confidence;
  const percent = Math.round(confidence * 1000) / 10;
  const isAutoRouted = prediction.auto_route;

  teamName.textContent = formatTeamName(prediction.team);
  teamCode.textContent = `Team ID · ${prediction.team}`;
  confidenceValue.textContent = `${percent.toFixed(1)}%`;
  confidenceMeter.setAttribute("aria-valuenow", String(percent));
  confidenceFill.style.width = `${percent}%`;
  confidenceNote.textContent = isAutoRouted
    ? "This score cleared the model’s current auto-routing threshold."
    : "This score is below the current threshold; manual review is recommended.";

  routeStatus.textContent = isAutoRouted
    ? "Auto-route candidate"
    : "Manual review";
  routeStatus.classList.toggle("route-auto", isAutoRouted);
  routeStatus.classList.toggle("route-review", !isAutoRouted);

  renderIssues(prediction.top_issues);

  const hasScenario = typeof prediction.scenario === "string" &&
    prediction.scenario.trim();
  scenario.textContent = hasScenario ? prediction.scenario : "";
  scenarioRow.hidden = !hasScenario;

  const hasRequestId = typeof prediction.request_id === "string" &&
    prediction.request_id.trim();
  requestId.textContent = hasRequestId ? prediction.request_id : "";
  requestRow.hidden = !hasRequestId;
  explanationGeneration += 1;
  explanationSource.textContent = "";
  explanationLink.hidden = !hasRequestId;
  if (hasRequestId) {
    sessionStorage.setItem("claricase-latest-request-id", prediction.request_id);
    explanationLink.href =
      `./explanation.html?request_id=${encodeURIComponent(prediction.request_id)}`;
  }

  if (prediction.explanation_status === "pending") {
    setExplanationMessage("Preparing an explanation of this routing decision…");
    if (hasRequestId) pollExplanation(prediction.request_id);
  } else if (prediction.explanation_status === "ready") {
    setExplanationMessage(
      typeof prediction.consumer_summary === "string"
        ? prediction.consumer_summary
        : "The explanation is ready. Open the details page to view it.",
      prediction.source
    );
  } else if (prediction.explanation_status === "failed") {
    setExplanationMessage("An explanation could not be generated for this prediction.");
  } else {
    setExplanationMessage(
      "Explanations are not enabled for this prediction service. The explanation-enabled ensemble is required."
    );
  }

  resultPanel.hidden = false;
}

function setExplanationMessage(message, source = "") {
  explanationMessage.textContent = message;
  explanationSource.textContent = source === "llm"
    ? "AI-written"
    : source === "template"
      ? "Standard wording"
      : "";
}

function wait(milliseconds) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

async function pollExplanation(id) {
  const generation = explanationGeneration;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await wait(2000);
    if (generation !== explanationGeneration) return;

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(
        `${apiBaseUrl}/explain/${encodeURIComponent(id)}`,
        { cache: "no-store", signal: controller.signal }
      );
      if (response.status === 202) continue;

      const payload = await response.json();
      if (payload.explanation_status === "ready" &&
          typeof payload.consumer_summary === "string") {
        setExplanationMessage(payload.consumer_summary, payload.source);
        return;
      }
      if (payload.explanation_status === "pending") continue;
      if (payload.explanation_status === "failed") {
        setExplanationMessage("An explanation could not be generated for this prediction.");
        return;
      }
      setExplanationMessage("The explanation service returned an unexpected response.");
      return;
    } catch {
      if (generation !== explanationGeneration) return;
      setExplanationMessage("Waiting for the explanation service to respond…");
    } finally {
      window.clearTimeout(timeoutId);
    }
  }
  if (generation === explanationGeneration) {
    setExplanationMessage("The explanation is taking longer than expected. You can reopen this details page later.");
  }
}

function resetForm({ focus = false } = {}) {
  explanationGeneration += 1;
  input.value = "";
  resultPanel.hidden = true;
  clearErrors();
  setStatus("");
  updateCharacterCount();
  if (focus) input.focus();
}

function setLoading(isLoading) {
  input.disabled = isLoading;
  submitButton.disabled = isLoading;
  submitButton.classList.toggle("is-loading", isLoading);
  submitLabel.textContent = isLoading ? "Checking" : "Find a team";
  clearButton.disabled = isLoading || input.value.length === 0;
  form.setAttribute("aria-busy", String(isLoading));
}

input.addEventListener("input", updateCharacterCount);

clearButton.addEventListener("click", () => {
  resetForm({ focus: true });
});

newComplaintButton.addEventListener("click", () => {
  resetForm({ focus: true });
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (submitButton.disabled) return;

  clearErrors();
  resultPanel.hidden = true;
  const text = input.value.trim();

  if (!apiBaseUrl) {
    showError("The prediction API URL is not configured. Update web/config.js.");
    return;
  }
  if (text.length < MIN_LENGTH) {
    showError(`Please enter at least ${MIN_LENGTH} characters.`);
    input.focus();
    return;
  }
  if (text.length > MAX_LENGTH) {
    showError(`Please keep the complaint under ${MAX_LENGTH.toLocaleString()} characters.`);
    input.focus();
    return;
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(
    () => controller.abort(),
    REQUEST_TIMEOUT_MS
  );

  setLoading(true);
  setStatus("Screening and routing your complaint…", "loading");

  try {
    const response = await fetch(`${apiBaseUrl}/predict`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      credentials: "omit",
      cache: "no-store",
      signal: controller.signal
    });

    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (!response.ok) {
      const error = getErrorDetails(payload, response.status);
      showError(error.message, error.categories);
      return;
    }

    if (!isValidPrediction(payload)) {
      showError("The API returned an unexpected response. Please try again.");
      return;
    }

    renderPrediction(payload);
    setStatus("Prediction complete.", "success");
  } catch (error) {
    if (controller.signal.aborted) {
      showError("The request took too long. Check the API and try again.");
    } else {
      showError("Could not reach the API. Check its URL, availability, and CORS settings.");
    }
  } finally {
    window.clearTimeout(timeoutId);
    setLoading(false);
    updateCharacterCount();
  }
});

updateCharacterCount();
