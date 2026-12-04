(() => {
  const site = window.ClariCaseSite;
  const page = document.body.dataset.adminPage;
  const loginPanel = document.querySelector("#admin-login");
  const loginForm = document.querySelector("#admin-login-form");
  const passwordInput = document.querySelector("#admin-password");
  const loginMessage = document.querySelector("#admin-message");
  const content = document.querySelector("#admin-content");
  const contentMessage = document.querySelector("#admin-content-message");
  const list = document.querySelector("#admin-record-list");
  const stats = document.querySelector("#admin-stats");
  const signout = document.querySelector("#admin-signout");
  const pageSize = 20;
  let offset = 0;
  let activeStatus = "";
  let activeTrackingId = "";
  let total = 0;

  function setMessage(element, message, isError = false) {
    if (!element) return;
    element.textContent = message;
    element.dataset.state = isError ? "error" : "idle";
  }

  function showLogin(message = "") {
    if (loginPanel) loginPanel.hidden = false;
    if (content) content.hidden = true;
    setMessage(loginMessage, message, Boolean(message));
  }

  function showContent() {
    if (loginPanel) loginPanel.hidden = true;
    if (content) content.hidden = false;
  }

  function addStat(label, value) {
    const card = document.createElement("div");
    card.className = "stat-card";
    const title = document.createElement("span");
    title.className = "stat-label";
    title.textContent = label;
    const number = document.createElement("strong");
    number.className = "stat-value";
    number.textContent = Number.isFinite(value)
      ? value.toLocaleString()
      : "—";
    card.append(title, number);
    stats.append(card);
  }

  function formatDate(value) {
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp)
      ? new Date(timestamp).toLocaleString()
      : "Date unavailable";
  }

  function storedSummary(value) {
    let explanation = value;
    if (typeof explanation === "string") {
      try {
        explanation = JSON.parse(explanation);
      } catch {
        return "";
      }
    }
    return typeof explanation?.consumer_summary === "string"
      ? explanation.consumer_summary
      : "";
  }

  function recordCard(record) {
    const article = document.createElement("article");
    article.className = "record-card";

    const top = document.createElement("div");
    top.className = "record-topline";
    const id = document.createElement("span");
    id.className = "record-id";
    id.textContent = record.tracking_id || "No tracking ID";
    const status = document.createElement("span");
    status.className = "record-status";
    status.textContent = record.status || "Unknown";
    if (record.status === "Under review") status.classList.add("is-review");
    top.append(id, status);

    const team = document.createElement("h3");
    team.className = "record-team";
    team.textContent = record.team_name || record.team_id || "Team unavailable";

    const text = document.createElement("p");
    text.className = "record-text";
    text.textContent = record.complaint_text || "No complaint text is available.";

    const metadata = document.createElement("div");
    metadata.className = "record-meta";
    metadata.textContent = [
      formatDate(record.submitted_at),
      Number.isFinite(record.confidence)
        ? `${(record.confidence * 100).toFixed(1)}% confidence`
        : "",
      record.issue_label || record.issue_id || ""
    ].filter(Boolean).join(" · ");

    article.append(top, team, text, metadata);
    const summary = storedSummary(record.explanation);
    if (summary) {
      const explanation = document.createElement("p");
      explanation.className = "record-explanation";
      explanation.textContent = `Stored explanation: ${summary}`;
      article.append(explanation);
    }
    return article;
  }

  function renderRecords(records) {
    list.replaceChildren();
    if (!records.length) {
      const empty = document.createElement("p");
      empty.className = "notice-card";
      empty.textContent = "No matching records were found in Supabase.";
      list.append(empty);
      return;
    }
    for (const record of records) list.append(recordCard(record));
  }

  function setPagination() {
    const label = document.querySelector("#history-page-label");
    const previous = document.querySelector("#history-previous");
    const next = document.querySelector("#history-next");
    if (!label || !previous || !next) return;
    label.textContent = total === null
      ? `Page ${Math.floor(offset / pageSize) + 1}`
      : `Showing ${Math.min(offset + 1, total)}–${Math.min(offset + pageSize, total)} of ${total}`;
    previous.disabled = offset === 0;
    next.disabled = total !== null && offset + pageSize >= total;
  }

  async function loadRecords() {
    setMessage(contentMessage, "Loading protected records…");
    list.replaceChildren();
    if (stats) stats.replaceChildren();

    if (page === "dashboard") {
      const [recent, review] = await Promise.all([
        site.adminRequest("/admin/records?limit=8"),
        site.adminRequest("/admin/records?status=Under%20review&limit=1")
      ]);
      total = recent.total;
      addStat("Stored complaints", recent.total);
      addStat("Needs review", review.total);
      addStat("Recent records shown", recent.items.length);
      renderRecords(recent.items);
    } else {
      const params = new URLSearchParams({
        limit: String(pageSize),
        offset: String(offset)
      });
      if (page === "review") {
        params.set("status", "Under review");
      } else {
        if (activeStatus) params.set("status", activeStatus);
        if (activeTrackingId) params.set("tracking_id", activeTrackingId);
      }
      const result = await site.adminRequest(`/admin/records?${params}`);
      total = result.total;
      if (stats) {
        addStat(page === "review" ? "Waiting for review" : "Matching records", result.total);
        addStat("Records on this page", result.items.length);
      }
      renderRecords(result.items);
      setPagination();
    }

    setMessage(contentMessage, "");
  }

  async function loadAfterSignIn() {
    showContent();
    try {
      await loadRecords();
    } catch (error) {
      if (String(error.message).includes("admin_auth_required")) {
        site.clearAdminSession();
        showLogin("Your Admin session expired. Please sign in again.");
      } else {
        const messages = {
          admin_auth_not_configured: "Admin authentication is not configured on the API.",
          admin_data_not_configured: "Supabase admin access is not configured on the API.",
          admin_data_unavailable: "Could not load existing Supabase records. Check the API logs and Supabase settings."
        };
        setMessage(contentMessage, messages[error.message] || error.message, true);
      }
    }
  }

  if (!site || !loginForm || !content) return;

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const password = passwordInput.value;
    passwordInput.value = "";
    setMessage(loginMessage, "Signing in…");
    try {
      await site.loginAdmin(password);
      await loadAfterSignIn();
    } catch (error) {
      showLogin(
        error.message === "admin_auth_required"
          ? "That password was not accepted."
          : error.message
      );
    }
  });

  signout?.addEventListener("click", () => {
    site.logoutAdmin();
    showLogin("You have signed out.");
  });

  document.querySelector("#history-filters")?.addEventListener("submit", (event) => {
    event.preventDefault();
    activeStatus = document.querySelector("#history-status").value;
    activeTrackingId = document.querySelector("#history-id").value.trim();
    offset = 0;
    loadAfterSignIn();
  });

  document.querySelector("#history-previous")?.addEventListener("click", () => {
    offset = Math.max(0, offset - pageSize);
    loadAfterSignIn();
  });

  document.querySelector("#history-next")?.addEventListener("click", () => {
    offset += pageSize;
    loadAfterSignIn();
  });

  if (sessionStorage.getItem("claricase-admin-token")) {
    loadAfterSignIn();
  } else {
    showLogin();
  }
})();
