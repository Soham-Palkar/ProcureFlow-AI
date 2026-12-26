import logging
import os
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError

from app.core import config
from app.database.connection import test_db_connection

from app.routes.organizations import router as organization_router
from app.routes.suppliers import router as supplier_router
from app.routes.supplier_verification import router as supplier_verification_router
from app.routes.purchase_requests import router as purchase_request_router
from app.routes.quotations import router as quotation_router
from app.routes.approvals import router as approval_router
from app.routes.purchase_orders import router as purchase_order_router
from app.routes.supplier_intelligence import router as supplier_intelligence_router
from app.routes.rfqs import router as rfq_router
from app.routes.rfq_portal import router as rfq_portal_router
from app.routes.supplier_po_portal import router as supplier_po_portal_router
from app.routes.procurement_analytics import router as procurement_analytics_router


logger = logging.getLogger(__name__)

app = FastAPI(
    title="ProcureFlow AI",
    description="AI-powered procurement management platform",
    version="1.0.0"
)

# CORS Configuration
# Origins are normalized (trimmed + trailing slashes stripped) and never use wildcard '*'
# alongside allow_credentials=True.
allowed_origins_env = os.getenv("ALLOWED_ORIGINS", "")
allowed_origins: list[str] = []
for raw_origin in allowed_origins_env.split(","):
    cleaned = raw_origin.strip().rstrip("/")
    if cleaned and cleaned != "*" and cleaned not in allowed_origins:
        allowed_origins.append(cleaned)

if config.FRONTEND_APP_URL:
    configured_fe = config.FRONTEND_APP_URL.strip().rstrip("/")
    if configured_fe and configured_fe != "*" and configured_fe not in allowed_origins:
        allowed_origins.append(configured_fe)

# Always permit explicit local development origins
dev_origins = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]
for origin in dev_origins:
    if origin not in allowed_origins:
        allowed_origins.append(origin)

ALLOWED_CORS_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]
ALLOWED_CORS_HEADERS = [
    "Authorization",
    "Content-Type",
    "X-Organization-ID",
    "Accept",
    "Origin",
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=ALLOWED_CORS_METHODS,
    allow_headers=ALLOWED_CORS_HEADERS,
    expose_headers=["Content-Disposition", "X-Content-Type-Options"],
)


def _cors_headers_for_request(request: Request) -> dict[str, str]:
    origin = (request.headers.get("origin") or "").strip().rstrip("/")
    if origin and origin in allowed_origins:
        return {
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Credentials": "true",
            "Vary": "Origin",
        }
    return {}


@app.exception_handler(SQLAlchemyError)
async def sqlalchemy_exception_handler(request: Request, exc: SQLAlchemyError):
    logger.exception("Database error on %s %s: %s", request.method, request.url.path, type(exc).__name__)
    return JSONResponse(
        status_code=500,
        content={"detail": "A database error occurred. Ensure required database migrations have been applied."},
        headers=_cors_headers_for_request(request),
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled exception on %s %s: %s", request.method, request.url.path, type(exc).__name__)
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error"},
        headers=_cors_headers_for_request(request),
    )


# Register API routers
app.include_router(organization_router)
app.include_router(supplier_verification_router)
app.include_router(supplier_router)
app.include_router(purchase_request_router)
app.include_router(quotation_router)
app.include_router(approval_router)
app.include_router(purchase_order_router)
app.include_router(supplier_intelligence_router)
app.include_router(rfq_router)
app.include_router(rfq_portal_router)
app.include_router(supplier_po_portal_router)
app.include_router(procurement_analytics_router)


@app.get("/")
def root():
    return {
        "message": "Welcome to ProcureFlow AI",
        "status": "running"
    }


@app.get("/health")
def health():
    return {"status": "healthy"}


@app.get("/db-health")
def database_health():
    try:
        version = test_db_connection()

        return {
            "status": "connected",
            "database": "Supabase PostgreSQL",
            "version": version
        }

    except Exception:
        raise HTTPException(
            status_code=503,
            detail="Database connection failed"
        )
