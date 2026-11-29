# ProcureFlow AI — Frontend–Backend API Integration Specification

**Document Status:** Frontend Codebase Audited · Backend Source Unavailable in Workspace  
**Frontend Codebase Audited:** `src/`, `index.html`, `package.json`, `vite.config.ts`, `tsconfig.json`, `.env.example`  
**Audit Date:** 2026-11-27  

> **Verification Notice:** This workspace contains the complete React + Vite + TypeScript frontend (`src/`) and Stitch design artifacts (`design/`), **but does not contain the Python/FastAPI backend repository**. Per strict accuracy rules, **no backend endpoint paths, Pydantic schemas, or response payloads have been invented**. Every backend contract slot that requires inspection of the FastAPI source code is explicitly labeled **`Backend Source Required`** and cataloged in the **`Backend Information Required`** section.

---

## Table of Contents

1. [Section 1 — Architecture Overview](#section-1--architecture-overview)
2. [Section 2 — Frontend Page Inventory](#section-2--frontend-page-inventory)
3. [Section 3 — Backend Endpoint Inventory](#section-3--backend-endpoint-inventory)
4. [Section 4 — Page-by-Page API Mapping](#section-4--page-by-page-api-mapping)
5. [Section 5 — Authentication and Multi-Tenancy](#section-5--authentication-and-multi-tenancy)
6. [Section 6 — Request and Response Schemas](#section-6--request-and-response-schemas)
7. [Section 7 — Frontend API Client Design](#section-7--frontend-api-client-design)
8. [Section 8 — Frontend to Backend Field Mapping](#section-8--frontend-to-backend-field-mapping)
9. [Section 9 — Business Workflows and API Sequences](#section-9--business-workflows-and-api-sequences)
10. [Section 10 — API Gap Analysis](#section-10--api-gap-analysis)
11. [Section 11 — Error Handling and UX Requirements](#section-11--error-handling-and-ux-requirements)
12. [Section 12 — Environment Configuration](#section-12--environment-configuration)
13. [Section 13 — Implementation Roadmap](#section-13--implementation-roadmap)
14. [Section 14 — Testing Checklist](#section-14--testing-checklist)
15. [Backend Information Required](#backend-information-required)

---

## Section 1 — Architecture Overview

### 1.1 Inspected Frontend Stack

Based on `package.json`, `tsconfig.json`, `vite.config.ts`, and `src/`:

| Layer / Tool | Inspected Implementation | Version / Config |
|---|---|---|
| UI Framework | React (`react`, `react-dom`) | `^19.0.1` |
| Build Tool | Vite (`vite`, `@vitejs/plugin-react`) | `^8.3.0` (dev server port `3000`, `@` alias to `.`) |
| Language | TypeScript (`tsconfig.json`, `strict` not enabled, `ES2022`) | `^7.0.2` |
| Styling | Tailwind CSS v4 (`@tailwindcss/vite`, `@theme` tokens in `src/index.css`) | `^4.3.3` |
| Icons | `lucide-react` | `^0.546.0` |
| Routing | State-based view switching (`useState<AppView>` in `src/App.tsx`); no URL router installed | N/A |
| State Management | Local React `useState` in `src/App.tsx` initialized from `src/data/mockProcurementData.ts` | Client-only |
| Auth / HTTP Clients | **None installed or invoked** (`@supabase/supabase-js` and `fetch` wrappers are absent) | Missing |
| Environment Variables | `.env.example` contains `GEMINI_API_KEY` and `APP_URL` only; no `VITE_*` vars used in `src/` | Missing `VITE_*` |

### 1.2 Target System Architecture

```mermaid
flowchart LR
    subgraph Browser["Browser (React 19 + Vite SPA)"]
        UI["UI Views (src/components/*.tsx)"]
        State["App State / Query Cache"]
        ApiClient["Centralized API Client (src/services/api/)"]
        SupaClient["Supabase JS Client (Auth SDK)"]
    end

    subgraph Auth["Supabase Auth"]
        GoogleOAuth["Google OAuth 2.0 Provider"]
        JWT["JWT Access & Refresh Tokens"]
    end

    subgraph Backend["FastAPI Backend (Python 3.10)"]
        Middleware["Auth & Tenant Guard (Bearer JWT + X-Organization-ID)"]
        Routers["FastAPI Routers (PRs, Suppliers, Quotations, Approvals, POs, Analytics)"]
        Parser["Document Extraction (PyMuPDF + openpyxl)"]
        AI["Gemini Analysis & Spec Matching Service"]
        ORM["SQLAlchemy ORM"]
    end

    subgraph Data["Persistence & External Services"]
        PG["Supabase PostgreSQL (Multi-tenant Tables)"]
        Storage["Supabase Storage (PDF / XLSX / ISO Certs)"]
        Gemini["Google Gemini API"]
        Discovery["External Supplier Discovery (If Implemented)"]
    end

    UI --> State
    State --> ApiClient
    UI --> SupaClient
    SupaClient <--> GoogleOAuth
    SupaClient <--> JWT
    ApiClient -- "HTTPS + Authorization: Bearer + X-Organization-ID" --> Middleware
    Middleware --> Routers
    Routers --> ORM
    ORM <--> PG
    Routers <--> Parser
    Routers <--> Storage
    Routers <--> AI
    AI <--> Gemini
    Routers -.-> Discovery
```

### 1.3 Layer Responsibilities & Data Flow

1. **React Frontend (`src/`)**: Renders views, forms, comparison matrices, and decision workflows; holds transient UI state (filters, pagination, modals, drawers); delegates authentication to Supabase Auth JS SDK and all business operations to FastAPI via `src/services/api/`.
2. **Supabase Authentication**: Executes Google OAuth login, manages OAuth callback tokens, refreshes JWT access tokens, and provides `session.access_token` for FastAPI authorization headers.
3. **FastAPI Backend (Python 3.10)**: Validates Supabase JWT signatures, verifies user membership and role in the organization specified by `X-Organization-ID`, executes business logic, enforces multi-tenant isolation, parses uploaded PDF/XLSX quotations (`PyMuPDF` / `openpyxl`), invokes Google Gemini API, and persists domain records via SQLAlchemy.
4. **Supabase PostgreSQL**: Stores organizations, memberships, roles, purchase requests, suppliers, compliance certificates, quotations, evaluation scores, approval records, audit logs, and purchase orders.
5. **Supabase Storage**: Stores uploaded supplier quotation PDFs/XLSX spreadsheets, supplier ISO compliance certificates, and generated Purchase Order PDFs.
6. **Google Gemini API**: Backend-only integration used for unstructured requisition drafting (replacing the heuristic parser currently in `PurchaseRequestsView.tsx`), quotation data extraction, technical specification matching, and supplier comparison summaries.
7. **External Supplier Discovery**: *Unverified* — must be inspected in backend source to determine whether web/directory discovery integrations exist.

---

## Section 2 — Frontend Page Inventory

The current frontend uses `activeView: AppView` state in `src/App.tsx` instead of URL routes.

### 2.1 Implemented Frontend Views & Shell Modules

#### 1. Application Shell (`Sidebar`, `Header`, `CommandPalette`)
- **Files:** `src/App.tsx`, `src/components/Sidebar.tsx`, `src/components/Header.tsx`, `src/components/CommandPalette.tsx`
- **Purpose:** Global navigation sidebar, organization switcher, top breadcrumb bar, `⌘K` global search modal, notifications dropdown, and user profile display (`Sarah Jenkins`).
- **User Actions:** Switch `activeView`, switch `selectedOrgId` (`Acme Global Corp`, `Acme Robotics GmbH`, `Acme Precision APAC`), open `CommandPalette` (`⌘K`), mark notifications read (`onMarkAllRead`), jump from notifications to target view/record.
- **Backend Dependencies:** Current user profile, user's organization memberships, pending approvals count badge, unread notifications feed, global search across entities.

#### 2. Overview (Dashboard)
- **Page Name:** Overview
- **Frontend Route / View ID:** `activeView === 'overview'` (No URL route)
- **Component:** `src/components/OverviewView.tsx`
- **Data Displayed:**
  - 4 KPI Cards: `Total Purchase Requests` (`14 + purchaseRequests.length`), `Pending Approvals` (`pendingApprovalsCount`), `Active Quotations` (`12` hardcoded), `Total Spend (YTD)` (`$342,800` + newly approved POs).
  - `Needs your attention` list: dynamically derived from `PR-2024-089` (`Pending Approval`), `PR-2024-082` (`Evaluation`), and `suppliers` where `complianceStatus !== 'Compliant'` (`Nordic Metals AS`).
  - `Monthly Procurement Spend` SVG bar chart (`MONTHLY_SPEND_H1` and `MONTHLY_SPEND_H2` static arrays, plus computed `avgRunRate` and static `Forecast Target: $380,000`).
  - `Recent Activity` timeline (`activities.slice(0, 6)`).
- **User Actions:** Click `+ New Purchase Request` (switches to `purchase-requests` and opens modal), click any KPI card (navigates to respective view), click `Review` / `Resolve` on attention items, toggle `2024 H1` / `2024 H2`, click chart bars to inspect month details.
- **Forms & Input Fields:** None on page directly (`New Purchase Request` opens modal in `PurchaseRequestsView`).
- **Backend Dependencies:** Dashboard KPIs summary, actionable attention queue, monthly spend aggregation by period, recent audit/activity feed.
- **Loading / Empty / Error States:** Empty state exists for `attentionItems.length === 0`; **no loading skeleton or API error state implemented**.
- **Required Permissions:** Organization member (read dashboard metrics).

#### 3. Purchase Requests
- **Page Name:** Purchase Requests
- **Frontend Route / View ID:** `activeView === 'purchase-requests'`
- **Component:** `src/components/PurchaseRequestsView.tsx`
- **Data Displayed:** Paginated table (6 rows per page) of `PurchaseRequest[]`: `id`, `title`, `requester`, `department`, `category`, `budget`, `requiredDate`, `status`. Also displays `rfqInspectPr` modal and AI drawer.
- **User Actions:** Search by PR number/item/department; filter by `statusFilter`, `categoryFilter`, `departmentFilter`, `maxBudgetFilter`; paginate (`Previous`/`Next`); click row CTA (`Review`, `Compare Quotes`, `View RFQ`, `Create PO`, `Continue`, `View PO`, `Dispatch RFQ`); row `...` menu (`Inspect Details`, `Duplicate as Draft`, `Remove Request`); open `AI Requisition Assistant` drawer (`Describe requirement with AI`); open `New Request` modal.
- **Forms & Input Fields:**
  - *Create/Edit PR Modal*: `formTitle` (text), `formCategory` (select `PurchaseCategory`), `formDepartment` (text), `formQuantity` (number), `formUnit` (text), `formBudget` (number USD), `formRequiredDate` (text), `formNotes` (textarea). Actions: `Save as Draft`, `Submit Request`.
  - *AI Requisition Assistant Drawer*: `aiPrompt` (textarea), suggested prompt chips (`+ Urgent tooling replacement`, `+ Recurring raw material order`), action `Draft Request` (currently runs client-side keyword heuristics in `handleAiDraft`).
- **Backend Dependencies:** List/filter/paginate PRs, Create PR, Update/Edit PR, Submit PR, Delete PR, AI requirement extraction/drafting, Dispatch RFQ, Create PO from approved PR.
- **Loading / Empty / Error States:** Empty table state implemented (`No purchase requests match your filters`); **no loading or API error state implemented**.
- **Required Permissions:** Read PRs; Create/Edit/Delete own or org PRs; Dispatch RFQ / Create PO (procurement role).

#### 4. Purchase Request Details
- **Page Name:** Purchase Request Details (Modal)
- **Frontend Route / View ID:** Embedded modal (`rfqInspectPr` state inside `src/components/PurchaseRequestsView.tsx`) — *dedicated full page not implemented in frontend*.
- **Data Displayed:** `id`, `title`, `requester`, `department`, `budget`, `quantity`, `unit`, `requiredDate`, `notes`, and hardcoded `Active RFQ Bids (2 of 4 Received)` when `status === 'RFQ in Progress'`.
- **User Actions:** `Move to Quote Comparison` (when `RFQ in Progress`), `Close`.
- **Backend Dependencies:** Fetch single PR details, linked RFQ invitations, and received quote summary.

#### 5. Suppliers
- **Page Name:** Suppliers
- **Frontend Route / View ID:** `activeView === 'suppliers'`
- **Component:** `src/components/SuppliersView.tsx`
- **Data Displayed:** Table of `Supplier[]`: `name`, `vendorCode`, `initials`, `location`, `tier`, `category`, `onTimeRate`, `paymentTerms`, `complianceStatus` / `isoCertificate` / `isoExpiry`, `activeOrders`.
- **User Actions:** Search suppliers; toggle compliance filter (`All`, `Compliant`, `Needs Action`); click `Renew Certificate` (for `Nordic Metals AS` or non-compliant suppliers); click `Onboard Supplier`.
- **Forms & Input Fields:**
  - *Renew Compliance Certificate Modal*: Displays simulated file `ISO-9001-2015_NordicMetals_2027.pdf` (no actual `<input type="file">`), `newCertExpiry` (text input), action `Verify & Mark Compliant`.
  - *Onboard Supplier Modal*: `supName` (text), `supCategory` (text), `supLocation` (text), `supEmail` (email), action `Add Supplier`.
- **Backend Dependencies:** List/search suppliers, create supplier, upload & verify compliance certificate file (`multipart/form-data`), update supplier compliance metadata.
- **Loading / Empty / Error States:** **No empty table state, loading skeleton, or API error state implemented**.
- **Required Permissions:** Read suppliers; Onboard/Update supplier compliance (procurement manager/admin).

#### 6. Quotations & Supplier Comparison
- **Page Name:** Compare Quotations (combines Quotation Evaluation & Supplier Comparison)
- **Frontend Route / View ID:** `activeView === 'quotations'`
- **Component:** `src/components/CompareQuotationsView.tsx`
- **Data Displayed:**
  - PR switcher (`PR-2024-088` and `PR-2024-082` from `INITIAL_QUOTATION_EVALUATIONS`).
  - Recommended Offer panel (`supplierName`, `score`, `whyCompetitive`, `remainingRisk`, `actionBeforeProceeding`, `evalRef`).
  - 6-Factor Side-by-Side Matrix (`Total Quoted Price`, `Technical Spec Match`, `Delivery Time`, `Quality & Compliance`, `Warranty`, `Payment Terms`, `Overall Evaluation Status`).
  - Collapsible `View Evaluation Details & Scoring Breakdown` (4 criteria weights + verification ID).
- **User Actions:** Switch evaluated PR; click `Select This Offer` on eligible vendors; click `Request Clarification`; click `Continue to Approval` (creates/routes `ApprovalRequest`); toggle scoring breakdown; `Download Evaluation Summary` (`.txt`); `Export CSV Matrix` (`.csv`).
- **Forms & Input Fields:**
  - *Request Clarification Modal*: `clarificationMsg` (textarea), action `Send Inquiry`.
- **Backend Dependencies:** Retrieve quotation evaluations for a PR, retrieve vendor quotes & AI analysis, retrieve spec match breakdown, send clarification email to supplier, submit vendor selection to approval workflow, export PDF/CSV.
- **Loading / Empty / Error States:** Assumes `evaluations[0]` always exists; **no empty, loading, or error states implemented**.
- **Required Permissions:** Procurement Specialist / Manager.

#### 7. Approvals & Approval Details
- **Page Name:** Approvals / Purchase Approval Request (`#APR-104`)
- **Frontend Route / View ID:** `activeView === 'approvals'`
- **Component:** `src/components/ApprovalDecisionView.tsx`
- **Data Displayed:**
  - Toggleable `Approval Queue` list (`showQueueList` state) and active `ApprovalRequest` detail view (`#APR-104` / `PR-2024-089` or `#APR-105` / `PR-2024-080`).
  - Header financial chips (`authorizedBudget`, `proposedTotal`, `netSavings`, `savingsPercent`).
  - Left column cards: `Purchase Requirement Summary`, `Recommended Supplier & Quotation` (with `QT-2024-992.pdf` preview modal), `Risk & Compliance Assessment`, `Quotation Comparison Matrix`.
  - Right sticky column: `Record Approval Decision`, `Audit & Review Timeline`, `15-Second Decision Protocol`.
- **User Actions:** Switch to queue list (`<- Approvals`); preview quote PDF (`QT-2024-992.pdf`); enter `notes`; click `Approve & Authorize PO` (generates PO `#PO-2024-049` and redirects/links to Purchase Orders); click `Request Changes`; click `Reject Request`.
- **Forms & Input Fields:**
  - `notes` (`approval-notes` textarea, optional).
  - *Request Changes / Reject Modal*: `dialogInput` (textarea, required), action `Submit Change Request` / `Confirm Rejection`.
- **Backend Dependencies:** Fetch approval queue, fetch approval details, fetch quote PDF from storage, authorize approval (and atomically generate PO), request changes, reject request, fetch/append audit timeline.
- **Loading / Empty / Error States:** Empty state exists when `!approval`; button spinner state (`Generating PO-2024-049...`) exists; **no initial fetch loading skeleton or API error banner implemented**.
- **Required Permissions:** Approver / Executive / Finance role (must be enforced server-side!).

#### 8. Purchase Orders
- **Page Name:** Purchase Orders
- **Frontend Route / View ID:** `activeView === 'purchase-orders'`
- **Component:** `src/components/PurchaseOrdersView.tsx`
- **Data Displayed:** Table of `PurchaseOrder[]`: `poNumber`, `prId`, `supplierName`, `itemSummary`, `quantity`, `totalAmount`, `expectedDelivery`, `status` (`Issued`, `In Transit`, `Delivered`).
- **User Actions:** `Mark Shipped` (`Issued` -> `In Transit`), `Confirm Receipt` (`In Transit` -> `Delivered`), `Inspect` (opens modal), `Download PO` (downloads `.txt` file).
- **Forms & Input Fields:** None (status transitions and read-only inspection modal).
- **Backend Dependencies:** List POs, get PO details, update PO fulfillment status, download official PO PDF.
- **Loading / Empty / Error States:** **No empty, loading, or error states implemented**.

#### 9. Analytics
- **Page Name:** Analytics
- **Frontend Route / View ID:** `activeView === 'analytics'`
- **Component:** `src/components/AnalyticsView.tsx`
- **Data Displayed:** 4 KPI cards (`YTD Authorized Spend`, `Negotiated Cost Savings` hardcoded `$34,250`, `Avg RFQ Turnaround` hardcoded `3.2 Days`, `PO Fulfillment On-Time` hardcoded `97.8%`) and `Spend by Category vs. Budget Allocation` progress bars (hardcoded `categoryBreakdown` array).
- **User Actions:** Read-only view.
- **Backend Dependencies:** Analytics spend summary, savings metrics, turnaround KPIs, category budget vs. actuals aggregation.

#### 10. Organization Settings
- **Page Name:** Organization Settings
- **Frontend Route / View ID:** `activeView === 'organization-settings'`
- **Component:** `src/components/OrganizationSettingsView.tsx`
- **Data Displayed:** Form for organization procurement policies (initialized to local component defaults).
- **Forms & Input Fields:** `execThreshold` (number, default `'15000'`), `paymentPolicy` (select: `Net 30/45/60/90 Days`), `requireIso` (checkbox), `autoGeneratePo` (checkbox), button `Save Settings`.
- **Backend Dependencies:** Get organization settings/policies, update organization settings/policies.

### 2.2 Expected Modules Status Check

| Expected Module | Frontend Status | Location / Notes |
|---|---|---|
| Login / Authentication | **Not implemented in frontend** | No login screen, OAuth button, or callback route exists |
| Dashboard | **Implemented** | `src/components/OverviewView.tsx` |
| Purchase Requests | **Implemented** | `src/components/PurchaseRequestsView.tsx` |
| Create Purchase Request | **Implemented (Modal + AI Drawer)** | Inside `src/components/PurchaseRequestsView.tsx` |
| Purchase Request Details | **Partially implemented (Modal)** | `rfqInspectPr` modal inside `PurchaseRequestsView.tsx`; no full page |
| Suppliers | **Implemented** | `src/components/SuppliersView.tsx` |
| Add Supplier | **Implemented (Modal)** | `newSupplierOpen` modal inside `SuppliersView.tsx` |
| Supplier Details | **Not implemented in frontend** | Only table row + certificate renewal modal exist |
| Supplier Discovery | **Not implemented in frontend** | No UI view or search flow exists |
| Quotations (List / CRUD) | **Not implemented in frontend** | No standalone Quotations list view; `quotations` nav item opens `CompareQuotationsView` |
| Upload Quotation (PDF/XLSX) | **Not implemented in frontend** | No `<input type="file">` upload form for quotations exists |
| Quotation Details | **Partially implemented (Preview Modal)** | Mock PDF summary modal in `ApprovalDecisionView.tsx` (`pdfModalOpen`) |
| Quotation AI Analysis | **Partially implemented (Display Only)** | Static/mock analysis summary shown inside `CompareQuotationsView.tsx`; no trigger button |
| Supplier Comparison | **Implemented** | `src/components/CompareQuotationsView.tsx` |
| Approvals | **Implemented** | `src/components/ApprovalDecisionView.tsx` (queue toggle + detail view) |
| Approval Details | **Implemented** | `src/components/ApprovalDecisionView.tsx` |
| Purchase Orders | **Implemented** | `src/components/PurchaseOrdersView.tsx` |
| Purchase Order Details | **Implemented (Modal)** | `inspectPo` modal inside `PurchaseOrdersView.tsx` |
| Analytics | **Implemented** | `src/components/AnalyticsView.tsx` |
| Organization Settings | **Implemented (Partial — Policies only)** | `src/components/OrganizationSettingsView.tsx` (no org creation or profile) |
| Team Management | **Not implemented in frontend** | No member list, invite, or role management UI exists |
| Evaluation Policies | **Partially implemented** | Read-only weights in `CompareQuotationsView.tsx`; basic threshold/ISO toggles in `OrganizationSettingsView.tsx` |

---

## Section 3 — Backend Endpoint Inventory

> **CRITICAL VERIFICATION RESULT:** No Python/FastAPI backend source files exist in this workspace. Therefore, **zero endpoints can be verified as implemented from source code**, and exact API paths, query parameter names, Pydantic request schemas, and response shapes **cannot be documented without inspecting the backend repository**.

To prevent hallucinated contracts, the table below records the **verification status** of each functional capability required by the frontend:

| Module | HTTP Method | Endpoint | Purpose | Authentication | Organization Scope | Required Role | Status | Frontend Page |
|---|---|---|---|---|---|---|---|---|
| Auth / Session | `GET` / `POST` | *Backend Source Required* | Verify user profile / sync user | Required | Optional | Authenticated User | **Backend Source Required** | Global Shell (`Header.tsx`) |
| Organizations | `GET` / `POST` | *Backend Source Required* | List user orgs / Create org / Get settings | Required | Required (for settings) | Member / Admin | **Backend Source Required** | `Sidebar.tsx`, `OrganizationSettingsView.tsx` |
| Team Management | `GET` / `POST` / `PATCH` | *Backend Source Required* | List members, invite, update roles | Required | Required | Org Admin | **Backend Source Required** (Frontend also missing) | *Not implemented in frontend* |
| Dashboard & Analytics | `GET` | *Backend Source Required* | KPIs, attention items, monthly spend, activity, category breakdown | Required | Required | Org Member | **Backend Source Required** | `OverviewView.tsx`, `AnalyticsView.tsx` |
| Purchase Requests | `GET` / `POST` / `PATCH` / `DELETE` | *Backend Source Required* | CRUD, filter/paginate PRs, AI draft PR, submit/dispatch RFQ | Required | Required | Member / Procurement | **Backend Source Required** | `PurchaseRequestsView.tsx` |
| Suppliers | `GET` / `POST` / `PATCH` / `DELETE` | *Backend Source Required* | CRUD, search suppliers, upload/renew compliance certificate | Required | Required | Procurement | **Backend Source Required** | `SuppliersView.tsx` |
| Supplier Discovery | `POST` / `GET` | *Backend Source Required* | Search/discover external suppliers | Required | Required | Procurement | **Backend Source Required** (Frontend also missing) | *Not implemented in frontend* |
| Quotations | `GET` / `POST` / `PATCH` | *Backend Source Required* | Create quotation, upload PDF/XLSX, extract via PyMuPDF/openpyxl | Required | Required | Procurement | **Backend Source Required** (Upload UI missing) | `CompareQuotationsView.tsx` |
| Quotation AI Analysis | `POST` / `GET` | *Backend Source Required* | Run Gemini analysis & spec matching, fetch analysis results | Required | Required | Procurement | **Backend Source Required** | `CompareQuotationsView.tsx` |
| Supplier Comparison | `GET` / `POST` | *Backend Source Required* | Retrieve PR comparison matrix, weighted evaluation, request clarification | Required | Required | Procurement | **Backend Source Required** | `CompareQuotationsView.tsx` |
| Approvals | `GET` / `POST` | *Backend Source Required* | Queue, detail, approve/reject/request-changes, audit timeline | Required | Required | Approver / Director | **Backend Source Required** | `ApprovalDecisionView.tsx` |
| Purchase Orders | `GET` / `POST` / `PATCH` | *Backend Source Required* | List POs, generate PO, update delivery status, download PDF, email supplier | Required | Required | Procurement / Approver | **Backend Source Required** | `PurchaseOrdersView.tsx`, `ApprovalDecisionView.tsx` |

**Headers / Error Baseline (Architectural Requirements — Exact Endpoint Validation Pending Backend Inspection):**
- Required Auth Header: `Authorization: Bearer <access_token>`
- Required Tenant Header: `X-Organization-ID: <organization_uuid>`
- Standard Errors to handle across all endpoints: `400`, `401`, `403`, `404`, `409`, `413` (uploads), `422`, `429`, `500`.

---

## Section 4 — Page-by-Page API Mapping

Because backend source files are absent, each page below documents the **exact verified frontend data requirements, UI triggers, and gaps**, and marks the backend endpoint paths as **`Pending Backend Inspection`**.

### 4.1 Dashboard (`OverviewView.tsx`)

| Frontend Element | Data / Fields Required by Frontend | Current Mock Source | Backend Endpoint Status |
|---|---|---|---|
| KPI 1: Total Purchase Requests | Count of all org PRs + monthly active count | `14 + purchaseRequests.length` | **Pending Backend Inspection** (Either analytics summary endpoint or PR list pagination metadata) |
| KPI 2: Pending Approvals | Count of approvals in pending state | `approvals.filter(status === 'Waiting for Your Approval').length` | **Pending Backend Inspection** (Summary endpoint or approval queue count) |
| KPI 3: Active Quotations | Count of open quotes + distinct supplier count | Hardcoded `12`, `"Across 6 suppliers"` | **Pending Backend Inspection** |
| KPI 4: Total Spend (YTD) | YTD approved PO spend sum (USD) | Hardcoded `342800` + new POs | **Pending Backend Inspection** |
| Needs Your Attention List | Pending approvals + quotes needing spec review + expired supplier certs | Derived from `PR-2024-089`, `PR-2024-082`, `Nordic Metals AS` | **Pending Backend Inspection** (Aggregation endpoint or combined client queries) |
| Monthly Procurement Spend Chart | `{ month, amount, ordersCount, topCategory, isPeak }[]` for H1/H2 + run-rate + forecast target | `MONTHLY_SPEND_H1`, `MONTHLY_SPEND_H2` | **Pending Backend Inspection** |
| Recent Activity Timeline | `{ id, text, timeAgo, tone }[]` | `INITIAL_ACTIVITIES` | **Pending Backend Inspection** (Audit/activity feed endpoint) |

*Note: Whether Dashboard metrics are served by one unified dashboard endpoint or multiple module endpoints must be verified from the backend analytics/dashboard router.*

### 4.2 Purchase Requests (`PurchaseRequestsView.tsx`)

- **Fetch & Filter PRs:** Frontend filters by `searchQuery`, `statusFilter`, `categoryFilter`, `departmentFilter`, `maxBudgetFilter`, and paginates (`pageSize = 6`). **Backend Status:** *Pending Backend Inspection* (verify server-side pagination, query param names, and allowed status enum values).
- **Create Purchase Request (`New Request` Modal):**
  - Frontend form captures: `formTitle`, `formCategory`, `formDepartment`, `formQuantity`, `formUnit`, `formBudget`, `formRequiredDate`, `formNotes`, and action (`Save as Draft` vs `Submit Request`).
  - Frontend currently hardcodes `requester: 'Sarah Jenkins'`, `costCenter: 'Cost Center #402'`. In production, `requester` must be derived from the authenticated Supabase user on the backend.
- **AI Requirement Assistant (`aiDrawerOpen`):**
  - Captures free-text `aiPrompt` and clicks `Draft Request`.
  - **Required Backend Flow:** Send `aiPrompt` to FastAPI Gemini endpoint -> backend extracts structured PR fields (title, category, quantity, unit, estimated budget, specs) -> frontend populates review form or saves draft.
- **View Request Details (`rfqInspectPr` Modal):** Needs single PR fetch + linked RFQ supplier bids (`Global Fasteners Corp`, `Precision Dynamics Ltd` are currently hardcoded in JSX).
- **Update / Continue Draft (`editingDraft`):** Needs `PATCH`/`PUT` endpoint to update draft fields and optionally transition status to `Submitted`.
- **Delete / Archive Request (`Remove Request` in `...` menu):** Needs `DELETE` or soft-archive endpoint.
- **Dispatch RFQ (`Dispatch RFQ` button) & Create PO (`Create PO` button):** Needs workflow transition endpoints (`Submitted` -> `RFQ in Progress`; `Approved` -> generate `PurchaseOrder`).

### 4.3 Suppliers (`SuppliersView.tsx`)

- **List & Search Suppliers:** Filters by `search` (`name`, `category`, `vendorCode`) and `complianceFilter` (`all`, `Compliant`, `action`). **Backend Status:** *Pending Backend Inspection*.
- **Add Supplier (`Onboard Supplier` Modal):** Sends `supName`, `supCategory`, `supLocation`, `supEmail`.
- **View Supplier Details & Edit Supplier:** *Not implemented in frontend* beyond table columns.
- **Renew Compliance Certificate (`resolvingSupplier` Modal):**
  - **Gap:** Frontend currently displays a static filename `ISO-9001-2015_NordicMetals_2027.pdf` without a real `<input type="file">`. Must be updated to upload the certificate file via `multipart/form-data` (to FastAPI -> Supabase Storage) alongside `newCertExpiry`, and mark `complianceStatus = 'Compliant'`.
- **Delete / Archive Supplier:** *Not implemented in frontend*.

### 4.4 Quotations & Supplier Comparison (`CompareQuotationsView.tsx`)

- **List Quotations / Upload PDF or XLSX / Extract Info / Run Gemini Analysis:**
  - **Frontend Gap:** There is no Quotations list screen and no quotation upload form (`multipart/form-data` for `.pdf` via PyMuPDF or `.xlsx` via `openpyxl`). Currently, the sidebar `Quotations` item directly opens `CompareQuotationsView` using hardcoded `INITIAL_QUOTATION_EVALUATIONS`.
  - **Multipart Upload Requirement (when Upload UI is added):** Must send `Content-Type: multipart/form-data` containing the binary file (`PDF`/`XLSX`), linked `purchase_request_id`, and `supplier_id` (exact field names pending backend router inspection), plus `Authorization` and `X-Organization-ID` headers.
- **Retrieve Quotations & Evaluation Comparison (`CompareQuotationsView.tsx`):**
  - Needs all quotations for `selectedPrId` (`PR-2024-088` / `PR-2024-082`), Gemini analysis summary (`whyCompetitive`, `remainingRisk`, `actionBeforeProceeding`), 6-factor comparison rows (`totalPrice`, `unitPrice`, `specMatchTitle`, `specMatchDetail`, `deliveryDays`, `deliveryDate`, `complianceStatus`, `warranty`, `paymentTerms`), weighted scoring coefficients (`weights`), and verification ID.
  - **Request Clarification Modal:** Needs backend email/communication endpoint to dispatch `clarificationMsg` to the selected supplier.
  - **Continue to Approval (`handleContinueApproval`):** Needs endpoint to record selected winning quotation/vendor and create/transition an `ApprovalRequest` into the approval queue.
  - **Export CSV / Download Evaluation Summary:** Currently generated client-side; verify if backend generates official PDF audit reports.

### 4.5 Approvals (`ApprovalDecisionView.tsx`)

- **Retrieve Approval Queue (`showQueueList`):** Lists `ApprovalRequest[]` with status filtering and counts (used for the sidebar badge `pendingApprovalsCount`).
- **Retrieve Approval Details (`#APR-104`):** Fetches requisition summary, recommended supplier/quote details, quote PDF URL (from Supabase Storage for `pdfModalOpen`), risk assessments, comparison bids matrix, and `AuditStep[]` timeline.
- **Approve & Authorize PO (`handleApproveClick`):** Sends `approvalId` and optional `notes`; backend must verify approver role/authority, update status, log audit entry, and atomically create the `PurchaseOrder` (`#PO-2024-049`).
- **Request Changes (`actionDialog === 'changes'`) & Reject Request (`actionDialog === 'reject'`):** Sends `approvalId` and mandatory rationale `dialogInput`; updates PR status and appends audit timeline entry.
- **Backend Status:** *Pending Backend Inspection — do not assume approval endpoints exist until backend routes are verified.*

### 4.6 Purchase Orders (`PurchaseOrdersView.tsx`)

- **List Purchase Orders & View Details (`inspectPo`):** Displays `poNumber`, `prId`, `supplierName`, `itemSummary`, `quantity`, `totalAmount`, `issuedDate`, `expectedDelivery`, `paymentTerms`, `status`, `notes`.
- **Update PO Status (`Mark Shipped` / `Confirm Receipt`):** Transitions `Issued` -> `In Transit` -> `Delivered`.
- **Generate PO / Download PDF / Send PO to Supplier:** Frontend currently generates a plain-text `.txt` download (`handleDownloadPo`). Backend PDF generation + Supabase Storage signed URL + supplier email dispatch must be verified in backend source.

### 4.7 Analytics (`AnalyticsView.tsx`)

- Needs backend aggregation endpoints for YTD spend, negotiated savings, average RFQ turnaround time, on-time PO fulfillment rate, and spend-by-category vs. budget allocation.

### 4.8 Organization Settings (`OrganizationSettingsView.tsx`)

- Frontend collects `execThreshold`, `paymentPolicy`, `requireIso`, `autoGeneratePo`. Needs backend `GET` / `PATCH` organization evaluation/approval policy endpoints.
- **Missing Frontend Views:** Organization creation, member list, member invitations, and role assignment (`Team Management`) are not implemented in the frontend.

---

## Section 5 — Authentication and Multi-Tenancy

### 5.1 Current Frontend State vs. Required Architecture

Currently, **authentication and multi-tenancy are not implemented** in `src/`:
- `Header.tsx` hardcodes `Sarah Jenkins` / `Senior Procurement Manager`.
- `Sidebar.tsx` hardcodes `ORGANIZATIONS` (`acme-global`, `acme-robotics`, `acme-apac`), and switching organizations only updates `selectedOrgId` string state without re-fetching data.

### 5.2 Required Supabase Auth (Google OAuth) Flow

1. **Initiate Google Login:** Frontend calls `supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin + '/auth/callback' } })`.
2. **OAuth Callback:** Google redirects back to the Supabase callback URL and then to the frontend redirect URL. `@supabase/supabase-js` parses the URL hash/code (`detectSessionInUrl: true` or `exchangeCodeForSession`) and stores the session.
3. **Retrieve Session & Access Token:** Frontend calls `await supabase.auth.getSession()` and subscribes via `supabase.auth.onAuthStateChange((event, session) => ...)` to keep `session?.access_token` synchronized in memory.
4. **Attach Token to FastAPI Requests:** Every API call attaches:
   ```http
   Authorization: Bearer <access_token>
   ```
5. **Logout:** Frontend calls `await supabase.auth.signOut()`, clears active organization state and cached React state, and redirects to the Login view.
6. **Expired Sessions:** Supabase JS auto-refreshes tokens before expiry (`autoRefreshToken: true`). If FastAPI returns `401 Unauthorized`, the centralized API client attempts a single `supabase.auth.refreshSession()` retry; if refresh fails, it signs the user out and redirects to Login with a session-expired notice.

### 5.3 Multi-Tenancy & Organization Header

- **Active Organization Selection:** After login, the frontend fetches the user's memberships from the backend (not a hardcoded array), selects an active `organization_id` (persisted in React state / `localStorage` as a convenience preference only), and renders the switcher in `Sidebar.tsx`.
- **Organization-Scoped Requests:** Every organization-scoped FastAPI request includes:
  ```http
  X-Organization-ID: <organization_uuid>
  ```
- **Role Enforcement:** UI may conditionally hide/disable controls (e.g., `Approve & Authorize PO` for non-approvers, `Organization Settings` for non-admins), **strictly as UX convenience**.

### 5.4 Mandatory Security Requirements

- **Never trust `X-Organization-ID` blindly:** The FastAPI dependency must extract `user_id` from the verified Supabase JWT and query the membership table (`user_id` + `organization_id`) on every request, returning `403 Forbidden` if the user is not a member or lacks the required role.
- **No secrets in frontend (`VITE_*`):** Never expose Supabase `service_role` keys, database connection strings, or `GEMINI_API_KEY` in `src/` or `VITE_*` variables.
- **Server-side authorization:** All approval, PO generation, and tenant isolation checks must execute on the FastAPI backend.

---

## Section 6 — Request and Response Schemas

> **Verification Notice:** Because the FastAPI backend source (`app/schemas/*.py`, `app/routers/*.py`) is not present in this workspace, **verified Pydantic request/response JSON schemas cannot be quoted**. Below are the **verified TypeScript payload structures currently constructed by the frontend** (`src/types/procurement.ts` and `src/components/*.tsx`) and the structural requirements for multipart uploads. Exact JSON keys (`snake_case` vs `camelCase`), UUID formats, and response wrappers must be confirmed against backend schemas.

### 6.1 Create / Draft Purchase Request (Verified Frontend Form State)

- **Endpoint:** *Backend Source Required* (`POST`)
- **Headers:** `Authorization: Bearer <access_token>`, `X-Organization-ID: <organization_uuid>`, `Content-Type: application/json`
- **Frontend Source (`PurchaseRequestsView.tsx` lines 173–191):**
```json
{
  "title": "CNC Machined Aluminum Enclosures",
  "category": "Hardware & Enclosures",
  "department": "Industrial Design",
  "quantity": 500,
  "unit": "units",
  "budget": 18400,
  "requiredDate": "Nov 15, 2024",
  "notes": "Tolerance ±0.05 mm, Anodized Matte Black",
  "status": "Submitted"
}
```
*(Note: Backend likely expects `snake_case` e.g. `required_by` as ISO date `YYYY-MM-DD`; verify in Pydantic schema.)*

### 6.2 AI Requisition Draft (Verified Frontend Input)

- **Endpoint:** *Backend Source Required* (`POST`)
- **Frontend Source (`PurchaseRequestsView.tsx` `aiPrompt`):**
```json
{
  "prompt": "Urgent tooling replacement: 6 sets of hardened D2 precision stamping dies for Line 4 housing press, needed by Nov 29."
}
```

### 6.3 Quotation Document Upload (Required `multipart/form-data` Structure)

- **Endpoint:** *Backend Source Required* (`POST`)
- **Headers:**
  - `Authorization: Bearer <access_token>`
  - `X-Organization-ID: <organization_uuid>`
  - *(Do **NOT** manually set `Content-Type`; let `fetch` set `multipart/form-data; boundary=...` automatically when passing `FormData`.)*
- **FormData Fields (Conceptual — verify exact field names in FastAPI `UploadFile` / `Form(...)` signature):**
  - `file`: Binary `.pdf` (parsed via PyMuPDF) or `.xlsx`/`.xls` (parsed via openpyxl)
  - `purchase_request_id`: UUID of target Purchase Request
  - `supplier_id`: UUID of target Supplier

### 6.4 Approval Decision (Verified Frontend State in `ApprovalDecisionView.tsx`)

- **Endpoint:** *Backend Source Required* (`POST`)
- **Approve Payload (`handleApproveClick`):**
```json
{
  "approverNotes": "Approved for immediate dispatch."
}
```
- **Request Changes / Reject Payload (`handleSubmitDialog`):**
```json
{
  "comment": "Confirm anodized finish thickness tolerance with supplier."
}
```

### 6.5 Supplier Onboarding & Certificate Renewal (`SuppliersView.tsx`)

- **Onboard Supplier:** `{ "name": "...", "category": "...", "location": "...", "contactEmail": "..." }`
- **Certificate Renewal:** Must use `multipart/form-data` carrying the PDF certificate file + `isoExpiry` date.

---

## Section 7 — Frontend API Client Design

The frontend uses **TypeScript** (`tsconfig.json`, `.ts`/`.tsx`). Maintain TypeScript across the API client layer without introducing JavaScript-only modules.

### 7.1 Proposed Directory Structure

```text
src/
└── services/
    ├── supabase.ts                # Supabase client initialization & auth session helpers
    └── api/
        ├── client.ts              # Centralized fetch wrapper, headers, refresh retry, ApiError
        ├── authApi.ts             # Current user profile & session bootstrap
        ├── organizationApi.ts     # Orgs, memberships, team roles, evaluation/org settings
        ├── supplierApi.ts         # Supplier CRUD, discovery, compliance cert upload
        ├── purchaseRequestApi.ts  # PR CRUD, filtering, AI draft extraction, RFQ dispatch
        ├── quotationApi.ts        # Quotation CRUD, multipart upload, Gemini analysis, comparison
        ├── approvalApi.ts         # Approval queue, approve/reject/changes, audit timeline
        ├── purchaseOrderApi.ts    # PO list/detail, generate PO, status update, PDF download
        └── analyticsApi.ts        # Dashboard KPIs, monthly spend, activity feed, category analytics
```

### 7.2 `client.ts` Architectural Responsibilities

1. **Base URL Configuration:** Read `import.meta.env.VITE_API_BASE_URL` (fail fast in dev if missing, normalize trailing slashes).
2. **Authentication Token Injection:** Retrieve current session token via `supabase.auth.getSession()` and inject `Authorization: Bearer <access_token>`.
3. **Organization Header Injection:** Accept or read active `organizationId` and inject `X-Organization-ID: <organization_uuid>` on all tenant-scoped requests.
4. **JSON vs. `FormData` Handling:**
   - For JSON payloads: stringify body and set `Content-Type: application/json`.
   - For `FormData` uploads: **omit** `Content-Type` header so the browser attaches the multipart boundary automatically.
   - Support binary `Blob` downloads (e.g., PO PDFs, evaluation reports).
5. **Request Cancellation:** Accept optional `AbortSignal` (`signal`) in every API method so React `useEffect` cleanups cancel stale search/filter requests and prevent race conditions.
6. **Session Expiration Handling:** On `401 Unauthorized`, attempt a single `supabase.auth.refreshSession()`; replay the request once with the new token; on second failure, trigger global sign-out callback.
7. **Normalized Error Handling:** Parse FastAPI JSON error bodies (`detail` string or `422` validation array) into a typed `ApiError` class (`status`, `code`, `message`, `fieldErrors`).

---

## Section 8 — Frontend to Backend Field Mapping

> **Mapping Rule:** Frontend property names are verified directly from `src/types/procurement.ts` and `src/components/*.tsx`. Because backend SQLAlchemy/Pydantic models are unavailable, the **Backend Field** column records expected Python `snake_case` conventions as **`Unverified (inspect backend schema)`**.

### 8.1 Purchase Requests (`PurchaseRequest` in `src/types/procurement.ts`)

| Frontend Field | Backend Field | Data Type | Required | Notes |
|---|---|---|---|---|
| `id` | *Unverified* (`id` / `pr_number`) | `string` (UUID / display code) | Yes | Frontend currently uses display ID `'PR-2024-089'` as primary key |
| `title` | *Unverified* (`title`) | `string` | Yes | Form field `formTitle` |
| `sku` | *Unverified* | `string` | No | Optional part SKU |
| `quantity` | *Unverified* (`quantity`) | `number` (integer) | Yes | Must be positive (`min="1"` in form) |
| `unit` | *Unverified* (`unit`) | `string` | Yes | e.g., `'units'`, `'pcs'`, `'sets'` |
| `requester` / `requesterRole` | *Unverified* (`requester_id`) | `string` | Server-derived | Frontend hardcodes `'Sarah Jenkins'`; backend must derive from JWT user |
| `department` | *Unverified* (`department`) | `string` | Yes | Form field `formDepartment` |
| `costCenter` | *Unverified* (`cost_center`) | `string` | No | Currently hardcoded `'Cost Center #402'` on creation |
| `category` | *Unverified* (`category`) | `PurchaseCategory` enum | Yes | 6 frontend categories |
| `budget` | *Unverified* (`budget`) | `number` | No | Form field `formBudget` (USD) |
| `requiredDate` | *Unverified* (`required_by`) | `string` (ISO date) | No | Frontend uses formatted string (`'Nov 15, 2024'`); convert to `YYYY-MM-DD` |
| `status` | *Unverified* (`status`) | `PurchaseRequestStatus` enum | Yes | `'Draft'`, `'Submitted'`, `'RFQ in Progress'`, `'Evaluation'`, `'Pending Approval'`, `'Approved'`, `'PO Created'`, `'Changes Requested'`, `'Rejected'` |
| `notes` | *Unverified* (`notes` / `specifications`) | `string` / JSONB | No | Form field `formNotes` |
| `poNumber` | *Unverified* (`purchase_order_id`) | `string` | No | Linked PO reference |

### 8.2 Suppliers (`Supplier` in `src/types/procurement.ts`)

| Frontend Field | Backend Field | Data Type | Required | Notes |
|---|---|---|---|---|
| `id` / `vendorCode` | *Unverified* | `string` | Yes | UUID + display code (`'V-4089'`) |
| `name` | *Unverified* (`name`) | `string` | Yes | Form field `supName` |
| `initials` | *Derived in UI* | `string` | No | Compute client-side from `name` |
| `category` | *Unverified* | `string` | Yes | Form field `supCategory` |
| `location` | *Unverified* | `string` | No | Form field `supLocation` |
| `tier` | *Unverified* | `'Tier-1 Verified' \| 'Preferred' \| 'Standard'` | No | Supplier classification |
| `rating` / `onTimeRate` | *Unverified* | `string` / `number` | No | Computed performance metrics |
| `activeOrders` | *Unverified* | `number` | No | Count of active POs |
| `complianceStatus` | *Unverified* | `'Compliant' \| 'Certificate Expired' \| 'Review Required'` | Yes | Drives dashboard attention alert |
| `isoCertificate` / `isoExpiry` | *Unverified* | `string` / `date` | No | Updated via certificate renewal modal |
| `paymentTerms` | *Unverified* | `string` | No | e.g., `'Net 45 Days'` |
| `contactEmail` | *Unverified* (`email`) | `string` | Yes | Form field `supEmail` |

### 8.3 Quotations & Comparison (`QuotationEvaluation` & `VendorQuoteOption`)

| Frontend Field | Backend Field | Data Type | Required | Notes |
|---|---|---|---|---|
| `prId` | *Unverified* (`purchase_request_id`) | `string` | Yes | Parent PR reference |
| `evalRef` | *Unverified* | `string` | No | Evaluation reference code |
| `allocatedBudget` | *Unverified* | `number` | Yes | From PR budget |
| `recommendedVendorId` | *Unverified* | `string` | No | Winning/recommended quote ID |
| `recommendationSummary` | *Unverified* (Gemini output) | `{ whyCompetitive, remainingRisk, actionBeforeProceeding }` | No | AI comparison narrative |
| `vendors[].supplierName` | *Unverified* | `string` | Yes | Joined from `Supplier` |
| `vendors[].score` | *Unverified* | `number` | No | Composite weighted evaluation score (0–100) |
| `vendors[].totalPrice` / `unitPrice` | *Unverified* | `number` | Yes | Commercial pricing extracted from quote |
| `vendors[].specMatchTitle` / `specMatchDetail` / `specMet` | *Unverified* | `string` / `boolean` | No | Gemini spec matching output |
| `vendors[].deliveryDays` / `deliveryDate` | *Unverified* | `number` / `date` | No | Lead time & promised delivery |
| `vendors[].complianceStatus` / `complianceValid` | *Unverified* | `string` / `boolean` | No | ISO/RoHS/REACH check |
| `vendors[].warranty` / `paymentTerms` | *Unverified* | `string` | No | Commercial terms |

### 8.4 Approvals (`ApprovalRequest` & `AuditStep`)

| Frontend Field | Backend Field | Data Type | Required | Notes |
|---|---|---|---|---|
| `id` | *Unverified* | `string` | Yes | Display code `#APR-104` / UUID |
| `prId` | *Unverified* (`purchase_request_id`) | `string` | Yes | Linked PR |
| `status` | *Unverified* | `'Waiting for Your Approval' \| 'Approved & PO Authorized' \| 'Changes Requested' \| 'Rejected'` | Yes | Server-controlled state machine |
| `authorizedBudget` / `proposedTotal` / `netSavings` | *Unverified* | `number` | Yes | Financial summary chips |
| `supplierName` / `quotePdfName` | *Unverified* | `string` | Yes | Recommended quote & signed Storage PDF URL |
| `approverNotes` | *Unverified* (`notes` / `comment`) | `string` | No | Required when rejecting or requesting changes |
| `generatedPoNumber` | *Unverified* | `string` | No | Returned on approval |
| `timeline` (`AuditStep[]`) | *Unverified* (Audit logs) | Array | Yes | `{ title, timestamp, description, state }` |

### 8.5 Purchase Orders (`PurchaseOrder`)

| Frontend Field | Backend Field | Data Type | Required | Notes |
|---|---|---|---|---|
| `poNumber` | *Unverified* | `string` | Yes | Unique PO identifier |
| `prId` | *Unverified* (`purchase_request_id`) | `string` | Yes | Source PR |
| `supplierName` | *Unverified* (`supplier_id`) | `string` | Yes | Awarded supplier |
| `itemSummary` / `quantity` | *Unverified* | `string` | Yes | Line item summary |
| `totalAmount` | *Unverified* | `number` | Yes | Authorized contract amount |
| `issuedDate` / `expectedDelivery` | *Unverified* | `string` (ISO date) | Yes | Order & delivery dates |
| `paymentTerms` | *Unverified* | `string` | Yes | Agreed payment terms |
| `status` | *Unverified* | `'Issued' \| 'In Transit' \| 'Delivered'` | Yes | Updated via `Mark Shipped` / `Confirm Receipt` |

### 8.6 Organizations & Memberships (`Sidebar.tsx`, `OrganizationSettingsView.tsx`)

| Frontend Field | Backend Field | Data Type | Required | Notes |
|---|---|---|---|---|
| `selectedOrgId` (`id`, `name`, `region`) | *Unverified* (`organizations`) | `string` | Yes | Currently static `ORGANIZATIONS` in `mockProcurementData.ts` |
| `execThreshold` | *Unverified* | `number` | Yes | Approval threshold in `OrganizationSettingsView.tsx` |
| `paymentPolicy` | *Unverified* | `string` | Yes | Corporate benchmark (`Net 60 Days`) |
| `requireIso` / `autoGeneratePo` | *Unverified* | `boolean` | Yes | Policy toggles |
| *Organization Members* (`email`, `role`) | *Unverified* | `string` / enum | — | **Not implemented in frontend** |

---

## Section 9 — Business Workflows and API Sequences

All unverified backend routes are explicitly marked `[Backend Source Required]`.

### 9.1 Google Login

```mermaid
sequenceDiagram
    actor User
    participant UI as React Login View (Missing in Frontend)
    participant Supa as Supabase Auth
    participant API as FastAPI [Backend Source Required]

    User->>UI: Click "Sign in with Google"
    UI->>Supa: signInWithOAuth({ provider: "google" })
    Supa-->>User: Redirect to Google Consent Screen
    User-->>UI: Redirect to /auth/callback with auth code
    UI->>Supa: getSession() / exchangeCodeForSession()
    Supa-->>UI: Session { access_token, user }
    UI->>API: GET User Profile & Org Memberships [Backend Source Required]<br/>Authorization: Bearer <access_token>
    API-->>UI: User profile + organizations list
```

### 9.2 Organization Creation

```mermaid
sequenceDiagram
    actor User
    participant UI as Organization Modal (Missing in Frontend)
    participant API as FastAPI [Backend Source Required]
    participant DB as Supabase PostgreSQL

    User->>UI: Submit new organization name & settings
    UI->>API: POST Create Organization [Backend Source Required]<br/>Authorization: Bearer <access_token>
    API->>DB: Insert organization + admin membership for user_id
    DB-->>API: Created org UUID
    API-->>UI: 201 Created { organization }
    UI->>UI: Set active selectedOrgId & refresh workspace
```

### 9.3 Creating a Purchase Request (Form & AI Draft)

```mermaid
sequenceDiagram
    actor User
    participant UI as PurchaseRequestsView.tsx
    participant API as FastAPI [Backend Source Required]
    participant Gemini as Google Gemini API
    participant DB as Supabase PostgreSQL

    alt AI Requirement Assistant
        User->>UI: Enter prompt in aiPrompt & click "Draft Request"
        UI->>API: POST AI Draft PR [Backend Source Required]<br/>Bearer + X-Organization-ID
        API->>Gemini: Extract item, qty, category, budget, specs
        Gemini-->>API: Structured PR draft JSON
        API-->>UI: Extracted draft fields
    end
    User->>UI: Submit New Request modal
    UI->>API: POST Create PR [Backend Source Required]<br/>Bearer + X-Organization-ID
    API->>DB: Verify org membership & insert PR (scoped to org_id)
    DB-->>API: Created PR record
    API-->>UI: 201 Created { purchase_request }
```

### 9.4 Adding a Supplier & Renewing Compliance

```mermaid
sequenceDiagram
    actor User
    participant UI as SuppliersView.tsx
    participant API as FastAPI [Backend Source Required]
    participant Storage as Supabase Storage
    participant DB as Supabase PostgreSQL

    User->>UI: Submit "Onboard Supplier" modal
    UI->>API: POST Create Supplier [Backend Source Required]<br/>Bearer + X-Organization-ID
    API->>DB: Insert supplier scoped to org_id
    DB-->>API: Supplier record
    API-->>UI: 201 Created

    opt Renew Expired ISO Certificate
        User->>UI: Upload cert file + expiry [File input missing in UI]
        UI->>API: POST Upload Compliance Cert (multipart/form-data) [Backend Source Required]
        API->>Storage: Store PDF in org-scoped bucket
        API->>DB: Update complianceStatus = Compliant & isoExpiry
        API-->>UI: 200 OK
    end
```

### 9.5 Uploading a Quotation (PDF / XLSX)

```mermaid
sequenceDiagram
    actor User
    participant UI as Upload Quotation UI (Missing in Frontend)
    participant API as FastAPI [Backend Source Required]
    participant Parser as PyMuPDF / openpyxl
    participant Storage as Supabase Storage
    participant DB as Supabase PostgreSQL

    User->>UI: Select PR, Supplier, and .pdf/.xlsx file
    UI->>API: POST Upload Quotation (multipart/form-data) [Backend Source Required]<br/>Bearer + X-Organization-ID
    API->>Storage: Upload original file
    API->>Parser: Extract line items, prices, terms, lead time
    Parser-->>API: Extracted raw text / structured tables
    API->>DB: Save quotation & extraction metadata
    API-->>UI: 201 Created { quotation }
```

### 9.6 AI Quotation Analysis

```mermaid
sequenceDiagram
    actor User
    participant UI as CompareQuotationsView.tsx
    participant API as FastAPI [Backend Source Required]
    participant Gemini as Google Gemini API
    participant DB as Supabase PostgreSQL

    User->>UI: Trigger / View AI Quotation Analysis
    UI->>API: POST Run Analysis [Backend Source Required]<br/>Bearer + X-Organization-ID
    API->>DB: Load PR specifications + extracted quotation data
    API->>Gemini: Compare specs, risks, commercial terms
    Gemini-->>API: Spec match results + risk notes + summary
    API->>DB: Persist quotation_analysis
    API-->>UI: Analysis payload
```

### 9.7 Supplier Comparison

```mermaid
sequenceDiagram
    actor User
    participant UI as CompareQuotationsView.tsx
    participant API as FastAPI [Backend Source Required]
    participant DB as Supabase PostgreSQL

    User->>UI: Open Quotations for PR (e.g. PR-2024-088)
    UI->>API: GET PR Comparison & Evaluation [Backend Source Required]<br/>Bearer + X-Organization-ID
    API->>DB: Fetch all quotations, analyses, and org evaluation weights
    API-->>UI: 6-factor matrix + recommended vendor + weights
    User->>UI: Select vendor & click "Continue to Approval"
    UI->>API: POST Route to Approval [Backend Source Required]
    API->>DB: Create ApprovalRequest & update PR status
    API-->>UI: Redirect to ApprovalDecisionView
```

### 9.8 Approval

```mermaid
sequenceDiagram
    actor Approver
    participant UI as ApprovalDecisionView.tsx
    participant API as FastAPI [Backend Source Required]
    participant DB as Supabase PostgreSQL

    Approver->>UI: Open #APR-104 (PR-2024-089)
    UI->>API: GET Approval Details [Backend Source Required]<br/>Bearer + X-Organization-ID
    API->>DB: Verify org membership & fetch approval + audit timeline
    API-->>UI: ApprovalRequest payload
    Approver->>UI: Enter notes & click "Approve & Authorize PO" (or Reject / Request Changes)
    UI->>API: POST Approval Decision [Backend Source Required]
    API->>DB: Verify Approver role -> Update approval & PR -> Insert audit log
    API-->>UI: Updated approval + timeline
```

### 9.9 Purchase Order Generation

```mermaid
sequenceDiagram
    actor Approver
    participant UI as ApprovalDecisionView.tsx / PurchaseOrdersView.tsx
    participant API as FastAPI [Backend Source Required]
    participant Storage as Supabase Storage
    participant DB as Supabase PostgreSQL

    Approver->>UI: Authorize Approval or click "Create PO"
    UI->>API: POST Generate PO [Backend Source Required]<br/>Bearer + X-Organization-ID
    API->>DB: Verify approval state & insert PurchaseOrder (#PO-2024-049)
    API->>Storage: Generate & store official PO PDF
    API-->>UI: Created PO + PDF download URL
    UI->>UI: Update PO list & navigate to PurchaseOrdersView
```

---

## Section 10 — API Gap Analysis

| Feature | Frontend Status | Backend Status | Integration Status | Priority | Required Work |
|---|---|---|---|---|---|
| Google OAuth & Session Management | Missing (`Header.tsx` hardcoded user) | Unverified (Supabase Auth expected) | Not Integrated | **P0** | Install `@supabase/supabase-js`, add Login & OAuth callback views, wire `Authorization: Bearer` |
| Multi-Tenant Org Selection & Guard | Mocked (`ORGANIZATIONS` array) | Unverified (`X-Organization-ID` expected) | Not Integrated | **P0** | Fetch user org memberships, attach `X-Organization-ID`, enforce membership on backend |
| Team Management & RBAC | Missing (no UI) | Unverified | Not Integrated | **P0** | Build Team Management UI + verify backend role checks (Approver/Admin) |
| Approval Workflow & Authorization | Implemented UI (`ApprovalDecisionView.tsx`) | Unverified | Mocked | **P0** | Verify/build approval endpoints with strict role authorization and atomic PO creation |
| Purchase Requests CRUD + AI Draft | Implemented UI (`PurchaseRequestsView.tsx`) | Unverified | Mocked (local state + regex heuristic) | **P1** | Wire CRUD endpoints and replace `handleAiDraft` with backend Gemini endpoint |
| Quotation Upload (PDF/XLSX) | Missing (no `<input type="file">`) | Unverified (PyMuPDF/openpyxl) | Not Integrated | **P1** | Add upload modal/form using `multipart/form-data`, wire Supabase Storage |
| AI Quotation Analysis & Comparison | Implemented UI (`CompareQuotationsView.tsx`) | Unverified | Mocked | **P1** | Wire Gemini analysis & multi-vendor comparison evaluation endpoints |
| Suppliers & ISO Cert Renewal | Implemented UI (`SuppliersView.tsx`) | Unverified | Mocked (fake PDF label) | **P1** | Add real file input in certificate renewal modal + wire supplier/storage APIs |
| Purchase Orders & PDF Export | Implemented UI (`PurchaseOrdersView.tsx`) | Unverified | Mocked (`.txt` download) | **P1** | Wire PO generation, status transitions, backend PDF generation & email dispatch |
| PR Details Dedicated View | Partial (Modal only) | Unverified | Mocked | **P2** | Add URL route & detail page or expand modal with live RFQ bid fetch |
| Dashboard KPIs & Spend Chart | Implemented UI (`OverviewView.tsx`) | Unverified | Mocked | **P2** | Connect KPIs, attention queue, spend series, and activity feed endpoints |
| Analytics & Category Budgets | Implemented UI (`AnalyticsView.tsx`) | Unverified | Mocked | **P2** | Connect aggregated analytics endpoint |
| Organization & Evaluation Policies | Partial (`OrganizationSettingsView.tsx`) | Unverified | Mocked | **P2** | Connect org policy GET/PATCH and editable evaluation weights |
| Supplier Discovery | Missing (no UI) | Unverified | Not Integrated | **P3** | Confirm if external discovery exists in backend; build UI if supported |

---

## Section 11 — Error Handling and UX Requirements

Every view in `src/components/` currently lacks API loading skeletons and API error states. Implement consistent handling in `src/services/api/client.ts` and UI components:

| Condition / HTTP Status | Required User-Facing UX Behavior |
|---|---|
| `400 Bad Request` | Display inline alert banner explaining the invalid operation; re-enable submit buttons. |
| `401 Unauthorized` | Attempt silent token refresh once. On failure, clear session, redirect to Login, and display `"Your session has expired. Please sign in again."` |
| `403 Forbidden` | Display permission notice (`"You do not have permission or organization access to perform this action."`); prevent retry loops. |
| `404 Not Found` | Show clean not-found card with a `"Back to List"` navigation button (e.g., if a PR or Approval ID no longer exists). |
| `409 Conflict` | Show conflict banner (e.g., `"This approval request was already decided by another approver."`) and offer a `"Refresh Data"` button. |
| `413 Payload Too Large` | Validate max file size client-side before upload and show `"File exceeds maximum allowed size."` |
| `422 Validation Error` | Map backend field errors directly beneath matching form inputs (`title`, `budget`, `quantity`, etc.). |
| `429 Rate Limit` | Disable AI/upload trigger temporarily and show `"Too many requests. Please wait a moment and try again."` |
| `500 Internal Server Error` | Show non-technical error banner with a `"Retry"` button; never display raw stack traces. |
| Network Failures (`TypeError` / Offline) | Detect network/timeout error and show retryable offline banner without losing unsaved form inputs. |
| Gemini Analysis Failures | Show partial extraction state if document parsed, plus `"AI analysis could not be completed. Retry analysis"` button. |
| Unsupported File Formats | Restrict `<input type="file" accept=".pdf,.xlsx,.xls">` and reject invalid MIME types/extensions before upload. |

**Mandatory Interactive UX Controls:**
- **Loading Indicators:** Table/card skeleton placeholders matching exact row geometry; button spinners (`disabled={isSubmitting}`) on submit/approve/upload.
- **Empty States:** Clear explanation + primary CTA (e.g., `"Create First Purchase Request"`).
- **Success Notifications:** Non-blocking toast banners (`globalToast` pattern in `App.tsx`).
- **Destructive Confirmations:** Confirmation modal before `Remove Request` (`PurchaseRequestsView.tsx`), `Reject Request` (`ApprovalDecisionView.tsx`), or supplier deletion.

---

## Section 12 — Environment Configuration

### 12.1 Required Frontend Environment Variables (`.env` / `.env.local`)

Vite only exposes variables prefixed with `VITE_` to browser code (`import.meta.env.VITE_*`):

| Variable | Exposure | Purpose |
|---|---|---|
| `VITE_API_BASE_URL` | Public (Client) | Base URL of the FastAPI backend (e.g., `http://localhost:8000` in local dev or production API origin) |
| `VITE_SUPABASE_URL` | Public (Client) | Supabase project URL for `@supabase/supabase-js` |
| `VITE_SUPABASE_ANON_KEY` | Public (Client) | Supabase anonymous/public key (safe for browser when RLS & backend auth are enforced) |

### 12.2 Backend-Only Secrets (NEVER place in `VITE_*` or frontend files)

- `SUPABASE_SERVICE_ROLE_KEY` — Bypasses RLS; strictly FastAPI backend only.
- `DATABASE_URL` — PostgreSQL credentials; strictly FastAPI backend only.
- `GEMINI_API_KEY` — Currently listed in `.env.example`; must remain **strictly backend-only** (`os.environ`) and never be prefixed with `VITE_` or imported into `src/`.
- `SMTP_*` / Email provider keys — Strictly FastAPI backend only.

---

## Section 13 — Implementation Roadmap

### Phase 1: API Client, Supabase Session, Google OAuth & Tenant Selection
- **Frontend:** Install `@supabase/supabase-js` (and `react-router-dom` if URL routing is adopted); create `src/services/supabase.ts` and `src/services/api/client.ts`; build Login + `/auth/callback` views; replace hardcoded `ORGANIZATIONS` and `Sarah Jenkins` in `Sidebar.tsx` and `Header.tsx`.
- **Backend Dependencies:** Auth user/membership endpoint(s) and `X-Organization-ID` guard.
- **Completion Criteria:** Unauthenticated users cannot access workspace; authenticated users load their real org list and persist session across refresh.

### Phase 2: Supplier CRUD & Purchase Request CRUD
- **Frontend:** Wire `SuppliersView.tsx` (add real `<input type="file">` for ISO cert renewal) and `PurchaseRequestsView.tsx` (CRUD, server-side search/filter/pagination, AI draft endpoint replacing `handleAiDraft`).
- **Backend Dependencies:** Supplier endpoints, Storage cert upload, PR endpoints, Gemini PR extraction endpoint.
- **Completion Criteria:** Creating, editing, filtering, and deleting PRs/Suppliers persist in Supabase PostgreSQL across reloads.

### Phase 3: Quotation CRUD, File Upload & AI Analysis
- **Frontend:** Build Quotations list view and Upload Quotation (`multipart/form-data`) modal for `.pdf`/`.xlsx`; wire Gemini analysis trigger and results display.
- **Backend Dependencies:** Quotation endpoints, Supabase Storage upload, `PyMuPDF` / `openpyxl` parsers, Gemini analysis service.
- **Completion Criteria:** Uploaded PDF/XLSX is stored, parsed, analyzed by Gemini, and displayed without mock data.

### Phase 4: Supplier Comparison & Evaluation Engine
- **Frontend:** Wire `CompareQuotationsView.tsx` to live PR quotations, spec match breakdown, weighted scoring, clarification email dispatch, and routing to approval.
- **Backend Dependencies:** Comparison/evaluation endpoints, email service, evaluation policy weights.
- **Completion Criteria:** Matrix reflects real database quotations and routes selected vendor to approval queue.

### Phase 5: Approval Workflows
- **Frontend:** Wire `ApprovalDecisionView.tsx` queue, detail view, quote PDF viewer (signed Storage URL), `Approve & Authorize PO`, `Request Changes`, `Reject Request`, and audit timeline.
- **Backend Dependencies:** Approval endpoints with role-based access enforcement and audit logging.
- **Completion Criteria:** Only authorized roles can approve; decisions update PR status and timeline atomically.

### Phase 6: Purchase Orders
- **Frontend:** Wire `PurchaseOrdersView.tsx` list, detail modal, shipment/receipt status updates, and official PO PDF download.
- **Backend Dependencies:** PO generation, status update, PDF generator, Storage signed URL, supplier email dispatch.
- **Completion Criteria:** Approving a PR creates a real PO viewable and downloadable in `PurchaseOrdersView.tsx`.

### Phase 7: Dashboard & Analytics
- **Frontend:** Wire `OverviewView.tsx` KPIs, attention queue, spend bar chart, activity feed, and `AnalyticsView.tsx` category breakdowns; wire `OrganizationSettingsView.tsx` policy persistence.
- **Backend Dependencies:** Dashboard/analytics aggregation endpoints and organization policy endpoints.
- **Completion Criteria:** Zero references to `src/data/mockProcurementData.ts` remain in production views.

---

## Section 14 — Testing Checklist

- **Authentication:** Unauthenticated requests redirect to Google Login; logout clears session, org ID, and cached state; browser refresh preserves valid session.
- **Token Validation & Expiry:** Missing/malformed JWT returns `401`; expired JWT triggers single refresh attempt; invalid refresh forces re-login.
- **Organization Membership & Cross-Tenant Isolation:**
  - Sending `X-Organization-ID` of Org B while authenticated as a member of Org A returns `403 Forbidden`.
  - Omitting `X-Organization-ID` on tenant-scoped endpoints returns `400`/`422`.
  - PRs, suppliers, quotations, approvals, and POs created in Org A never appear in Org B queries or global `⌘K` search.
- **CRUD Operations:** Create, search, filter, paginate, update, and delete/archive for PRs and Suppliers persist in PostgreSQL.
- **Document Uploads:** Valid `.pdf` and `.xlsx` files upload via `multipart/form-data`; oversized (`413`) and invalid extensions (`.exe`, `.txt`) are rejected cleanly.
- **AI Analysis & Spec Matching:** Gemini extraction handles malformed/partial documents gracefully with retry option; spec mismatches flag `specMet = false` accurately.
- **Approval Permissions:** Standard requester cannot call Approve/Reject endpoints (`403 Forbidden`); double-approval returns `409 Conflict`; approval generates PO once.
- **Error Handling & Responsiveness:** Simulate `400`, `403`, `404`, `422`, `429`, `500`, and network offline states across desktop (`1440px`) and mobile (`375px`) viewports.

---

## Backend Information Required

Because the FastAPI backend repository was **not included in this workspace**, please provide the following files or outputs to replace all **`Backend Source Required`** placeholders with verified endpoint contracts:

1. **FastAPI App Entry & Router Registration**
   - `main.py` / `app/main.py` (CORS configuration, API prefix such as `/api/v1`, router mounts)
2. **Router Files**
   - All files in `app/routers/` or `app/api/` (Auth, Organizations/Teams, Suppliers, Purchase Requests, Quotations, Comparisons/Evaluations, Approvals, Purchase Orders, Analytics, Notifications/Emails)
3. **Authentication & Multi-Tenancy Dependencies**
   - `app/dependencies.py` / `app/core/auth.py` / `app/core/security.py` (exact Supabase JWT verification, `X-Organization-ID` header extraction, role-checking dependency functions)
4. **Pydantic Request & Response Schemas**
   - All files in `app/schemas/` (exact field names, types, enums, pagination envelope, and error formats)
5. **SQLAlchemy Models & Migrations**
   - All files in `app/models/` and `alembic/versions/` (to verify database columns, foreign keys, and status enums)
6. **Service & Integration Modules**
   - `PyMuPDF` / `openpyxl` extraction service
   - Google Gemini integration & prompt schemas
   - Supabase Storage upload/signed-URL helper
   - PO PDF generation & email sending service
   - Any external supplier discovery integration module
7. **Live OpenAPI Schema (Recommended)**
   - Exported `openapi.json` from the running FastAPI instance (`GET /openapi.json`), which verifies every path, parameter, request body, and response schema unambiguously.
