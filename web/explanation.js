(() => {
  const site = window.ClariCaseSite;
  const state = document.querySelector("#explanation-state");
  const panel = document.querySelector("#explanation-content");
  const summary = document.querySelector("#explanation-summary");
  const source = document.querySelector("#explanation-source");
  const reference = document.querySelector("#explanation-reference");
  const query = new URLSearchParams(window.location.search);
  const requestId = query.get("request_id") ||
    sessionStorage.getItem("claricase-latest-request-id");

  function setState(message, isError = false) {
    state.textContent = message;
    state.dataset.state = isError ? "error" : "idle";
  }

  function showExplanation(payload) {
    summary.textContent = payload.consumer_summary;
    source.textContent = payload.source === "llm"
      ? "AI-written"
      : payload.source === "template"
        ? "Standard wording"
        : "";
    panel.hidden = false;
    setState("");
  }

  async function load() {
    if (!site.apiBaseUrl) {
      setState("The prediction API URL is not configured.", true);
      return;
    }
    if (!requestId) {
      setState("No recent prediction was found. Run a prediction first, then open its explanation link.");
      return;
    }

    reference.textContent = `Request reference: ${requestId}`;
    setState("Waiting for the explanation…");

    for (let attempt = 0; attempt < 60; attempt += 1) {
      if (attempt > 0) await new Promise((resolve) => window.setTimeout(resolve, 2000));

      try {
        const response = await fetch(
          `${site.apiBaseUrl}/explain/${encodeURIComponent(requestId)}`,
          { cache: "no-store" }
        );
        let payload = null;
        try {
          payload = await response.json();
        } catch {
          payload = null;
        }

        if (response.status === 202 || payload?.explanation_status === "pending") {
          setState("The explanation is still being prepared…");
          continue;
        }
        if (!response.ok) {
          setState(
            response.status === 404
              ? "This explanation is no longer available. Run another prediction."
              : "The explanation service could not return this result.",
            true
          );
          return;
        }
        if (payload?.explanation_status === "ready" &&
            typeof payload.consumer_summary === "string") {
          showExplanation(payload);
          return;
        }
        if (payload?.explanation_status === "failed") {
          setState("An explanation could not be generated for this prediction.", true);
          return;
        }
        setState("This API does not provide explanations for this prediction.", true);
        return;
      } catch {
        setState("Could not reach the explanation endpoint. Check API availability and CORS settings.", true);
        return;
      }
    }

    setState("The explanation is taking longer than expected. Please try this page again shortly.");
  }

  load();
})();
