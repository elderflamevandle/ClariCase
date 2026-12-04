(() => {
  const pages = [
    ["index.html", "Predict", "prediction"],
    ["admin.html", "Admin", "admin"],
    ["review.html", "Review queue", "review"],
    ["history.html", "History", "history"],
    ["explanation.html", "Explanation", "explanation"],
    ["about.html", "About", "about"]
  ];
  const activePage = document.body.dataset.page || "prediction";
  const header = document.querySelector("#site-header");
  const footer = document.querySelector("#site-footer");
  const rawApiUrl = window.CLARICASE_CONFIG?.apiBaseUrl;
  let apiBaseUrl = "";

  if (typeof rawApiUrl === "string" && rawApiUrl.trim()) {
    try {
      const parsed = new URL(rawApiUrl.trim());
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        apiBaseUrl = parsed.href.replace(/\/+$/, "");
      }
    } catch {
      apiBaseUrl = "";
    }
  }

  if (header) {
    const navigation = pages.map(([href, label, page]) => {
      const current = page === activePage ? ' aria-current="page"' : "";
      return `<a href="./${href}"${current}>${label}</a>`;
    }).join("");

    header.innerHTML = `
      <header class="topbar">
        <a class="brand" href="./index.html" aria-label="ClariCase home">
          <span class="brand-mark" aria-hidden="true">C</span>
          <span>ClariCase</span>
        </a>
        <nav class="site-nav" aria-label="Main navigation">${navigation}</nav>
        <div class="topbar-actions">
          <span class="preview-pill">
            <span class="status-dot" aria-hidden="true"></span>
            Prediction preview
          </span>
        </div>
      </header>`;
  }

  if (footer) {
    footer.innerHTML = `
      <footer class="footer">
        <p>ClariCase · prediction preview</p>
        <p>
          Need the full intake and tracking workflow?
          <a href="https://claricase-enmuypbz78oqjgiec98bhw.streamlit.app/">
            Open the Streamlit app
          </a>
        </p>
      </footer>`;
  }

  async function decodeResponse(response) {
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (!response.ok) {
      const code = payload?.detail?.error_code || payload?.error_code;
      throw new Error(code || `Request failed (HTTP ${response.status}).`);
    }
    return payload;
  }

  async function loginAdmin(password) {
    if (!apiBaseUrl) throw new Error("The prediction API URL is not configured.");
    const response = await fetch(`${apiBaseUrl}/admin/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
      credentials: "omit",
      cache: "no-store"
    });
    const payload = await decodeResponse(response);
    if (typeof payload?.access_token !== "string") {
      throw new Error("The API returned an invalid admin session.");
    }
    sessionStorage.setItem("claricase-admin-token", payload.access_token);
  }

  async function adminRequest(path) {
    if (!apiBaseUrl) throw new Error("The prediction API URL is not configured.");
    const token = sessionStorage.getItem("claricase-admin-token");
    if (!token) throw new Error("Please sign in to the Admin pages.");
    const response = await fetch(`${apiBaseUrl}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      credentials: "omit",
      cache: "no-store"
    });
    return decodeResponse(response);
  }

  window.ClariCaseSite = Object.freeze({
    apiBaseUrl,
    adminRequest,
    loginAdmin,
    logoutAdmin() {
      sessionStorage.removeItem("claricase-admin-token");
    },
    clearAdminSession() {
      sessionStorage.removeItem("claricase-admin-token");
    }
  });
})();
