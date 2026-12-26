
import os
from dotenv import load_dotenv

# Load environment variables from backend/.env
BASE_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ENV_PATH = os.path.join(BASE_DIR, ".env")

load_dotenv(ENV_PATH)

DATABASE_URL = os.getenv("DATABASE_URL")
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_ANON_KEY = os.getenv("SUPABASE_ANON_KEY")

# Supplier Intelligence (Phase 4)
OLOSTEP_API_KEY = os.getenv("OLOSTEP_API_KEY", "")
DISCOVERY_MAX_SESSIONS_PER_ORG_PER_MONTH = int(
    os.getenv("DISCOVERY_MAX_SESSIONS_PER_ORG_PER_MONTH", "20")
)
DISCOVERY_MAX_CREDITS_PER_ORG_PER_MONTH = int(
    os.getenv("DISCOVERY_MAX_CREDITS_PER_ORG_PER_MONTH", "400")
)
DISCOVERY_MAX_SCRAPES_PER_SESSION = int(
    os.getenv("DISCOVERY_MAX_SCRAPES_PER_SESSION", "5")
)
OLOSTEP_CONNECT_TIMEOUT = float(os.getenv("OLOSTEP_CONNECT_TIMEOUT", "10.0"))
OLOSTEP_READ_TIMEOUT = float(os.getenv("OLOSTEP_READ_TIMEOUT", "35.0"))
OLOSTEP_SEARCH_TIMEOUT = float(os.getenv("OLOSTEP_SEARCH_TIMEOUT", "25.0"))
OLOSTEP_SCRAPE_TIMEOUT = float(os.getenv("OLOSTEP_SCRAPE_TIMEOUT", "35.0"))
OLOSTEP_MAX_SCRAPE_RETRIES = int(os.getenv("OLOSTEP_MAX_SCRAPE_RETRIES", "1"))

# Phase 6.2 — Email & RFQ Portal Configuration
EMAIL_PROVIDER = os.getenv("EMAIL_PROVIDER", "disabled").strip().lower()
EMAIL_FROM_ADDRESS = os.getenv("EMAIL_FROM_ADDRESS", "procurement@procureflow.local").strip()
EMAIL_FROM_NAME = os.getenv("EMAIL_FROM_NAME", "ProcureFlow AI Procurement").strip()
EMAIL_TIMEOUT_SECONDS = float(os.getenv("EMAIL_TIMEOUT_SECONDS", "15.0"))

SMTP_HOST = os.getenv("SMTP_HOST", "").strip()
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USERNAME = os.getenv("SMTP_USERNAME", "").strip()
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")
SMTP_USE_TLS = os.getenv("SMTP_USE_TLS", "true").strip().lower() in ("1", "true", "yes")
SMTP_USE_SSL = os.getenv("SMTP_USE_SSL", "false").strip().lower() in ("1", "true", "yes")

RESEND_API_KEY = os.getenv("RESEND_API_KEY", "").strip()

FRONTEND_APP_URL = os.getenv("FRONTEND_APP_URL", "http://localhost:3000").strip().rstrip("/")
RFQ_REMINDER_COOLDOWN_HOURS = int(os.getenv("RFQ_REMINDER_COOLDOWN_HOURS", "24"))
RFQ_TOKEN_MAX_TTL_HOURS = int(os.getenv("RFQ_TOKEN_MAX_TTL_HOURS", "720"))
PO_TOKEN_MAX_TTL_HOURS = int(os.getenv("PO_TOKEN_MAX_TTL_HOURS", "720"))
PO_DISPATCH_STALE_SECONDS = int(os.getenv("PO_DISPATCH_STALE_SECONDS", "120"))
PO_PRIVATE_STORAGE_DIR = os.getenv(
    "PO_PRIVATE_STORAGE_DIR",
    os.path.join(BASE_DIR, "private_storage", "purchase_orders"),
).strip()
PO_SUPPORTING_DOC_MAX_BYTES = int(os.getenv("PO_SUPPORTING_DOC_MAX_BYTES", str(5 * 1024 * 1024)))

if not DATABASE_URL:
    raise RuntimeError("DATABASE_URL is missing. Check your backend/.env file.")


if not SUPABASE_URL or not SUPABASE_ANON_KEY:
    raise RuntimeError(
        "SUPABASE_URL and SUPABASE_ANON_KEY must be configured."
    )
