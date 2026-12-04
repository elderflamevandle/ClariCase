# ClariCase

We help financial services teams understand consumer complaints and identify actionable patterns more efficiently than manual review.

**Repository:** https://github.com/farcypeer46/ClariCase

**Live app:** https://claricase-enmuypbz78oqjgiec98bhw.streamlit.app/

---

## Team

| Name | Role |
|------|-----|
| Chaitanya Bagul | Developer, Engineering |
| Sukriti Srivastava | Developer, Product |
| Salman Farcy | Developer, Data and Evaluation |
| Sriramm S S | Developer, Users and Research |

## What it does

A consumer describes their problem in plain words. ClariCase reads the
complaint, routes it to the support team that handles it (one of 11 teams,
such as Credit Reporting, Mortgage, or Money Transfers), suggests the most
likely issues, and gives the consumer a tracking ID to check on it later. No
product or issue dropdowns are needed.

The running model is **Improved Model 1**: a hierarchical TF-IDF + Linear SVM
classifier that picks the team first, then the issue within that team. It is
trained on CFPB complaints from all companies (2024–2025), with isotonic
calibration and a single routing threshold, both fit on validation data and
frozen for test.

| Metric (test set, Oct–Dec 2025, 109,834 complaints) | Baseline 2 | **Improved Model 1** |
|---|---:|---:|
| Accuracy | 0.800 | **0.844** |
| Macro F1 | 0.647 | **0.726** |
| **North star:** auto-routed at the 95% precision threshold | 46.5% (at 94.4%) | **61.5%** (at 94.8%) |
| Teams below the 0.85 precision floor | T09 | **none** |
| Issue macro-F1 (predicted team) | — | 0.367 |

Complaints at or above the threshold (confidence 0.818) are routed
automatically; the rest go to a person for review. Full write-ups:
[docs/improved_model_1.md](docs/improved_model_1.md) and
[docs/baseline_model_2.md](docs/baseline_model_2.md).

## End-to-end workflow

ClariCase currently has two frontends. The Streamlit app is the full intake
experience and runs its Python prediction pipeline in-process. The optional
JavaScript site in `web/` calls the Python platform API; it demonstrates the
prediction response but does not create tracking records.

```mermaid
flowchart LR
    C[Consumer] --> ST[Streamlit app]
    ST --> MASK[PII masking]
    MASK --> SG1[Content safety screen]
    SG1 -->|blocked| STOP1[Show safety message]
    SG1 -->|allowed| IM1[Local Improved Model 1]
    IM1 --> REC[Build tracking record]
    REC --> STORE{Supabase or local SQLite}

    C --> JS[JavaScript frontend in web]
    JS -->|POST /predict| ROUTER[FastAPI router]
    ROUTER --> SG2[Content safety screen]
    SG2 -->|blocked: HTTP 422| STOP2[Show safety message]
    SG2 -->|allowed| MODEL{Configured primary}
    MODEL --> SVM[svm-api: Improved Model 1]
    MODEL --> ENS[ensemble-api, optional]
    ENS --> SVM2[svm-api probabilities]
    ENS --> EMB[embed-api probabilities]
    SVM2 --> STACK[Stacker and routing-confidence gate]
    EMB --> STACK
    STACK --> RESP[Prediction response]
    SVM --> RESP
    RESP --> JS

    ST -.->|JSON logs to stdout| LOGS[Hosting log collector]
    ROUTER -.->|JSON logs to stdout| LOGS
    MODEL -.->|JSON logs to stdout| LOGS
```

The safety screen is separate from the ensemble's confidence gate: the safety
screen can stop unsafe complaint text before model calls; the ensemble gate
estimates whether a predicted team is reliable enough to auto-route. Both paths
use the shared safety implementation. The default safety screen is
deterministic (threat, harassment, and profanity checks); its optional
misinformation judge is not enabled by default.

## Repository layout

| Path | Contents |
|---|---|
| `streamlit_app.py` | The complaint intake app |
| `web/` | Static HTML/CSS/JavaScript prediction frontend; calls the Python router |
| `platform/` | Dockerized Python APIs, router, optional ensemble, and deployment configuration |
| `src/app/` | Complaint storage (Supabase or local SQLite) and the Supabase table schema |
| `src/safety/` | Shared content-safety screen and HTTP adapter |
| `src/obs/` | Streamlit pipeline logging, correlation IDs, and formatters |
| `src/improved_model_1/` | **Running model:** hierarchical TF-IDF + Linear SVM (team, then issue) |
| `src/baseline_model_2/` | Previous team-only model (TF-IDF + Naive Bayes) |
| `src/baseline_model_1/` | Earlier product classifier (JPMorgan Chase data only) |
| `src/utils/` | Shared library: splits, metrics, routing, labels, device, registry |
| `src/data/` | Data pipeline for Baseline 1 |
| `tests/` | Unit + parity tests (`pytest -q` runs everything, `-m slow` for data-heavy) |
| `docs/` | Model write-ups; metrics and artifacts under `docs/metrics/` |
| `docs/plans/` | Local planning notes (gitignored, not in the repository) |
| `data/processed/` | Constructed all-company dataset and its documentation |
| `data/cache/` | Local-only Parquet splits and model caches (gitignored) |
| `reports/` | Weekly session reports and `model_comparison.csv` |

## Local setup

From the repository root in PowerShell:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
```

On macOS or Linux, activate with `source .venv/bin/activate` instead.

`scikit-learn` is pinned to the version the deployed model was saved with.
Do not upgrade it without retraining the model.

## Running the app

### Streamlit app (full intake and tracking)

From the repository root, activate the project virtual environment from
[Local setup](#local-setup), then run:

```powershell
streamlit run streamlit_app.py
```

The app opens at http://localhost:8501. Its complaint page supports:

- **Single intake:** mask personal details, safety-screen, predict, save, and
  show the team, likely issues, routing status, and tracking ID.
- **Bulk intake:** upload a CSV, select the complaint column, and route safe
  rows. Short or safety-blocked rows are not predicted or saved.
- **Tracking:** look up a saved complaint using its tracking ID.

Without Supabase credentials, the app runs in **local mode** and stores
complaints in `data/app/complaints.db`. This file is not committed.

The Streamlit app calls `src.improved_model_1.predict` directly; it does not
call the Docker router. This is the full workflow with persistence and tracking.

### JavaScript frontend (multi-page preview)

The static frontend is in `web/`:

- `web/index.html` — prediction form, result, and async explanation status.
- `web/admin.html`, `web/review.html`, `web/history.html` — protected,
  read-only views of complaints already stored in Supabase.
- `web/explanation.html` — polls the API for a prediction's consumer summary.
- `web/about.html` — privacy and workflow information.
- `web/styles.css` — responsive visual styling.
- `web/app.js` and `web/explanation.js` — prediction and explanation display.
- `web/admin-pages.js` — protected read-only admin data views.
- `web/config.js` — public API base URL only; never put secrets here.

Run the router as described in [Python API stack](#python-api-stack), then
serve the static files from the repository root:

```powershell
python -m http.server 5173 --directory web
```

Open http://localhost:5173. `web/config.js` contains only the API base URL.
`CORS_ORIGINS` must include `http://localhost:5173` and, if used,
`http://127.0.0.1:5173`.

The HTML prediction preview does **not** save complaints or create tracking
IDs. Admin, review, and history pages read existing Supabase records through
the protected router endpoints and never change records. Set
`SUPABASE_URL`, `SUPABASE_SECRET_KEY`, and `CLARICASE_ADMIN_PASSWORD` in
`platform/.env`; never put these values in `web/` or commit them. Use a
server-side `sb_secret_...` key or the legacy `service_role` key, not the
public anon/publishable key. An existing `SUPABASE_SERVICE_ROLE_KEY` in
`platform/.env` remains supported.
The Admin password is exchanged for a one-hour session token stored in browser
session storage; use HTTPS in production.

### Python API stack

The optional Docker platform provides the HTTP API used by the JavaScript
frontend. Docker Compose builds from the repository root; the compose file is
in `platform/`.

```powershell
Set-Location platform
Copy-Item .env.example .env
# Edit .env if needed, especially database credentials and model settings.
docker compose up --build -d
```

The default stack exposes the router at http://localhost:8080 and serves
`improved_model_1`. Check availability and make a prediction:

```powershell
Invoke-RestMethod http://localhost:8080/healthz
Invoke-RestMethod -Method Post http://localhost:8080/predict `
  -ContentType "application/json" `
  -Body '{"text":"My bank charged a fee after my payment was already posted."}'
```

For AI explanations, the router must use the explanation-enabled ensemble,
not the default `svm-api` primary. Generate the model/index artifacts first as
described in [platform/README.md](platform/README.md), then set these values in
`platform/.env`:

```dotenv
PRIMARY_URL=http://ensemble-api:8000
EXPLANATIONS_ENABLED=true
EXPLAIN_BACKEND=groq
EXPLAIN_API_KEY=your-provider-key
```

Keep the provider key in the backend environment only. The explanation-enabled
frontend polls `GET /explain/{request_id}`; if AI narration is unavailable, the
backend can return its standard template explanation. Start the optional
ensemble services with:

```powershell
docker compose --profile ensemble up --build -d
```

The profile adds `embed-api` and `ensemble-api`; the router remains the
frontend's API URL. Compose services log to stdout, so view them with
`docker compose logs -f router svm-api` (include `ensemble-api` when the
ensemble profile is running).

The router only sends browser CORS headers for origins listed in
`CORS_ORIGINS`, a comma-separated environment variable. Add the exact Vercel
origin when deploying (for example, `https://your-project.vercel.app`). CORS is
not authentication: do not treat an origin allowlist as protection from
non-browser clients.

### Connecting Supabase

1. Create a Supabase project and run [src/app/schema.sql](src/app/schema.sql)
   in its SQL Editor.
2. Copy the **Project URL** and the **secret** key (`sb_secret_…`, or
   `service_role` on older projects) from Project Settings → API Keys.
   The schema turns on row-level security with no access policies, so the
   publishable (anon) key cannot read or write complaints; only the secret
   key, kept on the server, can.
3. To run locally against Supabase, create `.streamlit/secrets.toml` (a file
   inside the `.streamlit` folder). It is gitignored and must never be
   committed. Streamlit reads secrets only from this file or from the Cloud
   **Secrets** box.

   ```toml
   [supabase]
   url = "https://your-project.supabase.co"
   key = "your-secret-key"
   ```

### Deploying to Streamlit Community Cloud

1. Push the repository to GitHub, including
   `docs/metrics/improved_model_1/model.joblib`, which the app loads.
2. In Streamlit Community Cloud, create an app from this repository with
   main file `streamlit_app.py`.
3. Under **Advanced settings**, choose the newest Python version available.
4. Paste the `[supabase]` block above, with the secret key, into the app's
   **Secrets**. Never put the secret key in any file in the repository.

Streamlit Community Cloud runs `streamlit_app.py`; it does not run the
JavaScript site or the Docker API stack. The app's production logger defaults
to one-line JSON on stdout, which Streamlit captures in the app logs. Complaint
records go to Supabase when configured; logs do not go into the complaints
table. Keep the Supabase service key in Streamlit Secrets for Streamlit, and
configure the same server-side key separately in the Docker host's secret
environment only if using the HTML admin pages.

Free Supabase projects pause after about a week without activity, and
Streamlit apps may sleep when unused. Open both before a demo.

### Vercel deployment path for the JavaScript frontend

Vercel is a good fit for the static `web/` frontend. Keep the Python model
services on a container-capable host; the trained scikit-learn/Sentence
Transformer artifacts and Python dependencies should not be moved into a
Vercel browser bundle or rewritten in JavaScript.

1. Deploy the Python router and its model services to a host that supports
   Docker and persistent service processes (for example, a managed container
   service, VM, or Kubernetes). The router must have a public HTTPS URL.
2. In Vercel, import this GitHub repository and set **Root Directory** to
   `web`. Select the **Other** framework preset; this site has no Node build
   step or npm dependencies. Vercel serves `index.html`, `styles.css`,
   `app.js`, and `config.js` as static assets.
3. Before deployment, change `apiBaseUrl` in `web/config.js` from the local
   address to the public HTTPS router URL, such as
   `https://api.example.com`. The API URL is public configuration, not a
   credential. Do not put database keys, provider keys, or other secrets in
   this file.
4. Configure the router's `CORS_ORIGINS` to the exact Vercel production
   origin, and any preview origin you intentionally allow. Configure the
   Supabase server-side key and `CLARICASE_ADMIN_PASSWORD` on the API host,
   never in Vercel's static browser bundle. Rebuild/redeploy the router after
   changing its environment. Keep CORS origins narrow.
5. Set the explanation-enabled ensemble as the router primary and configure
   the Groq key server-side if AI-written explanations are required.
6. Test the deployed frontend against the deployed router over HTTPS. A
   browser network error usually means the API is unreachable or its CORS
   origin is not configured.

The Streamlit app can remain live as the full intake and tracking experience
while Vercel hosts the multi-page preview and read-only admin frontend. New
HTML predictions remain unpersisted; Admin/History show only existing
Supabase records. Vercel rewrites can proxy API requests, but do not add
authentication or make a private backend public by themselves.

Before accepting real consumer complaints from a public site, add appropriate
authentication/rate limits and a privacy review. The current CORS allowlist
only controls browser behavior; it does not prevent direct HTTP clients from
calling the prediction endpoint.

## Logging and observability

The Streamlit pipeline emits JSON logs to stdout by default so its hosting
service can collect them. For local development only, opt into rotating text
and JSON files:

```powershell
$env:CLARICASE_LOG_MODE = "file"
$env:CLARICASE_LOG_DIR = "logs"
streamlit run streamlit_app.py
```

Unset `CLARICASE_LOG_MODE` or set it to `console` for stdout JSON. The platform
APIs also emit structured JSON to stdout with service and request IDs.
Configure the deployment provider or a centralized logging service to retain
and search these events. Do not store routine logs in the complaints database
or log raw complaint text. Safety-block events contain decision metadata and
categories, not complaint content. Intake logs keep only aggregate redaction
counts; they do not include masked text or uploaded filenames. Error logs keep
the operation and exception class, not exception messages or tracebacks that
could echo complaint or request data.

The current OpenTelemetry setup exports traces when
`OTEL_EXPORTER_OTLP_ENDPOINT` is configured; it does not export application
logs. No log collector is bundled in Compose. Prometheus/Grafana/Loki or a
cloud logging provider can be added independently.

## Testing

From the repository root, activate `.venv` and run the fast root suite:

```powershell
.\.venv\Scripts\python.exe -m pytest -q -m "not slow"
```

Run the complete root suite, including data-heavy tests, when the required
datasets are available:

```powershell
.\.venv\Scripts\python.exe -m pytest -q
```

The Docker API has separate service-level tests. From a Bash shell with GNU
Make installed, `make test` in `platform/` runs the host-side suites; the
`svm-api` model tests may need to run in Docker when the host Python or
scikit-learn version is incompatible. The platform deployment and test notes
are in [platform/README.md](platform/README.md).

### Browser checks for the JavaScript preview

1. Start the API as described in [Python API stack](#python-api-stack).
2. From the repository root, start the static site:

   ```powershell
   python -m http.server 5173 --directory web
   ```

3. Open http://localhost:5173 and verify a valid complaint returns a team,
   confidence score, and issue suggestions.
4. Also check a complaint blocked by the safety gate, a short input, a
   temporarily unavailable API, and a narrow/mobile viewport. The form should
   explain failures without losing the text; the preview should not create a
   tracking ID or save the complaint.

The static site has no Node build step or npm dependencies. `node --check
web/app.js` and `node --check web/config.js` check JavaScript syntax; they do
not replace the browser and API checks above.

## Improved Model 1: the running model

```powershell
# Route a single complaint: team, top issues, and auto/review decision
python -m src.improved_model_1.predict "complaint text here"

# Run the test suite (fast tests only; drop -m to include data-heavy ones)
python -m pytest -q -m "not slow"

# Retrain: build the Parquet splits once, then train (~30-40 min without
# character n-grams; the full run takes several hours)
python -m src.utils.build_splits
python -m src.improved_model_1.train --no-char
```

Training needs the full dataset described below. Outputs are written to
`docs/metrics/improved_model_1/`. Step-by-step instructions are in
[docs/how_to_run.md](docs/how_to_run.md).

## Baseline 2: team routing model

The input dataset `data/processed/complaints_product_issues_2024_2025.csv`
(about 1.9 GB) is not stored in Git. Place it in `data/processed/` before
training. Its construction is documented in
[data/processed/README.md](data/processed/README.md).

```powershell
# Build the temporal splits (if needed), train, calibrate, and evaluate
python -m src.baseline_model_2.train

# Force the splits to be rebuilt from the full dataset
python -m src.baseline_model_2.train --rebuild-splits

# Route a single complaint and show the top 3 teams
python -m src.baseline_model_2.predict "complaint text here" --top-k 3
```

Outputs are written to `docs/metrics/baseline_model_2/`: the calibrated
model, metrics, classification report, confusion matrix, north star summary,
per-team routing guardrail, coverage curve, and test predictions.

## Baseline 1: product classifier (JPMorgan Chase)

The first baseline predicts the product category of JPMorgan Chase complaints
with TF-IDF and a calibrated LinearSVC. It reached a north star of 26.4%. See
[docs/baseline_model_1.md](docs/baseline_model_1.md).

The raw input is `data/raw/complaints.csv`, which is not stored in Git.
Run the modules from the repository root so imports resolve correctly:

```powershell
# Load the raw CSV and display label counts
python -m src.data.ingest

# Rebuild docs/data_profile.md
python -m src.data.explore

# Clean, deduplicate, and display the temporal train/test split
python -m src.data.prepare

# Train and evaluate the baseline
python -m src.baseline_model_1.baseline --output-dir docs/metrics/baseline_model_1
```

Cleaning is performed in memory; `prepare.py` does not write a processed copy
to disk.
