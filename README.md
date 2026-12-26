# ProcureFlow AI — Full-Stack Procurement Management Platform

ProcureFlow AI is an AI-powered, multi-tenant procurement workflow platform for SMEs and growing businesses. It covers the complete procurement lifecycle: supplier onboarding & verification, web-based supplier discovery, purchase requests, RFQ distribution with tokenized supplier portals, AI-assisted quotation extraction & comparative scoring, human-in-the-loop purchase order approvals, official PDF PO generation & execution tracking, and procurement analytics.

---

## Table of Contents

1. [Key Features](#1-key-features)
2. [Technology Stack](#2-technology-stack)
3. [Project Structure](#3-project-structure)
4. [Prerequisites](#4-prerequisites)
5. [Quick Start (Local Setup)](#5-quick-start-local-setup)
   - [5.1 Clone the Repository](#51-clone-the-repository)
   - [5.2 Backend Setup](#52-backend-setup)
   - [5.3 Frontend Setup](#53-frontend-setup)
6. [Environment Variables Reference](#6-environment-variables-reference)
   - [6.1 Backend (`backend/.env`)](#61-backend-backendenv)
   - [6.2 Frontend (`frontend/.env`)](#62-frontend-frontendenv)
   - [6.3 Where to Obtain Credentials](#63-where-to-obtain-credentials)
7. [Database Setup & Migrations](#7-database-setup--migrations)
8. [Supabase Auth & Google OAuth Setup](#8-supabase-auth--google-oauth-setup)
9. [Running the Application](#9-running-the-application)
10. [Application Routes & API Overview](#10-application-routes--api-overview)
11. [Verification & Testing](#11-verification--testing)
12. [Backup & Laptop Re-Setup Checklist](#12-backup--laptop-re-setup-checklist)
13. [Troubleshooting](#13-troubleshooting)
14. [Documentation Index](#14-documentation-index)

---

## 1. Key Features

- **Multi-Tenant Organizations & RBAC:** Server-side tenant isolation enforced via Supabase JWT + `X-Organization-ID` header and PostgreSQL foreign keys (`owner`, `admin`, `procurement_manager`, `requester`, `approver`, `viewer`).
- **Authentication:** Email/Password sign-up & login, Google OAuth, and password recovery powered by Supabase Auth.
- **Supplier Management & Verification:** Supplier directory, document uploads, verification checklists, review workflows, and audit logs.
- **Supplier Intelligence (Phase 4, optional):** Automated supplier discovery & scraping powered by the Olostep API with SSRF protections and per-org monthly usage/credit limits.
- **Purchase Requests & RFQs (Phase 6):** Create structured PRs with flat technical specifications, issue RFQs, invite suppliers with expiring tokenized links, and send transactional emails (SMTP, Resend, or safe console dev mode).
- **Supplier RFQ & PO Portals:** Public, token-scoped portals (`/supplier/rfq/:token` and `/supplier/po/:token`) allowing suppliers to submit quotations, view/download POs, acknowledge orders, and report shipment details without creating an account.
- **AI Quotation Extraction & Evaluation (Phase 5):** PDF/document parsing via PyMuPDF and Google Gemini (`gemini-2.5-flash`), technical specification compliance matching, weighted multi-criteria scoring, ranking tables, and AI-generated comparison explanations.
- **Purchase Order Approvals & Execution (Phase 6.3–6.4):** Separation-of-duties approval workflow, concurrency-safe PO numbering (`po_number_seq`), server-side A4 vector PDF generation via PyMuPDF, private local storage, dispatch tracking, acknowledgements, shipments, and delivery confirmations.
- **Procurement Analytics & Intelligence (Phase 7):** Date-range aggregations and spend/lifecycle analytics backed by composite PostgreSQL indexes.

---

## 2. Technology Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, React Router 7, Lucide React, Motion, `@supabase/supabase-js`
- **Backend:** Python 3.10+, FastAPI, SQLAlchemy 2.0, Pydantic v2, Uvicorn, `psycopg` v3, PyMuPDF (`fitz`), `google-genai` (`gemini-2.5-flash`), `httpx`, `supabase`
- **Database:** Supabase PostgreSQL
- **Authentication:** Supabase Auth (GoTrue)
- **External Integrations:** Google Gemini API (required for AI features), Olostep API (optional, supplier discovery), SMTP or Resend API (optional, email dispatch)

---

## 3. Project Structure

```text
ProcureFlow-AI/
├── backend/
│   ├── app/
│   │   ├── core/            # Auth verification & environment config
│   │   ├── database/        # SQLAlchemy engine & session setup
│   │   ├── models/          # ORM models (22 PostgreSQL tables)
│   │   ├── routes/          # 12 FastAPI route modules (/api/...)
│   │   ├── schemas/         # Pydantic request/response schemas
│   │   ├── services/        # Gemini, Olostep, scoring, PDF, email, audit, PO/RFQ services
│   │   └── main.py          # FastAPI entry point, CORS, routers, health endpoints
│   ├── migrations/          # Ordered SQL migrations (001–005) & verify_*.sql scripts
│   ├── tests/               # Backend pytest suite (13 test modules)
│   ├── requirements.txt     # Python dependencies (pinned)
│   ├── test_gemini.py       # Standalone Gemini extraction smoke test
│   ├── test_specification_matcher.py  # Offline spec matcher smoke test
│   └── test_tenant_isolation.py       # DB-backed multi-tenant & RBAC test script
├── frontend/
│   ├── src/
│   │   ├── components/      # UI views, modals, analytics, comparison tables
│   │   ├── contexts/        # AuthContext & OrganizationContext
│   │   ├── hooks/           # useAuth & useOrganization
│   │   ├── lib/             # api-client, supabase client, evaluation/portal helpers
│   │   ├── pages/           # Auth pages, onboarding, Supplier RFQ & PO portals
│   │   ├── types/           # TypeScript domain types
│   │   ├── utils/           # PO approval helpers
│   │   └── App.tsx          # Route definitions & app shell
│   ├── tests/               # Frontend Node/TSX tests (7 test files)
│   ├── .env.example         # Frontend environment template
│   ├── package.json         # Node dependencies & scripts
│   └── vite.config.ts       # Vite configuration
├── docs/                    # Architecture, SRS, security, audit, and auth docs
├── .gitignore
└── README.md
```

*(Runtime folders created automatically locally and **not** tracked in Git: `backend/uploads/` and `backend/private_storage/purchase_orders/`.)*

---

## 4. Prerequisites

Install these tools on your machine before setting up the project:

- **Git**
- **Python 3.10+** (verified with Python `3.10.9`)
- **Node.js 20+ or 22+** and **npm 10+** (verified with Node `v22.17.0`, npm `10.9.2`)
- **A Supabase project** (PostgreSQL database + Supabase Auth)
- **A Google Gemini API key** (from Google AI Studio) for quotation extraction & AI analysis
- *(Optional)* **Olostep API key** for Phase 4 automated supplier web discovery
- *(Optional)* **SMTP server credentials** or **Resend API key** for sending RFQ/PO emails (for local dev, use `EMAIL_PROVIDER=console`)
- *(Optional)* **Google Cloud OAuth 2.0 credentials** if enabling Google Sign-In

---

## 5. Quick Start (Local Setup)

### 5.1 Clone the Repository

```bash
git clone https://github.com/Soham-Palkar/ProcureFlow-AI.git
cd ProcureFlow-AI
```

### 5.2 Backend Setup

Navigate to `backend/` and create a fresh virtual environment (`.venv/` is gitignored and will not be cloned from GitHub).

**Windows (PowerShell):**
```powershell
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
pip install pytest
```

> If PowerShell blocks script activation, run:
> ```powershell
> Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned
> ```
> Or invoke binaries directly without activating: `.venv\Scripts\python.exe` and `.venv\Scripts\uvicorn.exe`.

**macOS / Linux (Bash):**
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r requirements.txt
pip install pytest
```

> **Note:** `pytest` is used for `backend/tests/` but is not currently pinned in `backend/requirements.txt`, so install it separately if you plan to run the backend test suite.

Next, **create `backend/.env` manually** (there is no `backend/.env.example` in the repo). Copy the template from [Section 6.1](#61-backend-backendenv) and fill in your credentials.

### 5.3 Frontend Setup

Open a second terminal:

```bash
cd frontend
npm install
```

Create `frontend/.env` by copying `frontend/.env.example`:

**Windows (PowerShell):**
```powershell
Copy-Item .env.example .env
```

**macOS / Linux (Bash):**
```bash
cp .env.example .env
```

Fill in the `VITE_*` variables described in [Section 6.2](#62-frontend-frontendenv).

---

## 6. Environment Variables Reference

> **Security Warning:** Never commit `backend/.env` or `frontend/.env` to GitHub. Both are excluded by `.gitignore`. Store your real values securely in a password manager before formatting your laptop.

### 6.1 Backend (`backend/.env`)

Startup **fails immediately** if `DATABASE_URL`, `SUPABASE_URL`, or `SUPABASE_ANON_KEY` is missing.

Minimal working `backend/.env` for local development:

```env
# --- Required Core ---
DATABASE_URL=postgresql+psycopg://postgres.<project-ref>:<password>@<host>:5432/postgres
SUPABASE_URL=https://<project-id>.supabase.co
SUPABASE_ANON_KEY=<your-supabase-anon-key>

# --- AI (Required for quotation extraction & AI analysis) ---
GEMINI_API_KEY=<your-gemini-api-key>
GEMINI_MODEL=gemini-2.5-flash

# --- URLs & CORS ---
FRONTEND_APP_URL=http://localhost:3000
ALLOWED_ORIGINS=http://localhost:3000

# --- Email / Supplier Portals (Phase 6.2 & 6.4) ---
# Options: disabled | console | smtp | resend
EMAIL_PROVIDER=console
EMAIL_FROM_ADDRESS=procurement@procureflow.local
EMAIL_FROM_NAME=ProcureFlow AI Procurement
EMAIL_TIMEOUT_SECONDS=15.0

# --- Optional: SMTP (only if EMAIL_PROVIDER=smtp) ---
SMTP_HOST=
SMTP_PORT=587
SMTP_USERNAME=
SMTP_PASSWORD=
SMTP_USE_TLS=true
SMTP_USE_SSL=false

# --- Optional: Resend (only if EMAIL_PROVIDER=resend) ---
RESEND_API_KEY=

# --- Optional: Supplier Intelligence / Discovery (Phase 4) ---
OLOSTEP_API_KEY=
DISCOVERY_MAX_SESSIONS_PER_ORG_PER_MONTH=20
DISCOVERY_MAX_CREDITS_PER_ORG_PER_MONTH=400
DISCOVERY_MAX_SCRAPES_PER_SESSION=5
OLOSTEP_CONNECT_TIMEOUT=10.0
OLOSTEP_READ_TIMEOUT=35.0
OLOSTEP_SEARCH_TIMEOUT=25.0
OLOSTEP_SCRAPE_TIMEOUT=35.0
OLOSTEP_MAX_SCRAPE_RETRIES=1

# --- Optional: RFQ / PO Tokens & Storage ---
RFQ_REMINDER_COOLDOWN_HOURS=24
RFQ_TOKEN_MAX_TTL_HOURS=720
PO_TOKEN_MAX_TTL_HOURS=720
PO_DISPATCH_STALE_SECONDS=120
# Defaults to backend/private_storage/purchase_orders when omitted
# PO_PRIVATE_STORAGE_DIR=
PO_SUPPORTING_DOC_MAX_BYTES=5242880
```

#### Full Backend Variable Table

| Variable | Required | Default | Description |
|---|---|---|---|
| `DATABASE_URL` | **Yes** | — | PostgreSQL connection URI using `postgresql+psycopg://` (psycopg v3 driver). |
| `SUPABASE_URL` | **Yes** | — | Supabase project URL (`https://<project-id>.supabase.co`). |
| `SUPABASE_ANON_KEY` | **Yes** | — | Supabase anon/public API key used to verify user JWTs. |
| `GEMINI_API_KEY` | For AI | — | Google Gemini API key for quotation extraction & comparison analysis. |
| `GEMINI_MODEL` | No | `gemini-2.5-flash` | Gemini model identifier. |
| `FRONTEND_APP_URL` | No | `http://localhost:3000` | Base frontend URL used to construct Supplier RFQ/PO portal links and included in CORS. |
| `ALLOWED_ORIGINS` | No | `""` | Comma-separated additional CORS origins (wildcard `*` is ignored because credentials are enabled). Local dev origins `localhost`/`127.0.0.1` on ports `3000` and `5173` are always allowed. |
| `EMAIL_PROVIDER` | No | `disabled` | Email transport: `disabled` (explicitly fails dispatch), `console` (safe dev logging with redacted URLs/tokens), `smtp`, or `resend`. |
| `EMAIL_FROM_ADDRESS` | No | `procurement@procureflow.local` | Sender email address for RFQ and PO emails. |
| `EMAIL_FROM_NAME` | No | `ProcureFlow AI Procurement` | Sender display name. |
| `EMAIL_TIMEOUT_SECONDS` | No | `15.0` | Timeout in seconds for SMTP/Resend calls. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD` | If `smtp` | `""` / `587` / `""` / `""` | SMTP server credentials. |
| `SMTP_USE_TLS`, `SMTP_USE_SSL` | If `smtp` | `true` / `false` | Transport security flags (`1`, `true`, `yes` enable). |
| `RESEND_API_KEY` | If `resend` | `""` | Resend HTTP API bearer key. |
| `OLOSTEP_API_KEY` | For Phase 4 | `""` | Olostep API key for automated web supplier discovery. |
| `DISCOVERY_MAX_SESSIONS_PER_ORG_PER_MONTH` | No | `20` | Monthly discovery session quota per organization. |
| `DISCOVERY_MAX_CREDITS_PER_ORG_PER_MONTH` | No | `400` | Monthly Olostep credit quota per organization. |
| `DISCOVERY_MAX_SCRAPES_PER_SESSION` | No | `5` | Max scraped pages per discovery session. |
| `OLOSTEP_CONNECT_TIMEOUT` | No | `10.0` | Olostep HTTP connect timeout (seconds). |
| `OLOSTEP_READ_TIMEOUT` | No | `35.0` | Olostep HTTP read timeout (seconds). |
| `OLOSTEP_SEARCH_TIMEOUT` | No | `25.0` | Olostep search timeout (seconds). |
| `OLOSTEP_SCRAPE_TIMEOUT` | No | `35.0` | Olostep scrape timeout (seconds). |
| `OLOSTEP_MAX_SCRAPE_RETRIES` | No | `1` | Retry count for transient 429/5xx scrape errors. |
| `RFQ_REMINDER_COOLDOWN_HOURS` | No | `24` | Minimum cooldown between RFQ reminder emails. |
| `RFQ_TOKEN_MAX_TTL_HOURS` | No | `720` | Maximum lifetime of supplier RFQ portal tokens (30 days). |
| `PO_TOKEN_MAX_TTL_HOURS` | No | `720` | Maximum lifetime of supplier PO portal tokens (30 days). |
| `PO_DISPATCH_STALE_SECONDS` | No | `120` | Threshold before a stuck `sending` PO dispatch can be reconciled. |
| `PO_PRIVATE_STORAGE_DIR` | No | `backend/private_storage/purchase_orders` | Local private folder for generated PO PDFs and uploaded supporting docs. |
| `PO_SUPPORTING_DOC_MAX_BYTES` | No | `5242880` | Max supporting document upload size (bytes; default 5 MB). |

### 6.2 Frontend (`frontend/.env`)

```env
VITE_API_BASE_URL="http://localhost:8000"
VITE_SUPABASE_URL="https://<project-id>.supabase.co"
VITE_SUPABASE_ANON_KEY="<your-supabase-anon-key>"
```

- Only `VITE_*` variables are exposed to the browser bundle (`VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`).
- `frontend/.env.example` also lists `GEMINI_API_KEY` and `APP_URL` as placeholders; the Vite frontend code reads only the three `VITE_*` keys above, and all Gemini calls are handled securely on the backend.
- Restart `npm run dev` whenever you edit `frontend/.env`.

### 6.3 Where to Obtain Credentials

- **Supabase URL & Anon Key:** Supabase Dashboard → **Project Settings** → **API**.
- **Supabase `DATABASE_URL`:** Supabase Dashboard → **Connect** (or **Project Settings** → **Database**) → copy the PostgreSQL URI (use the **Session Pooler** URI if on an IPv4-only network) and make sure the scheme starts with `postgresql+psycopg://` instead of `postgresql://`. URL-encode any special characters in your database password (e.g., `@` → `%40`, `#` → `%23`).
- **Gemini API Key:** [Google AI Studio](https://aistudio.google.com/) → **Get API key**.
- **Olostep API Key (optional):** [Olostep](https://olostep.com/) dashboard (only needed for Phase 4 Supplier Intelligence web discovery).
- **Resend API Key (optional):** [Resend](https://resend.com/) dashboard (only needed if `EMAIL_PROVIDER=resend`).

---

## 7. Database Setup & Migrations

The FastAPI backend does **not** automatically run `Base.metadata.create_all()` or SQL migrations on startup.

### Case A — Reconnecting to Your Existing Supabase Project (e.g., After Formatting)

If you point `backend/.env` to your existing Supabase project, your tables, data, users, and migrations are already in Supabase Cloud. Verify the connection by opening `http://localhost:8000/db-health` after starting the backend.

### Case B — Setting Up on a Brand-New Empty Supabase Project

1. **Create the base ORM tables** (if the database is completely empty). From `backend/` with your `.venv` activated and `backend/.env` configured:
   ```python
   python -c "from app.database.connection import Base, engine; import app.models; Base.metadata.create_all(bind=engine)"
   ```
   *(If your base tables already exist from an earlier phase, skip this step and ensure the Phase 5 columns on `quotations` exist:)*
   ```sql
   ALTER TABLE quotations
     ADD COLUMN IF NOT EXISTS evaluation_result JSONB,
     ADD COLUMN IF NOT EXISTS evaluation_status VARCHAR(30) DEFAULT 'not_evaluated',
     ADD COLUMN IF NOT EXISTS evaluated_at      TIMESTAMPTZ;
   ```
2. **Apply SQL migrations in exact order** via the Supabase Dashboard (**SQL Editor**) or `psql`:

   | Order | Migration File | Verification Script | Purpose |
   |---|---|---|---|
   | 1 | `backend/migrations/001_phase6_rfq_and_procurement_automation.sql` | `verify_001_phase6.sql` | Creates `rfqs`, `rfq_invitations`, `procurement_audit_logs`; extends `quotations`, `approvals`, `purchase_orders` |
   | 2 | `backend/migrations/002_phase6_3_1_po_line_items_and_sequence.sql` | `verify_002_phase6_3_1.sql` | Adds `purchase_orders.line_items`, `po_number_seq`, and unique `(organization_id, po_number)` constraint |
   | 3 | `backend/migrations/003_phase6_3_po_approval_workflow.sql` | `verify_003_phase6_3.sql` | Adds PO creator/separation-of-duties fields, revision tracking, and approval workflow columns |
   | 4 | `backend/migrations/004_phase6_4_po_execution.sql` | `verify_004_phase6_4.sql` | Creates `purchase_order_documents`, `purchase_order_dispatches`, `purchase_order_dispatch_attempts`, `purchase_order_acknowledgements`, `purchase_order_shipments`, `purchase_order_delivery_confirmations` |
   | 5 | `backend/migrations/005_phase7_analytics_indexes.sql` | `verify_005_phase7.sql` | Adds composite `(organization_id, created_at)` indexes for Phase 7 analytics |

   Run each `verify_*.sql` script after its corresponding migration to confirm every table, column, constraint, and index is in place.

---

## 8. Supabase Auth & Google OAuth Setup

For full step-by-step screenshots/sequence diagrams, see [`docs/AUTHENTICATION_SETUP.md`](docs/AUTHENTICATION_SETUP.md). Summary checklist:

1. **Email Provider:** Supabase Dashboard → **Authentication** → **Providers** → **Email** → Enable.
   - For local testing, you can optionally disable **Confirm email** for instant sign-in.
2. **Redirect URLs:** Supabase Dashboard → **Authentication** → **URL Configuration**:
   - **Site URL:** `http://localhost:3000`
   - **Redirect URLs:**
     ```text
     http://localhost:3000/**
     http://localhost:3000/auth/callback
     http://localhost:3000/reset-password
     ```
3. **Google OAuth (optional):**
   - In [Google Cloud Console](https://console.cloud.google.com/), create an OAuth 2.0 Web Client ID:
     - Authorized JavaScript origins: `http://localhost:3000`, `https://<project-id>.supabase.co`
     - Authorized redirect URI: `https://<project-id>.supabase.co/auth/v1/callback`
   - Paste the Client ID and Client Secret into Supabase Dashboard → **Authentication** → **Providers** → **Google**.

---

## 9. Running the Application

Run the backend and frontend in two separate terminals:

**Terminal 1 — Backend (FastAPI on port 8000):**
```bash
cd backend
# Windows: .venv\Scripts\Activate.ps1
# macOS/Linux: source .venv/bin/activate
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

**Terminal 2 — Frontend (Vite on port 3000):**
```bash
cd frontend
npm run dev
```

**Verify everything is live:**
- App UI: `http://localhost:3000`
- Backend root: `http://localhost:8000/`
- Health check: `http://localhost:8000/health`
- Database health check: `http://localhost:8000/db-health`
- Interactive API docs (Swagger UI): `http://localhost:8000/docs`
- Alternative API docs (ReDoc): `http://localhost:8000/redoc`

---

## 10. Application Routes & API Overview

### Frontend Routes

| Route | Description |
|---|---|
| `/login`, `/register` | User sign-in and account creation |
| `/forgot-password`, `/reset-password` | Password recovery flow |
| `/auth/callback` | Supabase OAuth/magic-link callback handler |
| `/onboarding/organization` | First-time organization creation wizard |
| `/app/*` | Authenticated multi-tenant procurement workspace |
| `/supplier/rfq/:token` | Public token-scoped Supplier RFQ submission portal |
| `/supplier/po/:token` | Public token-scoped Supplier PO acknowledgement & shipment portal |

### Backend API Routers

| Prefix | Module | Purpose |
|---|---|---|
| `/api/organizations` | `organizations.py` | Organization CRUD, memberships, active org switching |
| `/api/suppliers` | `suppliers.py` | Supplier directory & CRUD |
| `/api/suppliers` | `supplier_verification.py` | Verification reviews, documents, checklists, audit logs |
| `/api/supplier-intelligence` | `supplier_intelligence.py` | Olostep-powered supplier discovery & usage tracking |
| `/api/purchase-requests` | `purchase_requests.py` | Purchase request management |
| `/api/rfqs` | `rfqs.py` | RFQ creation, invitations, distribution, reminders |
| `/api/rfq-portal` | `rfq_portal.py` | Token-authenticated supplier RFQ submission endpoints |
| `/api/quotations` | `quotations.py` | Quotation uploads, Gemini extraction, Phase 5 evaluation & ranking |
| `/api/approvals` | `approvals.py` | Purchase & PO approval decisions |
| `/api/purchase-orders` | `purchase_orders.py` | PO generation, approval workflow, PDF download, execution lifecycle |
| `/api/supplier/po` | `supplier_po_portal.py` | Token-authenticated supplier PO portal endpoints |
| `/api/analytics` | `procurement_analytics.py` | Phase 7 procurement intelligence & KPI aggregations |

---

## 11. Verification & Testing

### Backend Unit & Integration Tests (`pytest`)

From `backend/` (with `.venv` active and `pytest` installed):

```bash
cd backend
python -m pytest
```

Run a single test file (for example, Phase 5 scoring tests):

```bash
python -m pytest tests/test_quotation_scoring.py
```

### Backend Standalone Verification Scripts

```bash
cd backend
# Offline specification matcher check (no DB or API keys required)
python test_specification_matcher.py

# Multi-tenant isolation & RBAC suite (requires working PostgreSQL DATABASE_URL)
python test_tenant_isolation.py

# Gemini quotation analyzer smoke test (requires GEMINI_API_KEY)
python test_gemini.py
```

### Frontend Typecheck, Tests & Production Build

```bash
cd frontend

# TypeScript check
npm run lint

# Run frontend tests (Node test runner via tsx)
npx tsx --test tests/poGeneration.test.tsx
# Run all test files in frontend/tests/
npx tsx --test tests/*.test.tsx

# Production build & preview
npm run build
npm run preview
```

---

## 12. Backup & Laptop Re-Setup Checklist

Before formatting your laptop and pushing this repository to GitHub:

1. **Back up secrets privately (do NOT push to GitHub):**
   - Copy the contents of `backend/.env` and `frontend/.env` to a password manager or encrypted drive.
   - Save any Google OAuth Client Secret / SMTP password / Resend key / Olostep key you use.
2. **Back up local runtime files if needed:**
   - `backend/uploads/` (uploaded quotation/supplier files — ignored by `.gitignore`)
   - `backend/private_storage/` (generated PO PDFs and supporting documents — check `git status` so you do not accidentally commit private PDFs!)
3. **Commit and push all code changes:**
   - Run `git status` to review any modified or untracked files.
   - Confirm `.env`, `.venv/`, `node_modules/`, and private uploaded/PDF folders are **not** staged.
   - Commit and push your branch to GitHub:
     ```bash
     git add .
     git status   # double-check no secrets or private files are staged!
     git commit -m "docs: add detailed setup instructions to README"
     git push origin main
     ```
4. **Cloud data stays safe:**
   - Your Supabase PostgreSQL database, applied migrations, and Supabase Auth users remain hosted in Supabase Cloud.
5. **After formatting your laptop:**
   - Install Git, Python 3.10+, and Node.js 20+/22+.
   - Clone the repo, create `backend/.venv`, install dependencies, restore `backend/.env` and `frontend/.env`, run `npm install` in `frontend/`, and restore `backend/uploads/` & `backend/private_storage/` if you backed them up.
   - Start both servers as shown in [Section 9](#9-running-the-application).

---

## 13. Troubleshooting

| Issue | Likely Cause & Fix |
|---|---|
| `RuntimeError: DATABASE_URL is missing` or `SUPABASE_URL and SUPABASE_ANON_KEY must be configured` | `backend/.env` is missing, in the wrong folder, or missing required keys. Confirm it lives at `ProcureFlow-AI/backend/.env`. |
| `No module named 'psycopg2'` or SQLAlchemy dialect error | The repo uses `psycopg` v3. Ensure `DATABASE_URL` begins with `postgresql+psycopg://` (not `postgresql://`). |
| `A database error occurred. Ensure required database migrations have been applied.` | One or more migrations in `backend/migrations/001`–`005` haven't been run on the target database. Run them in order and check with `verify_*.sql`. |
| Browser CORS errors calling `http://localhost:8000` | Check `ALLOWED_ORIGINS` and `FRONTEND_APP_URL` in `backend/.env`, and ensure `VITE_API_BASE_URL` in `frontend/.env` points to your running FastAPI URL without a trailing slash mismatch. |
| Email dispatch reports disabled / fails | `EMAIL_PROVIDER` defaults to `disabled`. Set `EMAIL_PROVIDER=console` for safe local development, or configure `smtp` / `resend` credentials. |
| Google Sign-In or email confirmation redirects fail | Verify **Site URL** and **Redirect URLs** in Supabase Auth URL Configuration match `http://localhost:3000/auth/callback` (see `docs/AUTHENTICATION_SETUP.md`). |
| PowerShell blocks `.venv\Scripts\Activate.ps1` | Run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` or call `.venv\Scripts\python.exe` / `.venv\Scripts\uvicorn.exe` directly. |
| Frontend changes to `.env` don't take effect | Restart `npm run dev`; Vite reads `VITE_*` variables on startup. |
| Port `3000` or `8000` already in use | Stop the conflicting process, or change the port (`uvicorn ... --port 8001` and update `VITE_API_BASE_URL` accordingly). |
| `pytest: command not found` | Install it in your virtual environment with `pip install pytest`. |

---

## 14. Documentation Index

- [`docs/AUTHENTICATION_SETUP.md`](docs/AUTHENTICATION_SETUP.md) — Supabase Auth, Google OAuth, redirect URLs, and multi-tenant role matrix.
- [`docs/SYSTEM_ARCHITECTURE_MVP.md`](docs/SYSTEM_ARCHITECTURE_MVP.md) — MVP system architecture.
- [`docs/PHASE_5_ARCHITECTURE.md`](docs/PHASE_5_ARCHITECTURE.md) — AI quotation evaluation & supplier comparison blueprint.
- [`docs/FRONTEND_BACKEND_MAPPING.md`](docs/FRONTEND_BACKEND_MAPPING.md) — Endpoint mappings, HTTP methods, and contracts.
- [`docs/SECURITY_REVIEW.md`](docs/SECURITY_REVIEW.md) — Application security review, tenant boundaries, and RBAC report.
- [`docs/FULLSTACK_AUDIT.md`](docs/FULLSTACK_AUDIT.md) — Initial codebase audit and gap analysis.
- [`docs/INTEGRATION_PROGRESS.md`](docs/INTEGRATION_PROGRESS.md) — Integration tracker and status overview.
- [`docs/SRS.md`](docs/SRS.md) — Software Requirements Specification.
- [`docs/FUNCTIONAL_NON_FUNCTIONAL_REQUIREMENTS.md`](docs/FUNCTIONAL_NON_FUNCTIONAL_REQUIREMENTS.md) — Functional and non-functional requirements.
- [`frontend/API_INTEGRATION.md`](frontend/API_INTEGRATION.md) — Frontend API client integration notes.
