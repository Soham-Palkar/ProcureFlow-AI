# ProcureFlow AI — Full-Stack Procurement Management Platform

ProcureFlow AI is an AI-powered procurement workflow platform for SMEs and growing businesses. It automates requirement clarification, quotation extraction, technical specification matching, multi-tenant organization management, and human-in-the-loop purchase approval.

---

## 1. Technology Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide React, React Router 7, `@supabase/supabase-js`.
- **Backend:** Python 3.10, FastAPI, SQLAlchemy ORM, Supabase PostgreSQL, PyMuPDF, Google Gemini API (`gemini-2.5-flash`).
- **Authentication:** Supabase Auth (Email/Password, Google OAuth, Password Recovery).
- **Multi-Tenancy:** Tenant isolation enforced server-side via `X-Organization-ID` header and database foreign keys.

---

## 2. Getting Started

### 2.1 Backend Setup

1. Navigate to the backend directory:
   ```bash
   cd backend
   ```
2. Activate virtual environment:
   ```powershell
   # Windows PowerShell
   .venv\Scripts\Activate.ps1
   ```
3. Ensure `.env` is configured (see `.env.example`):
   ```env
   DATABASE_URL=postgresql+psycopg://...
   SUPABASE_URL=https://<project-id>.supabase.co
   SUPABASE_ANON_KEY=...
   GEMINI_API_KEY=...
   GEMINI_MODEL=gemini-2.5-flash
   ALLOWED_ORIGINS=http://localhost:3000
   ```
4. Run the FastAPI development server:
   ```bash
   uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
   ```

### 2.2 Frontend Setup

1. Navigate to the frontend directory:
   ```bash
   cd frontend
   ```
2. Ensure `.env` is configured:
   ```env
   VITE_API_BASE_URL=http://localhost:8000
   VITE_SUPABASE_URL=https://<project-id>.supabase.co
   VITE_SUPABASE_ANON_KEY=...
   ```
3. Install dependencies:
   ```bash
   npm install
   ```
4. Start the Vite development server:
   ```bash
   npm run dev
   ```
5. Open browser at `http://localhost:3000`.

---

## 3. Running Verification Tests

Run the multi-tenant isolation and RBAC test suite against PostgreSQL:
```bash
cd backend
.venv\Scripts\python.exe test_tenant_isolation.py
```

Run frontend build check:
```bash
cd frontend
npm run build
```

---

## 4. Key Documentation

- [`docs/FULLSTACK_AUDIT.md`](docs/FULLSTACK_AUDIT.md) — Initial codebase audit, gaps, and architecture findings.
- [`docs/FRONTEND_BACKEND_MAPPING.md`](docs/FRONTEND_BACKEND_MAPPING.md) — Endpoint mappings, HTTP methods, and contracts.
- [`docs/AUTHENTICATION_SETUP.md`](docs/AUTHENTICATION_SETUP.md) — Supabase Auth, Google OAuth, and redirect instructions.
- [`docs/SECURITY_REVIEW.md`](docs/SECURITY_REVIEW.md) — Application security analysis, tenant boundaries, and RBAC report.
- [`docs/INTEGRATION_PROGRESS.md`](docs/INTEGRATION_PROGRESS.md) — Integration tracker and status overview.
