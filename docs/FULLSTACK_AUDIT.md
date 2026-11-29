# PROCUREFLOW AI — FULL-STACK CODEBASE AUDIT

**Audit Date:** 2026-11-27  
**Auditor:** Senior Full-Stack Engineer, Software Architect & Application Security Specialist  
**Application:** ProcureFlow AI (Multi-Tenant B2B Procurement Management Platform)  
**Status:** Audit Completed · Ready for Integration Execution  

---

## 1. Executive Summary & Existing Architecture

ProcureFlow AI is structured into two main sub-systems:
1. **Frontend:** React 19 SPA powered by Vite 8, TypeScript, Tailwind CSS v4 (`@tailwindcss/vite`), and Lucide React. UI state is currently driven by local state initialized from static mock objects (`src/data/mockProcurementData.ts`). State-based view transitions (`AppView`) are managed in `src/App.tsx`.
2. **Backend:** FastAPI application running on Python 3.10, utilizing SQLAlchemy ORM connected to Supabase PostgreSQL (via Supabase Connection Pooler), Supabase Auth Python client (`supabase`), PyMuPDF (`fitz`), and Google Gemini SDK (`google-genai`).

### High-Level Architecture Diagram

```mermaid
flowchart TB
    subgraph Browser["Frontend: React 19 + Vite SPA (Port 3000)"]
        UI["UI Components (src/components/*.tsx)"]
        State["Mock State (src/App.tsx)"]
        AuthCtx["Auth Context (To Implement)"]
        OrgCtx["Organization Context (To Implement)"]
        ApiClient["API Client (To Implement)"]
    end

    subgraph Auth["Supabase Auth"]
        SupaAuth["Supabase GoTrue (Email + Google OAuth)"]
        Tokens["JWT Access / Refresh Tokens"]
    end

    subgraph Backend["Backend: FastAPI (Port 8000)"]
        RouterOrg["/api/organizations"]
        RouterPR["/api/purchase-requests"]
        RouterSup["/api/suppliers"]
        RouterQuote["/api/quotations"]
        AuthDep["get_current_user (Auth Dependency)"]
        TenantDep["Tenant & Role Isolation (To Implement)"]
        ExtService["Quotation Extractor (PyMuPDF / openpyxl)"]
        AIService["Gemini Analysis Service"]
    end

    subgraph Database["Supabase PostgreSQL (Multi-Tenant Schema)"]
        DB_Org["organizations"]
        DB_Mem["organization_members"]
        DB_PR["purchase_requests (organization_id NOT NULL)"]
        DB_Sup["suppliers (organization_id NOT NULL)"]
        DB_Quote["quotations (organization_id NOT NULL)"]
        DB_Appr["approvals (organization_id NOT NULL)"]
        DB_PO["purchase_orders (organization_id NOT NULL)"]
        DB_Email["email_messages (organization_id NOT NULL)"]
    end

    UI --> AuthCtx
    AuthCtx <--> SupaAuth
    UI --> OrgCtx
    UI --> ApiClient
    ApiClient -- "Bearer JWT + X-Organization-ID" --> AuthDep
    AuthDep --> TenantDep
    TenantDep --> RouterOrg
    TenantDep --> RouterPR
    TenantDep --> RouterSup
    TenantDep --> RouterQuote
    RouterQuote --> ExtService
    RouterQuote --> AIService
    RouterOrg --> DB_Org
    RouterOrg --> DB_Mem
    RouterPR --> DB_PR
    RouterSup --> DB_Sup
    RouterQuote --> DB_Quote
```

---

## 2. Implemented Frontend Pages & Views

| Frontend Page / Component | Route / View ID | Status | Capabilities & Current State |
|---|---|---|---|
| **Login / Sign Up** | `/login`, `/register` | **Not implemented** | No authentication screens, Google OAuth buttons, or form views exist. Header hardcodes mock user "Sarah Jenkins". |
| **Password Reset** | `/forgot-password`, `/reset-password` | **Not implemented** | No password recovery views or token reset handlers exist. |
| **Auth Callback** | `/auth/callback` | **Not implemented** | No OAuth redirect callback handler exists in frontend. |
| **Organization Setup / Switcher** | Embedded in `Sidebar.tsx` | **Partially implemented** | Switcher exists in UI but switches only hardcoded local IDs (`acme-global`, `acme-robotics`, `acme-apac`). No org onboarding/creation UI. |
| **Overview (Dashboard)** | `overview` (`OverviewView.tsx`) | **Implemented** (Mock data) | 4 KPI cards, attention list, H1/H2 spend chart, activity feed. Populated from `src/data/mockProcurementData.ts`. |
| **Purchase Requests** | `purchase-requests` (`PurchaseRequestsView.tsx`) | **Implemented** (Mock data) | Filterable/paginated PR table, create PR modal, AI requirement assistant drawer (keyword heuristic). |
| **Purchase Request Details** | Embedded modal (`rfqInspectPr`) | **Partially implemented** | Embedded modal inside `PurchaseRequestsView.tsx`; no standalone detail page. |
| **Suppliers** | `suppliers` (`SuppliersView.tsx`) | **Implemented** (Mock data) | Table of vendors, search/compliance filters, onboard supplier modal, certificate renewal modal (simulated file). |
| **Quotations / Comparison** | `quotations` (`CompareQuotationsView.tsx`) | **Implemented** (Mock data) | 6-factor comparison matrix, recommended vendor card, scoring breakdown, clarification modal, CSV/TXT export. |
| **Quotation Upload UI** | N/A | **Not implemented** | No file upload dropzone/form (`.pdf`/`.xlsx`) exists in the frontend to trigger the backend extractor. |
| **Approvals** | `approvals` (`ApprovalDecisionView.tsx`) | **Implemented** (Mock data) | Queue list, financial metrics, review timeline, approve/reject/request changes modals, quote PDF preview modal. |
| **Purchase Orders** | `purchase-orders` (`PurchaseOrdersView.tsx`) | **Implemented** (Mock data) | PO list, status transition buttons (`Mark Shipped`, `Confirm Receipt`), inspect modal, text PO export. |
| **Analytics** | `analytics` (`AnalyticsView.tsx`) | **Implemented** (Mock data) | Spend cards, category budget progress bars (static). |
| **Organization Settings** | `organization-settings` (`OrganizationSettingsView.tsx`) | **Partially implemented** | Policy toggles (exec threshold, payment policy, ISO toggle, auto PO toggle). No team/member management. |

---

## 3. Implemented Backend Endpoints

Inspected directly from FastAPI routers (`app/main.py`, `app/routes/*.py`):

| Method | Endpoint | Router | Status | Authentication Required | Tenant Scoped |
|---|---|---|---|---|---|
| `GET` | `/` | `main.py` | **Implemented** | No | No |
| `GET` | `/health` | `main.py` | **Implemented** | No | No |
| `GET` | `/db-health` | `main.py` | **Implemented** | No | No |
| `POST` | `/api/organizations/` | `organizations.py` | **Implemented** | **Yes** (`get_current_user`) | Creates org + member (`owner`) |
| `GET` | `/api/organizations/` | `organizations.py` | **Not implemented** | — | Cannot list user's organizations |
| `POST` | `/api/suppliers/` | `suppliers.py` | **Implemented (Defective)** | **No** | **No** (Fails: Missing `organization_id`) |
| `GET` | `/api/suppliers/` | `suppliers.py` | **Implemented (Defective)** | **No** | **No** (Leaks all organizations' suppliers) |
| `GET` | `/api/suppliers/{id}` | `suppliers.py` | **Implemented (Defective)** | **No** | **No** (No tenant check) |
| `PATCH` | `/api/suppliers/{id}` | `suppliers.py` | **Implemented (Defective)** | **No** | **No** (No tenant check) |
| `DELETE` | `/api/suppliers/{id}` | `suppliers.py` | **Implemented (Defective)** | **No** | **No** (No tenant check) |
| `POST` | `/api/purchase-requests/` | `purchase_requests.py` | **Implemented (Defective)** | **No** | **No** (Fails: Missing `organization_id`) |
| `GET` | `/api/purchase-requests/` | `purchase_requests.py` | **Implemented (Defective)** | **No** | **No** (Leaks all PRs) |
| `GET` | `/api/purchase-requests/{id}` | `purchase_requests.py` | **Implemented (Defective)** | **No** | **No** (No tenant check) |
| `PATCH` | `/api/purchase-requests/{id}` | `purchase_requests.py` | **Implemented (Defective)** | **No** | **No** (No tenant check) |
| `DELETE` | `/api/purchase-requests/{id}` | `purchase_requests.py` | **Implemented (Defective)** | **No** | **No** (No tenant check) |
| `POST` | `/api/quotations/` | `quotations.py` | **Implemented (Defective)** | **No** | **No** (Fails: Missing `organization_id`) |
| `GET` | `/api/quotations/` | `quotations.py` | **Implemented (Defective)** | **No** | **No** (Leaks all quotations) |
| `GET` | `/api/quotations/{id}` | `quotations.py` | **Implemented (Defective)** | **No** | **No** (No tenant check) |
| `PATCH` | `/api/quotations/{id}` | `quotations.py` | **Implemented (Defective)** | **No** | **No** (No tenant check) |
| `DELETE` | `/api/quotations/{id}` | `quotations.py` | **Implemented (Defective)** | **No** | **No** (No tenant check) |
| `POST` | `/api/quotations/{id}/upload` | `quotations.py` | **Implemented** | **No** | Uploads & parses PDF/XLSX |
| `POST` | `/api/quotations/{id}/analyze`| `quotations.py` | **Implemented** | **No** | Calls Gemini + spec matcher |
| `GET/POST`| `/api/approvals/*` | — | **Not implemented** | — | Table exists in DB; route missing |
| `GET/POST`| `/api/purchase-orders/*`| — | **Not implemented** | — | Table exists in DB; route missing |
| `GET` | `/api/analytics/*` | — | **Not implemented** | — | Route missing |

---

## 4. Authentication Status

- **Supabase Auth:** Installed on backend via `supabase` python package.
- **Frontend SDK:** `@supabase/supabase-js` is **not installed** in `frontend/package.json`.
- **Backend Auth Dependency (`app/core/auth.py`):**
  - Implements `get_current_user` by calling `supabase.auth.get_user(token)`.
  - **Defect:** A single global `supabase: Client` instance is used without session isolation.
  - **Defect:** `get_current_membership` and `require_roles` mentioned in architecture docs are **completely missing** from `app/core/auth.py`.
- **Frontend Auth:** Completely absent. No session listener, no auth tokens, no login/register forms, no protected routes.

---

## 5. Organization Management Status

- **Database Tables:** `organizations` and `organization_members` are created and linked with foreign keys and unique constraints (`uq_organization_user`).
- **Creation Endpoint:** `POST /api/organizations/` exists and correctly associates the creator with role `'owner'`.
- **List / Selection Endpoint:** **Missing**. No endpoint exists for the user to query `GET /api/organizations/me` or list organizations they belong to.
- **Header Contract:** The backend routes do not accept or validate `X-Organization-ID`.

---

## 6. Database Status

Direct inspection of Supabase PostgreSQL revealed:
- **Existing Tables:**
  - `organizations` (1 row: Demo Org `dbffbb44-9efb-47c9-b02c-99c87b0c4bd8`)
  - `organization_members` (0 rows)
  - `suppliers` (1 row, has `organization_id NOT NULL`)
  - `purchase_requests` (1 row, has `organization_id NOT NULL`)
  - `quotations` (1 row, has `organization_id NOT NULL`)
  - `approvals` (0 rows, has `organization_id NOT NULL`)
  - `purchase_orders` (0 rows, has `organization_id NOT NULL`)
  - `email_messages` (0 rows, has `organization_id NOT NULL`)
- **Foreign Key Constraints:** Active and enforced. All entity tables enforce `FOREIGN KEY (organization_id) REFERENCES organizations(id)`.
- **Row Level Security (RLS):** Currently `relrowsecurity = False` across all public tables. The backend connects using the PostgreSQL superuser/service connection pooler.

---

## 7. Security Problems Identified

1. **Critical: Missing Tenant Scoping in SQLAlchemy Models:**
   `app/models/supplier.py`, `app/models/purchase_request.py`, and `app/models/quotation.py` did not declare `organization_id Column`. Any `INSERT` through SQLAlchemy failed with a NOT NULL database violation.
2. **Critical: No Authentication on Core Procurement Routes:**
   `/api/suppliers`, `/api/purchase-requests`, and `/api/quotations` routes were completely unprotected. Any unauthenticated anonymous request could read, modify, or delete procurement data.
3. **Critical: Cross-Tenant Data Leaks:**
   `GET /api/suppliers/` and `GET /api/purchase-requests/` executed `.all()` without filtering by `organization_id`, leaking all tenant data.
4. **Missing CORS Configuration:**
   FastAPI `app/main.py` did not configure `CORSMiddleware`, which would block browser fetch requests from `http://localhost:3000`.
5. **No Role-Based Access Control:**
   No role checks existed on create, update, delete, or analysis actions.

---

## 8. Frontend/Backend API Mismatches

1. **Routing:** Frontend uses state switching (`useState<AppView>`), whereas web enterprise apps require route synchronization (or robust view navigation) with public vs protected route handling.
2. **Field Names:**
   - Frontend PR form uses `requiredDate`, `budget`, `unit`, `quantity`, `category`.
   - Backend PR schema uses `required_by` (Date), `budget` (Numeric), `unit`, `quantity`, `category`.
3. **Quotation Flow:**
   - Frontend jumps directly to 6-factor comparison matrix.
   - Backend requires creating a Quotation, uploading PDF/XLSX (`/upload`), and triggering `/analyze`.
   - Frontend lacks a Quotation Upload view.

---

## 9. Implementation Plan

- **Phase 1: Database & Backend Foundation**
  - Update SQLAlchemy models (`Supplier`, `PurchaseRequest`, `Quotation`) to include `organization_id`.
  - Add SQLAlchemy models and Pydantic schemas for `Approval` and `PurchaseOrder`.
  - Add CORS middleware to `app/main.py`.
- **Phase 2: Backend Auth & Tenant Isolation**
  - Implement `get_current_membership` and `require_roles` in `app/core/auth.py`.
  - Add `GET /api/organizations/me` to list user organizations.
  - Secure all supplier, purchase request, quotation, approval, and purchase order endpoints with `X-Organization-ID` validation and tenant scoping.
- **Phase 3: Frontend Dependencies & Auth Architecture**
  - Install `@supabase/supabase-js`.
  - Create Supabase client in `src/lib/supabase.ts`.
  - Build `AuthContext` with login, register, Google OAuth, forgot password, logout, and token refresh.
  - Build Auth UI pages: Login, Register, Forgot Password, Reset Password, Auth Callback.
- **Phase 4: Multi-Tenant Onboarding & Context**
  - Build `OrganizationContext` managing active organization, member roles, and switching.
  - Build Organization Onboarding / Setup modal/view for first-time users.
  - Connect `Sidebar.tsx` to live user organizations.
- **Phase 5: API Client & Procurement Integration**
  - Build centralized `api-client.ts` injecting `Authorization: Bearer <token>` and `X-Organization-ID: <org_id>`.
  - Connect Purchase Requests view to backend CRUD APIs.
  - Connect Suppliers view to backend CRUD APIs.
  - Add Quotation Upload dropzone and connect to upload & Gemini analysis endpoints.
  - Connect Approvals and Purchase Orders to backend APIs.
- **Phase 6: Testing & Verification**
  - Add backend automated tests verifying 401 on missing token, 403 on invalid organization membership, and tenant isolation (Org A cannot see Org B's data).
  - Verify frontend build (`npm run build`).
  - Update all integration documentation.
