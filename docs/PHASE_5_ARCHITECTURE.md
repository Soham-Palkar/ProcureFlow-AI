# Phase 5 — AI Quotation Evaluation & Supplier Comparison
## Technical Architecture Blueprint

**Document Version:** 1.0  
**Prepared:** 2026-11-30  
**Status:** Planning — No code modified

---

## Table of Contents

1. [Current Architecture Audit](#1-current-architecture-audit)
2. [Reusable Modules](#2-reusable-modules)
3. [Identified Gaps](#3-identified-gaps)
4. [Proposed Phase 5 Architecture](#4-proposed-phase-5-architecture)
5. [Database Schema Changes](#5-database-schema-changes)
6. [Backend API Design](#6-backend-api-design)
7. [Frontend Component Structure](#7-frontend-component-structure)
8. [Evaluation & Scoring Formulas](#8-evaluation--scoring-formulas)
9. [AI Integration Design](#9-ai-integration-design)
10. [Testing Strategy](#10-testing-strategy)
11. [Implementation Plan](#11-ordered-implementation-plan)

---

## 1. Current Architecture Audit

### 1.1 Technology Stack (Verified)

| Layer | Technology |
|---|---|
| Frontend | React 18 + TypeScript + Vite |
| Styling | Tailwind CSS (Material 3 design tokens) |
| Backend | FastAPI + Python 3.10 |
| ORM | SQLAlchemy |
| Validation | Pydantic v2 |
| Database | Supabase PostgreSQL |
| Auth | Supabase Auth + Bearer tokens + X-Organization-ID header |
| AI | Gemini 2.5 Flash via google-genai SDK |
| Discovery | Olostep API |

### 1.2 Existing Models

#### `purchase_requests` — `backend/app/models/purchase_request.py`

| Column | Type | Notes |
|---|---|---|
| id | UUID | PK, gen_random_uuid() |
| organization_id | UUID | FK → organizations (CASCADE) |
| title | String(255) | Required |
| description | Text | Optional |
| category | String(100) | Optional |
| quantity | Integer | Required |
| unit | String(50) | Optional |
| specifications | JSONB | Flat dict: `{spec_name: value}` |
| budget | Numeric(12,2) | Optional |
| required_by | Date | Optional |
| status | String(30) | draft / submitted / rfq_in_progress / … |
| created_at | DateTime(tz) | — |

> **Key detail:** `specifications` is a **plain flat dict** `{key: value}` — no nested structure.
> The Phase 5 technical compliance engine must work with this format directly.

#### `quotations` — `backend/app/models/quotation.py`

| Column | Type | Notes |
|---|---|---|
| id | UUID | PK |
| organization_id | UUID | FK → organizations |
| supplier_id | UUID | FK → suppliers |
| purchase_request_id | UUID | FK → purchase_requests |
| total_amount | Numeric(12,2) | Nullable |
| currency | String(10) | Default: INR |
| delivery_days | Integer | Nullable |
| warranty | Text | Nullable |
| payment_terms | Text | Nullable |
| document_path | Text | Local file path |
| status | String(30) | received / analyzed / … |
| analysis_result | JSONB | Full Gemini extraction + spec comparison |
| analysis_status | String(30) | not_analyzed / processing / completed / failed |
| analyzed_at | DateTime(tz) | Nullable |
| analysis_error | Text | Nullable |

> **⚠️ CRITICAL BUG FOUND:** `backend/app/routes/quotations.py` lines 47–48 (the `reset_quotation_analysis()` function) references `quotation.evaluation_result`, `quotation.evaluation_status`, and `quotation.evaluated_at` — but **these three columns do not exist on the SQLAlchemy model**. SQLAlchemy silently ignores `setattr` on unknown attributes on tracked instances. Phase 5 must add these columns to the model as a first step.

#### `suppliers` — `backend/app/models/supplier.py`

| Column | Type | Notes |
|---|---|---|
| id | UUID | PK |
| organization_id | UUID | FK → organizations |
| name | String(255) | Required |
| email, phone, website, address | — | Optional |
| gst_number | String(50) | Optional |
| category | String(100) | Optional |
| status | String(30) | pending / under_review / approved / rejected |

#### `approvals` — `backend/app/models/approval.py`

| Column | Type | Notes |
|---|---|---|
| id | UUID | PK |
| organization_id | UUID | FK |
| purchase_request_id | UUID | FK → purchase_requests |
| approver_name | String(255) | — |
| decision | String(30) | approved / rejected / changes_requested |
| comments | Text | — |
| decided_at | DateTime(tz) | — |

> **Gap:** No link to the winning quotation from the approval record. Phase 5 should extend this.

#### `purchase_orders` — `backend/app/models/purchase_order.py`

| Column | Type | Notes |
|---|---|---|
| id | UUID | PK |
| organization_id | UUID | FK |
| supplier_id | UUID | FK → suppliers |
| purchase_request_id | UUID | FK → purchase_requests |
| quotation_id | UUID | FK → quotations |
| po_number | String(100) | — |
| total_amount | Numeric(12,2) | — |
| status | String(30) | Issued / In Transit / Delivered |

#### Supplier Verification Tables (Phase 4 — complete)
- `supplier_reviews` — one-to-one with supplier
- `supplier_documents` — many per supplier
- `supplier_audit_logs` — immutable log

### 1.3 Existing Services

#### `backend/app/services/quotation_extractor.py`
- **Responsibility:** Extract raw text from PDF (PyMuPDF) and Excel (openpyxl) quotation documents
- **Input:** `file_bytes: bytes`, `filename: str`
- **Output:** `{filename, file_type, text, warning}`
- **Reusable:** ✅ Completely reusable as-is

#### `backend/app/services/quotation_analyzer.py`
- **Responsibility:** Call Gemini 2.5 Flash to extract structured data from quotation text
- **Extracted schema:** `supplier_name`, `quotation_number`, `total_amount`, `currency`, `delivery_days`, `warranty`, `payment_terms`, `validity_days`, `items[]` (each with `product_name`, `quantity`, `unit`, `unit_price`, `line_total`, `specifications[]`), `exclusions[]`, `additional_notes`
- **Temperature:** 0 (deterministic)
- **Reusable:** ✅ Completely reusable — Phase 5 consumes `analysis_result` already stored on the quotation

#### `backend/app/services/specification_matcher.py`
- **Responsibility:** Compare PR specifications against quoted specifications
- **Key functions:**
  - `normalize_key(name)` — case-insensitive, strips whitespace/punctuation
  - `parse_numeric(val)` — handles comma separators, int/float
  - `parse_quantity_and_unit(val)` — splits `"500 kg"` → `(500.0, "kg")`
  - `compare_single_value(spec_name, requested, quoted)` → `(status, explanation)`
    — statuses: `matched | mismatched | missing | not_comparable`
  - `compare_specifications(requested_specs, quoted_specs, quoted_item)` → full comparison dict
- **Reusable:** ✅ Completely reusable — Phase 5 scoring engine calls this directly

### 1.4 Existing Routes

| File | Prefix | RBAC |
|---|---|---|
| `routes/quotations.py` | `/api/quotations` | read: all members; write: owner/admin/procurement_manager |
| `routes/purchase_requests.py` | `/api/purchase-requests` | read: all; write: owner/admin/procurement_manager/requester |
| `routes/suppliers.py` | `/api/suppliers` | — |
| `routes/approvals.py` | `/api/approvals` | — |
| `routes/purchase_orders.py` | `/api/purchase-orders` | — |
| `routes/supplier_intelligence.py` | `/api/supplier-intelligence` | — |
| `routes/supplier_verification.py` | `/api/suppliers/{id}/review|approve|reject|…` | — |

### 1.5 Authentication & Multi-Tenancy (Verified)

- Bearer token validated against Supabase Auth in every request
- `get_current_membership(user, X-Organization-ID header, db)` → `OrganizationMember`
- All DB queries filter by `organization_id` from membership
- `require_roles(*roles)` FastAPI dependency enforces RBAC per endpoint

### 1.6 Frontend — CompareQuotationsView (Current State)

**File:** `frontend/src/components/CompareQuotationsView.tsx`

**What it currently does:**
- Accepts `evaluations: QuotationEvaluation[]` as a prop (a static TypeScript type)
- Renders a comparison table: Total Price, Technical Spec Match, Delivery Time, Quality & Compliance, Warranty, Payment Terms
- Shows a recommended vendor card: "Why Competitive", "Remaining Risk", "Action Before Proceeding"
- Has "Continue to Approval", "Export CSV", and "Download Report" actions
- Shows a weights breakdown panel (5 criteria, display-only)

**Critical gap:** The component currently operates entirely on static/mocked data passed from the parent. There is **no connection to the backend evaluation engine**. The `QuotationEvaluation` and `VendorQuoteOption` TypeScript types describe the UI shape, but nothing populates them from real API data.

---

## 2. Reusable Modules

### Fully Reusable Without Changes

| Module | File | Reason |
|---|---|---|
| Quotation text extractor | `services/quotation_extractor.py` | Phase 5 reads already-analyzed quotations from DB |
| Gemini quotation analyzer | `services/quotation_analyzer.py` | Phase 5 builds on `analysis_result` already stored |
| Specification matcher | `services/specification_matcher.py` | Phase 5 scoring engine calls `compare_specifications()` directly |
| Auth middleware | `core/auth.py` | Identical pattern for all new endpoints |
| Gemini client init | `quotation_analyzer.py` lines 3–13 | Phase 5 AI explanation service reuses same `genai.Client` |
| `CompareQuotationsView` UI structure | `components/CompareQuotationsView.tsx` | UI skeleton is excellent; needs real data wiring only |

### Reusable With Adaptation

| Module | Adaptation Needed |
|---|---|
| `QuotationResponse` schema | Add `evaluation_result`, `evaluation_status`, `evaluated_at` fields |
| `QuotationEvaluation` TS type | Replace static mock structure with API-driven shape |
| `VendorQuoteOption` TS type | Add `normalized_price`, `tech_score`, `commercial_score`, `weighted_score`, `rank` |
| `Approval` model | Add `selected_quotation_id` FK (optional — link winning bid to approval) |

---

## 3. Identified Gaps

### 3.1 Backend Gaps

| Gap | Severity | Details |
|---|---|---|
| **Missing evaluation columns on `Quotation` model** | 🔴 Critical | `evaluation_result`, `evaluation_status`, `evaluated_at` referenced in route code but absent from SQLAlchemy model |
| **No evaluation session concept** | 🔴 Critical | No DB table to record a multi-quotation evaluation run per PR |
| **No normalized price storage** | 🟡 High | `total_amount` stored raw; no normalized-to-common-currency or per-unit normalized price |
| **No weighted scoring engine** | 🔴 Critical | Phase 5 core feature — must be built from scratch |
| **No commercial evaluation logic** | 🔴 Critical | Delivery, warranty, payment terms parsed from text but never scored |
| **No AI recommendation endpoint** | 🔴 Critical | Gemini currently only extracts data; no explanation generation |
| **No configurable evaluation criteria** | 🟡 High | Weights only appear in frontend mock data |
| **No evaluation audit log** | 🟡 High | No immutable record of who triggered an evaluation and what it produced |
| **`specification_matcher` returns `match_percentage` but no score** | 🟡 High | Must be translated into a 0–100 weighted subscore |
| **Missing currency normalization** | 🟡 High | Multiple quotations may use different currencies |

### 3.2 Frontend Gaps

| Gap | Severity | Details |
|---|---|---|
| **`CompareQuotationsView` uses static mock data** | 🔴 Critical | No API calls; `evaluations` prop populated from hardcoded data in `App.tsx` |
| **No evaluation trigger UI** | 🔴 Critical | No "Run Evaluation" button to call the backend |
| **No weight configuration UI** | 🟡 High | Weights panel is display-only |
| **No per-specification drill-down** | 🟡 High | Table shows "Spec Match" label only; no expandable detail |
| **No AI recommendation panel wired to backend** | 🔴 Critical | "Why Competitive" / "Remaining Risk" are mock strings |

---

## 4. Proposed Phase 5 Architecture

### 4.1 High-Level Data Flow

```
Purchase Request (with flat specifications dict)
         │
         ▼
 Multiple Quotations (with analysis_result JSONB from Gemini)
         │
         ▼
 ┌────────────────────────────────────────────────────────┐
 │               EVALUATION ENGINE (new)                  │
 │                                                        │
 │  1. Normalization Layer                                │
 │     - Parse total_amount / currency → INR              │
 │     - Calculate per-unit price                         │
 │     - Parse warranty text → integer months             │
 │     - Parse payment terms → integer days               │
 │     - Flag missing mandatory fields                    │
 │                                                        │
 │  2. Technical Compliance Engine                        │
 │     - Reuses specification_matcher.compare_specifications() │
 │     - match_percentage → tech_score 0–100              │
 │     - Mandatory spec mismatch → disqualify             │
 │                                                        │
 │  3. Commercial Evaluation Engine                       │
 │     - Price score (relative: cheapest = 100)           │
 │     - Delivery score (vs required_by date)             │
 │     - Warranty score (relative: highest = 100)         │
 │     - Payment score (relative: longest terms = 100)    │
 │                                                        │
 │  4. Weighted Scoring Engine                            │
 │     - Configurable weights per organization            │
 │     - All arithmetic in Decimal                        │
 │     - composite = Σ(subscore × weight)                 │
 │     - Disqualified → composite forced to 0             │
 │     - Rank: eligible first, disqualified last          │
 │                                                        │
 │  5. AI Explanation Engine (Gemini 2.5 Flash)           │
 │     - Receives deterministic scores as structured JSON  │
 │     - Generates natural-language explanations only     │
 │     - Temperature = 0, strict response schema          │
 │     - Never recalculates or invents scores             │
 └────────────────────────────────────────────────────────┘
         │
         ▼
 EvaluationSession + QuotationEvaluation records saved to DB
         │
         ▼
 Frontend CompareQuotationsView (wired to real API)
```

### 4.2 Engine Component Details

#### A. Quotation Normalization Engine

**Purpose:** Standardize all quotation values into comparable units before scoring.

**Input:** A `Quotation` DB record with its `analysis_result` JSONB.

**Normalization rules:**

| Field | Normalization |
|---|---|
| `total_amount` | Use `Decimal` from DB; never `float` arithmetic |
| `currency` | Accept: INR, USD, EUR, GBP. Convert to INR using stored exchange rate. Flag unknown currencies. |
| `unit_price` | `= total_amount / quantity_ordered` where `quantity_ordered` = PR quantity |
| `delivery_days` | Integer; `None` → flag as missing (never substitute 0) |
| `warranty` | Parse "12 months", "1 year", "24 months" → integer months; `None` → 0 (flag) |
| `payment_terms` | Parse "Net 30", "Net 60", "30 days" → integer days; `None` → 0 (flag) |

**Missing value policy:**
- Never silently substitute a default for a missing value
- Record each missing field in `normalization_warnings: list[str]`
- Missing mandatory fields (price, delivery) → `is_evaluable = False`

#### B. Technical Compliance Engine

**Input:** PR `specifications` dict + quotation `analysis_result.extraction.items[n].specifications[]`

**Reuses:** `compare_specifications()` from `specification_matcher.py` — no rewrite needed.

**Output translation for scoring:**
```
match_percentage  → technical_score (0–100, Decimal)
mismatched list   → shown in UI as evidence
missing list      → shown in UI as evidence
```

**Mandatory specification constraint:**

For Phase 5 MVP: treat all PR specs as mandatory. If any spec is `mismatched` or `missing`, the quotation is **disqualified**: `is_disqualified = True`, `disqualification_reason = "Mandatory specification mismatch: [list]"`.

Future: specs prefixed `~` (e.g., `~Color`) treated as optional.

#### C. Commercial Evaluation Engine

Scores each commercial dimension independently on 0–100 scale.

**Price score:** Cheapest normalized unit price = 100; others proportionally lower.

**Delivery score:** Faster than required date = 100; late bids penalized but not auto-disqualified.

**Warranty score:** Highest warranty months = 100; others proportional.

**Payment score:** Longest payment terms (most days) = 100; others proportional. (Longer = better for buyer.)

**Missing values always score 0** and are flagged in `normalization_warnings`.

#### D. Weighted Scoring Engine

**Default weights (org-configurable per `evaluation_criteria` table):**

| Criterion | Default Weight |
|---|---|
| Technical Compliance | 40% |
| Price Competitiveness | 30% |
| Delivery Performance | 15% |
| Warranty | 10% |
| Payment Terms | 5% |

**Rules:**
- All weights ≥ 0
- Weights must sum to exactly 1.000 (enforced via DB CHECK constraint + Python validation)
- All arithmetic uses `Decimal`
- Disqualified quotations: `composite_score = Decimal('0')`
- Disqualified quotations are still displayed in comparison table

**Ranking:** Eligible quotations sorted by composite score descending; ties broken by unit price ascending. Disqualified quotations ranked below all eligible ones.

#### E. AI Explanation Engine

**Principle: Gemini explains results; it does not calculate them.**

**Input to Gemini:** Fully structured JSON of deterministic evaluation results:
```json
{
  "purchase_request": { "title": "...", "quantity": 100, "budget": 500000, "specs": {...} },
  "evaluation_weights": { "technical": 0.40, "price": 0.30, ... },
  "quotation_results": [
    {
      "supplier_name": "...", "rank": 1, "composite_score": 87.4,
      "technical_score": 92.0, "price_score": 85.0,
      "delivery_score": 90.0, "warranty_score": 80.0, "payment_score": 75.0,
      "is_disqualified": false, "spec_mismatches": [], "normalization_warnings": []
    }
  ]
}
```

**Output schema (strict JSON via `response_schema`):**
```json
{
  "recommendation": {
    "recommended_supplier": "string",
    "summary": "string",
    "why_competitive": "string",
    "remaining_risks": "string",
    "action_before_proceeding": "string"
  },
  "supplier_analyses": [
    {
      "supplier_name": "string",
      "strengths": ["string"],
      "weaknesses": ["string"],
      "technical_risks": ["string"],
      "commercial_risks": ["string"]
    }
  ],
  "trade_off_explanation": "string",
  "confidence": "high|medium|low",
  "confidence_reason": "string"
}
```

---

## 5. Database Schema Changes

### 5.1 Fix Existing Column Bug (ALTER TABLE)

Add the three columns referenced in route code but missing from the model:

```sql
ALTER TABLE quotations
  ADD COLUMN IF NOT EXISTS evaluation_result     JSONB,
  ADD COLUMN IF NOT EXISTS evaluation_status     VARCHAR(30) DEFAULT 'not_evaluated',
  ADD COLUMN IF NOT EXISTS evaluated_at          TIMESTAMPTZ;
```

### 5.2 New Table: `evaluation_sessions`

Represents one complete multi-quotation evaluation run for a Purchase Request.

```sql
CREATE TABLE evaluation_sessions (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id       UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    purchase_request_id   UUID NOT NULL REFERENCES purchase_requests(id) ON DELETE CASCADE,

    initiated_by          UUID,
    initiated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at          TIMESTAMPTZ,

    status                VARCHAR(30) NOT NULL DEFAULT 'pending',
    -- pending | running | completed | failed
    error_message         TEXT,

    weights               JSONB NOT NULL DEFAULT '{
        "technical": 0.40, "price": 0.30,
        "delivery": 0.15, "warranty": 0.10, "payment": 0.05
    }'::jsonb,

    exchange_rates        JSONB,         -- snapshot for reproducibility
    quotation_ids         UUID[] NOT NULL DEFAULT '{}',

    ai_recommendation     JSONB,
    ai_generated_at       TIMESTAMPTZ,

    selected_quotation_id UUID REFERENCES quotations(id) ON DELETE SET NULL,
    decision_by           UUID,
    decision_at           TIMESTAMPTZ,
    decision_notes        TEXT,

    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_eval_sessions_org ON evaluation_sessions(organization_id);
CREATE INDEX idx_eval_sessions_pr  ON evaluation_sessions(purchase_request_id);

-- Prevents duplicate active evaluations for the same PR
CREATE UNIQUE INDEX idx_eval_sessions_active
    ON evaluation_sessions(purchase_request_id)
    WHERE status IN ('pending', 'running');
```

### 5.3 New Table: `quotation_evaluations`

One row per quotation per evaluation session. Stores individual scores and normalization data.

```sql
CREATE TABLE quotation_evaluations (
    id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id           UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    session_id                UUID NOT NULL REFERENCES evaluation_sessions(id) ON DELETE CASCADE,
    quotation_id              UUID NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
    supplier_id               UUID REFERENCES suppliers(id) ON DELETE SET NULL,

    -- Normalization outputs
    normalized_total_inr      NUMERIC(14, 4),
    normalized_unit_price_inr NUMERIC(14, 4),
    currency_used             VARCHAR(10),
    exchange_rate_applied     NUMERIC(10, 6),
    delivery_days_normalized  INTEGER,
    warranty_months           INTEGER,
    payment_days              INTEGER,
    normalization_warnings    JSONB DEFAULT '[]'::jsonb,
    is_evaluable              BOOLEAN NOT NULL DEFAULT TRUE,

    -- Technical compliance
    technical_score           NUMERIC(5, 2),     -- 0.00–100.00
    spec_total                INTEGER,
    spec_matched              INTEGER,
    spec_mismatched           INTEGER,
    spec_missing              INTEGER,
    spec_details              JSONB,

    -- Commercial scores
    price_score               NUMERIC(5, 2),
    delivery_score            NUMERIC(5, 2),
    warranty_score            NUMERIC(5, 2),
    payment_score             NUMERIC(5, 2),
    commercial_details        JSONB,

    -- Composite result
    composite_score           NUMERIC(5, 2),
    rank                      INTEGER,
    is_disqualified           BOOLEAN NOT NULL DEFAULT FALSE,
    disqualification_reason   TEXT,

    ai_supplier_analysis      JSONB,

    created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_quot_eval UNIQUE (session_id, quotation_id)
);

CREATE INDEX idx_quot_evals_session   ON quotation_evaluations(session_id);
CREATE INDEX idx_quot_evals_quotation ON quotation_evaluations(quotation_id);
```

### 5.4 New Table: `evaluation_criteria`

Org-level weight configuration. Defaults applied if no row exists.

```sql
CREATE TABLE evaluation_criteria (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id     UUID NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,

    weight_technical    NUMERIC(4, 3) NOT NULL DEFAULT 0.400,
    weight_price        NUMERIC(4, 3) NOT NULL DEFAULT 0.300,
    weight_delivery     NUMERIC(4, 3) NOT NULL DEFAULT 0.150,
    weight_warranty     NUMERIC(4, 3) NOT NULL DEFAULT 0.100,
    weight_payment      NUMERIC(4, 3) NOT NULL DEFAULT 0.050,

    all_specs_mandatory BOOLEAN NOT NULL DEFAULT TRUE,

    updated_by          UUID,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT weights_sum_to_one CHECK (
        ABS(weight_technical + weight_price + weight_delivery
            + weight_warranty + weight_payment - 1.000) < 0.001
    )
);
```

### 5.5 New Table: `evaluation_audit_logs`

Immutable log of all evaluation events.

```sql
CREATE TABLE evaluation_audit_logs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    session_id      UUID REFERENCES evaluation_sessions(id) ON DELETE SET NULL,
    actor_id        UUID,
    action          VARCHAR(50) NOT NULL,
    -- evaluation_started | scoring_completed | ai_generated
    -- decision_recorded | weights_changed
    details         JSONB,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_eval_audit_session ON evaluation_audit_logs(session_id);
CREATE INDEX idx_eval_audit_org     ON evaluation_audit_logs(organization_id);
```

### 5.6 Summary of All Schema Changes

| Change | Type | Rationale |
|---|---|---|
| Add `evaluation_result`, `evaluation_status`, `evaluated_at` to `quotations` | ALTER TABLE | Fix existing silent bug in routes |
| Create `evaluation_sessions` | NEW TABLE | Track multi-quotation evaluation runs per PR |
| Create `quotation_evaluations` | NEW TABLE | Store per-quotation scores and normalization |
| Create `evaluation_criteria` | NEW TABLE | Org-configurable evaluation weights |
| Create `evaluation_audit_logs` | NEW TABLE | Immutable evaluation history |

---

## 6. Backend API Design

### 6.1 New Router

**File:** `backend/app/routes/evaluation.py`  
**Prefix:** `/api/evaluations`  
**Tag:** `Quotation Evaluation`  
**Registration:** `app.include_router(evaluation_router)` in `main.py`

### 6.2 Endpoints

#### `POST /api/evaluations/`
**Start and run a full evaluation session.**

- Validates all quotation IDs belong to the same PR and org
- Validates all quotations have `analysis_status = completed`
- Loads or creates org `evaluation_criteria` for weights
- Applies `weights_override` if provided (after validation)
- Creates `EvaluationSession` (status: `running`)
- Runs normalization → technical → commercial → scoring → ranking pipeline synchronously
- Saves `QuotationEvaluation` rows
- Updates session status to `completed`
- Returns full `EvaluationSessionDetailResponse`

**Request body:**
```json
{
  "purchase_request_id": "uuid",
  "quotation_ids": ["uuid1", "uuid2"],
  "weights_override": {
    "technical": 0.45, "price": 0.30,
    "delivery": 0.10, "warranty": 0.10, "payment": 0.05
  }
}
```

**RBAC:** `owner`, `admin`, `procurement_manager`

---

#### `GET /api/evaluations/{session_id}`
**Retrieve a complete evaluation with all quotation scores.**

Returns `EvaluationSessionDetailResponse` including all `quotation_evaluations`.

**RBAC:** All members

---

#### `GET /api/evaluations/?purchase_request_id=uuid`
**List evaluation sessions for a PR.**

**RBAC:** All members

---

#### `POST /api/evaluations/{session_id}/generate-recommendation`
**Trigger Gemini AI recommendation generation.**

- Requires `session.status = completed`
- Builds grounded prompt from deterministic scores
- Calls Gemini 2.5 Flash with strict JSON schema
- Stores result in `evaluation_sessions.ai_recommendation`
- Returns updated session

**RBAC:** `owner`, `admin`, `procurement_manager`

---

#### `POST /api/evaluations/{session_id}/decision`
**Record the procurement decision (selected supplier/quotation).**

```json
{ "selected_quotation_id": "uuid", "notes": "string" }
```

**RBAC:** `owner`, `admin`

---

#### `GET /api/evaluation-criteria`
**Get this org's evaluation weight configuration.**

**RBAC:** All members

---

#### `PUT /api/evaluation-criteria`
**Update this org's weight configuration.**

Validates weights sum to 1.000. Records audit log entry.

**RBAC:** `owner`, `admin`

### 6.3 Pydantic Schemas — `backend/app/schemas/evaluation.py`

```python
from decimal import Decimal
from uuid import UUID
from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field


# ── Request Schemas ────────────────────────────────────────────────────────

class EvaluationSessionCreate(BaseModel):
    purchase_request_id: UUID
    quotation_ids: list[UUID] = Field(min_length=2)
    weights_override: dict[str, float] | None = None


class EvaluationDecisionCreate(BaseModel):
    selected_quotation_id: UUID
    notes: str | None = None


class EvaluationCriteriaUpdate(BaseModel):
    weight_technical: Decimal = Field(ge=0, le=1)
    weight_price:     Decimal = Field(ge=0, le=1)
    weight_delivery:  Decimal = Field(ge=0, le=1)
    weight_warranty:  Decimal = Field(ge=0, le=1)
    weight_payment:   Decimal = Field(ge=0, le=1)


# ── Response Schemas ───────────────────────────────────────────────────────

class QuotationEvaluationResponse(BaseModel):
    id: UUID
    quotation_id: UUID
    supplier_id: UUID | None = None
    supplier_name: str | None = None
    normalized_total_inr: Decimal | None = None
    normalized_unit_price_inr: Decimal | None = None
    currency_used: str | None = None
    delivery_days_normalized: int | None = None
    warranty_months: int | None = None
    payment_days: int | None = None
    normalization_warnings: list[str] = []
    is_evaluable: bool
    technical_score: Decimal | None = None
    spec_matched: int | None = None
    spec_mismatched: int | None = None
    spec_missing: int | None = None
    spec_details: dict | None = None
    price_score: Decimal | None = None
    delivery_score: Decimal | None = None
    warranty_score: Decimal | None = None
    payment_score: Decimal | None = None
    composite_score: Decimal | None = None
    rank: int | None = None
    is_disqualified: bool = False
    disqualification_reason: str | None = None
    ai_supplier_analysis: dict | None = None
    model_config = ConfigDict(from_attributes=True)


class EvaluationSessionDetailResponse(BaseModel):
    id: UUID
    purchase_request_id: UUID
    status: str
    initiated_at: datetime
    completed_at: datetime | None = None
    weights: dict
    quotation_evaluations: list[QuotationEvaluationResponse] = []
    ai_recommendation: dict | None = None
    selected_quotation_id: UUID | None = None
    decision_at: datetime | None = None
    decision_notes: str | None = None
    model_config = ConfigDict(from_attributes=True)


class EvaluationCriteriaResponse(BaseModel):
    organization_id: UUID
    weight_technical: Decimal
    weight_price: Decimal
    weight_delivery: Decimal
    weight_warranty: Decimal
    weight_payment: Decimal
    all_specs_mandatory: bool
    model_config = ConfigDict(from_attributes=True)
```

---

## 7. Frontend Component Structure

### 7.1 New TypeScript Types (`types/procurement.ts` additions)

```typescript
export interface EvaluationWeights {
  technical: number;  // 0–1
  price: number;
  delivery: number;
  warranty: number;
  payment: number;
}

export interface QuotationEvaluationResult {
  id: string;
  quotation_id: string;
  supplier_id: string | null;
  supplier_name: string | null;
  normalized_total_inr: number | null;
  normalized_unit_price_inr: number | null;
  currency_used: string | null;
  delivery_days_normalized: number | null;
  warranty_months: number | null;
  payment_days: number | null;
  normalization_warnings: string[];
  is_evaluable: boolean;
  technical_score: number | null;
  spec_matched: number | null;
  spec_mismatched: number | null;
  spec_missing: number | null;
  spec_details: Record<string, unknown> | null;
  price_score: number | null;
  delivery_score: number | null;
  warranty_score: number | null;
  payment_score: number | null;
  composite_score: number | null;
  rank: number | null;
  is_disqualified: boolean;
  disqualification_reason: string | null;
}

export interface AIRecommendation {
  recommendation: {
    recommended_supplier: string;
    summary: string;
    why_competitive: string;
    remaining_risks: string;
    action_before_proceeding: string;
  };
  supplier_analyses: Array<{
    supplier_name: string;
    strengths: string[];
    weaknesses: string[];
    technical_risks: string[];
    commercial_risks: string[];
  }>;
  trade_off_explanation: string;
  confidence: 'high' | 'medium' | 'low';
  confidence_reason: string;
}

export interface EvaluationSession {
  id: string;
  purchase_request_id: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  initiated_at: string;
  completed_at: string | null;
  weights: EvaluationWeights;
  quotation_evaluations: QuotationEvaluationResult[];
  ai_recommendation: AIRecommendation | null;
  selected_quotation_id: string | null;
  decision_at: string | null;
  decision_notes: string | null;
}
```

### 7.2 Updated `CompareQuotationsView` Integration

**Current props:** `evaluations: QuotationEvaluation[]` (mocked)

**Target props:**
```typescript
interface CompareQuotationsViewProps {
  purchaseRequestId: string | null;
  evaluationSession: EvaluationSession | null;
  onStartEvaluation: (prId: string, quotationIds: string[]) => Promise<void>;
  onGenerateRecommendation: (sessionId: string) => Promise<void>;
  onRecordDecision: (sessionId: string, quotationId: string, notes?: string) => Promise<void>;
  loading?: boolean;
  error?: string | null;
  onRefresh?: () => void;
  onNavigate: (view: AppView, targetId?: string) => void;
  onRouteToApproval: (prId: string, vendorId: string) => void;
  onOpenUploadModal?: () => void;
}
```

**Adapter function** (maps `EvaluationSession` → existing `VendorQuoteOption` UI shape):

```typescript
function adaptEvalToVendorOption(
  qe: QuotationEvaluationResult,
  session: EvaluationSession,
  pr: PurchaseRequest
): VendorQuoteOption {
  const isRecommended = qe.rank === 1 && !qe.is_disqualified;
  const specMet = (qe.spec_mismatched ?? 0) === 0 && (qe.spec_missing ?? 0) === 0;
  const totalSpecs = (qe.spec_matched ?? 0) + (qe.spec_mismatched ?? 0) + (qe.spec_missing ?? 0);

  return {
    id: qe.quotation_id,
    supplierName: qe.supplier_name ?? 'Unknown Supplier',
    subtitle: qe.is_disqualified
      ? `Disqualified: ${qe.disqualification_reason}`
      : `Rank #${qe.rank ?? '—'} · Score ${Math.round(qe.composite_score ?? 0)}/100`,
    score: Math.round(qe.composite_score ?? 0),
    isRecommended,
    isDisqualified: qe.is_disqualified,
    totalPrice: Number(qe.normalized_total_inr ?? 0),
    unitPrice: Number(qe.normalized_unit_price_inr ?? 0),
    budgetDeltaText: computeBudgetDeltaText(qe, pr),
    specMatchTitle: specMet
      ? `${qe.spec_matched ?? 0}/${totalSpecs} Specs Met`
      : `${qe.spec_mismatched ?? 0} Mismatch(es)`,
    specMatchDetail: qe.is_disqualified ? qe.disqualification_reason ?? '' : '',
    specMet,
    deliveryDays: qe.delivery_days_normalized ?? 0,
    deliveryDate: computeDeliveryDate(qe.delivery_days_normalized),
    deliveryTag: computeDeliveryTag(qe, pr),
    complianceStatus: specMet ? 'Compliant' : 'Non-Compliant',
    complianceDetail: `Tech score: ${qe.technical_score?.toFixed(1) ?? '—'}/100`,
    complianceValid: specMet,
    warranty: qe.warranty_months ? `${qe.warranty_months} months` : 'Not stated',
    paymentTerms: qe.payment_days ? `Net ${qe.payment_days}` : 'Not stated',
    overallStatus: qe.is_disqualified
      ? 'Ineligible (Mandatory Mismatch)'
      : isRecommended
      ? 'Recommended for Award'
      : 'Eligible Alternative',
    overallCaption: qe.is_disqualified
      ? qe.disqualification_reason ?? 'Disqualified'
      : `Composite score: ${(qe.composite_score ?? 0).toFixed(2)}/100`,
  };
}
```

### 7.3 New Components

#### `EvaluationTriggerPanel.tsx`
- Shows on the PR detail / quotations page when ≥2 analyzed quotations exist
- Lists quotations available for evaluation (checkboxes with supplier name + status)
- Weight preview (read from org criteria, editable inline before running)
- Real-time sum validation: "Weights must total 100%"
- "Run Evaluation" button → calls `POST /api/evaluations/`
- Shows evaluation history (previous sessions for this PR)

#### `SpecComplianceDetailDrawer.tsx`
- Slide-over drawer triggered by clicking "Spec Match" cell in comparison table
- Shows full per-specification breakdown from `spec_details`
- Color-coded rows: matched (green) / mismatched (red) / missing (amber) / not_comparable (grey)
- Shows `requested` vs `quoted` values side by side
- Shows `explanation` text from `compare_single_value()`

#### `WeightConfigPanel.tsx`
- Reusable weight editor with 5 percentage inputs
- Real-time validation: sum must equal exactly 100
- Prevents saving invalid weights
- Save button → `PUT /api/evaluation-criteria`
- Shown in both Organization Settings and inline in `EvaluationTriggerPanel`

#### `AIRecommendationCard.tsx`
- Renders `AIRecommendation` from the evaluation session
- Shows confidence level badge (high/medium/low)
- Expandable per-supplier strengths/weaknesses accordion
- "Generate Recommendation" button (shown when session complete but no AI rec yet)
- Clear disclosure: "AI-generated explanation based on backend-calculated scores"

### 7.4 API Client Updates

```typescript
// In frontend/src/services/api-client.ts or equivalent module

export async function startEvaluation(
  prId: string, quotationIds: string[], weightsOverride?: EvaluationWeights
): Promise<EvaluationSession>

export async function getEvaluation(sessionId: string): Promise<EvaluationSession>

export async function listEvaluationsForPR(prId: string): Promise<EvaluationSession[]>

export async function generateAIRecommendation(sessionId: string): Promise<EvaluationSession>

export async function recordEvaluationDecision(
  sessionId: string, quotationId: string, notes?: string
): Promise<EvaluationSession>

export async function getEvaluationCriteria(): Promise<EvaluationCriteriaResponse>

export async function updateEvaluationCriteria(
  weights: EvaluationWeights
): Promise<EvaluationCriteriaResponse>
```

---

## 8. Evaluation & Scoring Formulas

All intermediate and final scores use Python `Decimal` arithmetic. All results rounded to 2 decimal places before storage.

### 8.1 Price Competitiveness Score

```
Let P_i  = normalized_unit_price_inr for quotation i
Let P_min = min(P_1, …, P_n)  [excluding disqualified and non-evaluable]

If P_i is None or P_i == 0:
    price_score_i = Decimal('0')
    is_evaluable_i = False
Else:
    price_score_i = (P_min / P_i) × 100  [Decimal arithmetic]
    clamped to [0, 100]
```

### 8.2 Technical Compliance Score

```
tech_score_i = match_percentage from compare_specifications()
             = (matched / (total - not_comparable)) × 100

If total == 0 (no specs defined on PR):
    tech_score_i = Decimal('50')   ← neutral, not 0 or 100
    warning = "No technical specifications defined for this PR"

If spec_mismatched > 0 AND all_specs_mandatory == True:
    is_disqualified_i = True
    disqualification_reason = "Mandatory specification mismatch: [mismatched spec names]"
```

### 8.3 Delivery Score

```
Let D_i        = delivery_days_normalized
Let D_max      = max(D_1, …, D_n)   [among evaluable, excluding None]
Let D_required = (purchase_request.required_by - date.today()).days

If D_i is None:
    delivery_score_i = Decimal('0')
    warning += "Delivery days not stated in quotation"

Elif D_i <= D_required:
    # On-time or early: best bid (fastest) scores 100, slowest on-time scores proportionally lower
    delivery_score_i = 100 × (1 - (D_i - 1) / max(D_max, 1))

Else:
    # Late bids penalized but not auto-disqualified
    days_late = D_i - D_required
    delivery_score_i = max(0, 60 - (days_late / max(D_required, 1)) × 60)
```

### 8.4 Warranty Score

```
Let W_i   = warranty_months
Let W_max = max(W_1, …, W_n)

If W_max == 0:
    All warranty_score_i = Decimal('50')   ← no differentiation
Else:
    warranty_score_i = (W_i / W_max) × 100
```

### 8.5 Payment Terms Score

```
Let T_i   = payment_days (Net N)
Let T_max = max(T_1, …, T_n)

If T_max == 0:
    All payment_score_i = Decimal('50')
Else:
    payment_score_i = (T_i / T_max) × 100
    # Net 60 / Net 60 = 100%;  Net 30 / Net 60 = 50%
```

### 8.6 Composite Score

```python
from decimal import Decimal

def composite_score(
    tech: Decimal, price: Decimal, delivery: Decimal,
    warranty: Decimal, payment: Decimal,
    weights: dict  # keys: technical, price, delivery, warranty, payment
) -> Decimal:
    return (
        tech      * Decimal(str(weights['technical'])) +
        price     * Decimal(str(weights['price']))     +
        delivery  * Decimal(str(weights['delivery']))  +
        warranty  * Decimal(str(weights['warranty']))  +
        payment   * Decimal(str(weights['payment']))
    )

# Disqualified quotations:
if is_disqualified:
    composite = Decimal('0')
```

### 8.7 Ranking Algorithm

```python
def rank_quotations(evaluations: list) -> list:
    eligible     = [q for q in evaluations if not q.is_disqualified and q.is_evaluable]
    disqualified = [q for q in evaluations if q.is_disqualified]
    non_evaluable = [q for q in evaluations if not q.is_evaluable and not q.is_disqualified]

    eligible.sort(key=lambda q: (
        -(q.composite_score or Decimal('0')),
        q.normalized_unit_price_inr or Decimal('Inf')
    ))

    for i, q in enumerate(eligible, start=1):
        q.rank = i
    for i, q in enumerate(non_evaluable + disqualified, start=len(eligible) + 1):
        q.rank = i

    return eligible + non_evaluable + disqualified
```

---

## 9. AI Integration Design

### 9.1 New Service: `services/evaluation_recommender.py`

```
Input:  EvaluationSession (fully scored), PurchaseRequest
Output: AIRecommendation dict (validated against strict JSON schema)
```

**Hallucination prevention strategy:**

| Guard | Implementation |
|---|---|
| Scores are pre-calculated | Gemini receives final numbers, not raw quotation text |
| Temperature = 0 | Deterministic output |
| System instruction | "Do not invent or recalculate scores. Do not contradict the provided values." |
| Strict `response_schema` | JSON schema via `response_mime_type: "application/json"` |
| AI output stored separately | Never overwrites `composite_score` or spec comparison data |
| Confidence field | Low confidence triggers warning badge in UI |
| Disclosed to users | "AI-generated explanation based on backend-calculated scores" |

**Prompt budget:** Limit prompt to ~6,000 tokens. Truncate `spec_details` to mismatch/missing items only if necessary.

### 9.2 Gemini Client Reuse

```python
# evaluation_recommender.py
from google import genai
from google.genai import types
from app.core.config import GEMINI_API_KEY, GEMINI_MODEL

client = genai.Client(api_key=GEMINI_API_KEY)

SYSTEM_INSTRUCTION = """
You are a procurement evaluation analyst.
All numerical scores and specification comparison results in the provided JSON 
have been calculated by a deterministic backend engine.
Your role is to explain these results in natural language only.
Rules you must follow:
1. Do not invent, recalculate or contradict any numerical score.
2. Do not fabricate specification values.
3. Do not make up supplier information not present in the provided data.
4. If the data is insufficient to give a confident recommendation, say so explicitly.
"""
```

---

## 10. Testing Strategy

### 10.1 Unit Tests — `backend/tests/test_evaluation_engine.py`

| Test | What it validates |
|---|---|
| `test_normalize_price_inr` | INR quotation → `normalized_total_inr` unchanged |
| `test_normalize_price_usd` | USD quotation + exchange rate → INR conversion correct |
| `test_normalize_missing_price` | `total_amount=None` → `is_evaluable=False` |
| `test_normalize_unknown_currency` | `currency=BRL` → warning in `normalization_warnings` |
| `test_price_score_cheapest_wins` | Lowest price among 3 bids → score = 100.0 |
| `test_price_score_proportional` | 2× cheapest price → score ≈ 50.0 |
| `test_tech_score_full_match` | All specs matched → `technical_score = 100.0` |
| `test_tech_score_no_specs` | Empty PR specs → `technical_score = 50.0`, warning present |
| `test_tech_score_mandatory_mismatch` | Mismatched spec → `is_disqualified = True` |
| `test_delivery_score_on_time` | `delivery_days ≤ days_available` → `delivery_score > 50` |
| `test_delivery_score_late` | `delivery_days > days_available` → `delivery_score < 60` |
| `test_delivery_score_missing` | `delivery_days = None` → `delivery_score = 0`, warning |
| `test_warranty_normalization_months` | "12 months" → `warranty_months = 12` |
| `test_warranty_normalization_years` | "2 years" → `warranty_months = 24` |
| `test_payment_parsing_net30` | "Net 30" → `payment_days = 30` |
| `test_payment_parsing_various` | "30/60 days", "30 days" → `payment_days = 30` |
| `test_composite_weights_sum` | Weights ≠ 1.0 → `ValueError` raised |
| `test_composite_weights_negative` | Negative weight → `ValueError` raised |
| `test_composite_score_correctness` | Manual calculation matches engine output |
| `test_disqualified_never_ranks_first` | Disqualified bid with lowest price ranked below all eligible |
| `test_ranking_tiebreak_by_price` | Equal composite score → lower price wins |
| `test_org_isolation_evaluation` | Quotation from different org → HTTP 404 |
| `test_ai_prompt_contains_precomputed_scores` | Prompt text includes final scores, not raw text |

### 10.2 Integration Tests

| Test | What it validates |
|---|---|
| `test_full_evaluation_pipeline` | `POST /api/evaluations/` → session with scored `quotation_evaluations` |
| `test_duplicate_active_evaluation_blocked` | Second POST for same PR while first is active → HTTP 409 |
| `test_generate_recommendation_requires_completed_session` | Pending session → HTTP 400 |
| `test_decision_records_in_audit_log` | `POST /decision` → audit log entry created |
| `test_weights_put_validates_sum` | `PUT /api/evaluation-criteria` with weights ≠ 1.0 → HTTP 422 |

### 10.3 Existing Test Suite — No Regressions

After Phase 5 implementation, run:

```bash
python -m pytest backend/tests/test_supplier_verification.py \
                 backend/tests/test_supplier_intelligence.py -v
# Expected: 20 passed, 0 failed
```

---

## 11. Ordered Implementation Plan

### Sprint 1 — Foundation & Bug Fixes (Days 1–2)

**Task 1.1 — Fix quotation model bug** *(~30 min)*
- Add `evaluation_result`, `evaluation_status`, `evaluated_at` to `Quotation` SQLAlchemy model
- Run SQL migration via Supabase SQL editor

**Task 1.2 — New DB tables** *(~2h)*
- Run SQL DDL for `evaluation_sessions`, `quotation_evaluations`, `evaluation_criteria`, `evaluation_audit_logs`

**Task 1.3 — SQLAlchemy models** *(~2h)*
- Create `backend/app/models/evaluation.py` with 4 new models
- Update `backend/app/models/__init__.py`

---

### Sprint 2 — Scoring Engine (Days 3–4)

**Task 2.1 — Normalization layer** *(~2h)*
- `backend/app/services/evaluation_normalizer.py`
- `normalize_price()`, `parse_warranty_months()`, `parse_payment_days()`
- All arithmetic in `Decimal`

**Task 2.2 — Technical compliance scorer** *(~1h)*
- Thin wrapper over `specification_matcher.compare_specifications()`
- Applies disqualification logic

**Task 2.3 — Commercial evaluation engine** *(~2h)*
- `backend/app/services/evaluation_commercial.py`
- `score_price()`, `score_delivery()`, `score_warranty()`, `score_payment()`

**Task 2.4 — Weighted scoring + ranking** *(~1h)*
- `backend/app/services/evaluation_scorer.py`
- `compute_composite_score()`, `rank_evaluations()`, `validate_weights()`

**Task 2.5 — Unit tests** *(~3h)*
- `backend/tests/test_evaluation_engine.py` — all 23 unit tests

---

### Sprint 3 — Backend API (Days 5–6)

**Task 3.1 — Pydantic schemas** *(~2h)*
- `backend/app/schemas/evaluation.py`

**Task 3.2 — Pipeline orchestrator** *(~2h)*
- `backend/app/services/evaluation_pipeline.py`
- Orchestrates: validate → normalize → technical → commercial → score → rank → save

**Task 3.3 — Route implementation** *(~3h)*
- `backend/app/routes/evaluation.py` — all 7 endpoints
- Register in `main.py`

**Task 3.4 — Integration tests** *(~2h)*

---

### Sprint 4 — AI Recommendation Engine (Day 7)

**Task 4.1 — Recommendation service** *(~3h)*
- `backend/app/services/evaluation_recommender.py`
- Builds grounded prompt, calls Gemini 2.5 Flash, validates JSON response

**Task 4.2 — `POST /api/evaluations/{session_id}/generate-recommendation`** *(~1h)*

**Task 4.3 — AI grounding tests** *(~1h)*

---

### Sprint 5 — Frontend Integration (Days 8–10)

**Task 5.1 — TypeScript types** *(~1h)*
- Add `EvaluationSession`, `QuotationEvaluationResult`, `AIRecommendation` to `procurement.ts`

**Task 5.2 — API client** *(~1h)*
- Add 7 evaluation API calls to `api-client.ts`

**Task 5.3 — `EvaluationTriggerPanel.tsx`** *(~3h)*
- Quotation selector + weight sliders + Run Evaluation button

**Task 5.4 — Wire `CompareQuotationsView` to real API** *(~4h)*
- Replace mock data with `EvaluationSession` prop
- Implement adapter function `adaptEvalToVendorOption()`
- Weight breakdown panel shows real weights
- "Continue to Approval" records decision via API

**Task 5.5 — `SpecComplianceDetailDrawer.tsx`** *(~2h)*
- Drawer showing full spec comparison details per supplier

**Task 5.6 — `AIRecommendationCard.tsx`** *(~2h)*
- Renders AI recommendation from session

**Task 5.7 — `WeightConfigPanel.tsx`** *(~1h)*
- Weight editor in Organization Settings

**Task 5.8 — Frontend production build** *(~15 min)*
- `npm --prefix frontend run build` → 0 errors required

---

### Sprint 6 — QA & Hardening (Day 11)

- End-to-end test: upload 2+ quotations → analyze both → start evaluation → generate recommendation → record decision → route to approval
- Verify org isolation (cross-org quotation blocked at API)
- Verify disqualification with a spec-mismatching quotation
- Verify weight sum validation in both backend and frontend
- Final `npm run build` and `pytest` run — 0 regressions

---

## Appendix A — Key Architecture Decisions

| Decision | Rationale |
|---|---|
| Synchronous evaluation pipeline (MVP) | Keeps implementation simple; async background task can be added in Phase 5.2 if evaluation becomes slow with many quotations |
| `Decimal` for all financial arithmetic | Avoids floating-point rounding errors in price comparison and score computation |
| Scores stored in DB, not recomputed on every request | Reproducibility — same inputs produce the same record every time |
| Gemini receives final scores, not raw text | Prevents AI from fabricating or recalculating authoritative values |
| Disqualified bids displayed but ranked last | Transparency — procurement users must see why a supplier was disqualified, not just that they were |
| Relative scoring (best-in-set = 100) | Scores are always meaningful with ≥2 suppliers; absolute thresholds would require external calibration |
| `evaluation_criteria` table (org-level) | Different orgs may weight criteria differently (e.g., delivery-critical vs cost-critical categories) |
| Unique partial index on active evaluation per PR | Prevents duplicate evaluation runs before the first completes |
| `evaluation_audit_logs` immutable | Enables retrospective audit of who triggered an evaluation and what it decided |
| Technical non-compliance forces disqualification | A technically non-compliant quotation must never win because of its low price |

---

## Appendix B — Files to Create / Modify

### Backend — New Files

| File | Purpose |
|---|---|
| `backend/app/models/evaluation.py` | SQLAlchemy models for 4 new tables |
| `backend/app/schemas/evaluation.py` | Pydantic request/response schemas |
| `backend/app/services/evaluation_normalizer.py` | Price, warranty, payment normalization |
| `backend/app/services/evaluation_commercial.py` | Commercial scoring functions |
| `backend/app/services/evaluation_scorer.py` | Composite scoring + ranking |
| `backend/app/services/evaluation_pipeline.py` | Orchestrator |
| `backend/app/services/evaluation_recommender.py` | Gemini AI explanation |
| `backend/app/routes/evaluation.py` | 7 REST endpoints |
| `backend/tests/test_evaluation_engine.py` | 23+ unit + integration tests |

### Backend — Modified Files

| File | Change |
|---|---|
| `backend/app/models/quotation.py` | Add `evaluation_result`, `evaluation_status`, `evaluated_at` columns |
| `backend/app/models/__init__.py` | Import new evaluation models |
| `backend/app/main.py` | Register `evaluation_router` |

### Frontend — New Files

| File | Purpose |
|---|---|
| `frontend/src/components/EvaluationTriggerPanel.tsx` | Start evaluation UI |
| `frontend/src/components/SpecComplianceDetailDrawer.tsx` | Spec drill-down drawer |
| `frontend/src/components/WeightConfigPanel.tsx` | Weight editor |
| `frontend/src/components/AIRecommendationCard.tsx` | AI explanation panel |

### Frontend — Modified Files

| File | Change |
|---|---|
| `frontend/src/types/procurement.ts` | Add evaluation types |
| `frontend/src/services/api-client.ts` | Add evaluation API calls |
| `frontend/src/components/CompareQuotationsView.tsx` | Wire to real API, add adapter |
| `frontend/src/App.tsx` | Pass evaluation session props, handle API state |

### Documentation

| File | Status |
|---|---|
| `docs/PHASE_5_ARCHITECTURE.md` | ✅ This document |
