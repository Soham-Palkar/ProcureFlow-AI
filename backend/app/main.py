import os
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from app.database.connection import test_db_connection

from app.routes.organizations import router as organization_router
from app.routes.suppliers import router as supplier_router
from app.routes.supplier_verification import router as supplier_verification_router
from app.routes.purchase_requests import router as purchase_request_router
from app.routes.quotations import router as quotation_router
from app.routes.approvals import router as approval_router
from app.routes.purchase_orders import router as purchase_order_router
from app.routes.supplier_intelligence import router as supplier_intelligence_router


app = FastAPI(
    title="ProcureFlow AI",
    description="AI-powered procurement management platform",
    version="1.0.0"
)

# CORS Configuration
allowed_origins_env = os.getenv("ALLOWED_ORIGINS", "")
allowed_origins = [
    origin.strip() for origin in allowed_origins_env.split(",") if origin.strip()
]
# Always permit local development origins
dev_origins = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]
for origin in dev_origins:
    if origin not in allowed_origins:
        allowed_origins.append(origin)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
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
