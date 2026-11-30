"""
Unit and integration tests for Phase 4: Supplier Intelligence.
"""

import uuid
import pytest
from unittest.mock import MagicMock, patch

from app.services.olostep_client import (
    validate_url_for_ssrf,
    normalize_domain,
    _parse_retry_after,
    _backoff_seconds,
)
from app.services.supplier_discovery import (
    build_search_query,
    _classify_source_type,
)
from app.services.supplier_extractor import (
    extract_supplier_profile,
    _confidence_for_field,
)


# ---------------------------------------------------------------------------
# SSRF Guard Tests
# ---------------------------------------------------------------------------

def test_ssrf_blocks_private_ips():
    blocked_urls = [
        "http://127.0.0.1/admin",
        "http://localhost:8000",
        "http://10.0.0.1/internal",
        "http://192.168.1.100/secret",
        "http://172.16.0.5/api",
        "http://169.254.169.254/latest/meta-data/",
    ]
    for url in blocked_urls:
        with pytest.raises(ValueError, match="Blocked URL"):
            validate_url_for_ssrf(url)


def test_ssrf_blocks_invalid_schemes():
    blocked_urls = [
        "ftp://example.com/file",
        "file:///etc/passwd",
        "gopher://example.com",
    ]
    for url in blocked_urls:
        with pytest.raises(ValueError, match="Blocked URL"):
            validate_url_for_ssrf(url)


def test_ssrf_allows_safe_public_urls():
    safe_urls = [
        "https://www.google.com",
        "https://example.com",
        "https://www.tatasteel.com",
    ]
    # Mock DNS resolution to public IP so tests pass in sandboxed environments without network
    with patch("socket.getaddrinfo", return_value=[(2, 1, 0, "", ("93.184.216.34", 0))]):
        for url in safe_urls:
            validate_url_for_ssrf(url)


# ---------------------------------------------------------------------------
# Domain Normalization & Query Generation Tests
# ---------------------------------------------------------------------------

def test_normalize_domain():
    assert normalize_domain("https://www.Example.com/about-us") == "example.com"
    assert normalize_domain("HTTP://WWW.ABC-STEEL.CO.IN/") == "abc-steel.co.in"
    assert normalize_domain("subdomain.example.com/page") == "subdomain.example.com"
    assert normalize_domain("www.industrial-supplies.de") == "industrial-supplies.de"


def test_build_search_query():
    query_with_specs = build_search_query(
        title="Stainless Steel Seamless Pipes",
        category="Raw Materials",
        specifications={"grade": "SS 304", "diameter": "50mm"},
    )
    assert '"Stainless Steel Seamless Pipes"' in query_with_specs
    assert "Raw Materials" in query_with_specs
    assert 'grade:"SS 304"' in query_with_specs
    assert 'diameter:"50mm"' in query_with_specs
    assert "supplier" in query_with_specs
    assert "B2B" in query_with_specs

    query_no_specs = build_search_query(
        title="Safety Helmets",
        category="PPE",
        specifications=None,
    )
    assert '"Safety Helmets"' in query_no_specs
    assert "PPE" in query_no_specs
    assert "industrial" in query_no_specs


def test_classify_source_type():
    assert _classify_source_type("https://www.indiamart.com/proddetail/") == "b2b_directory_listing"
    assert _classify_source_type("https://www.alibaba.com/product/") == "b2b_directory_listing"
    assert _classify_source_type("https://www.cii.in/members") == "industry_association"
    assert _classify_source_type("https://www.tatasteel.com/products") == "direct_company_website"


# ---------------------------------------------------------------------------
# Retry and Backoff Tests
# ---------------------------------------------------------------------------

def test_backoff_seconds_within_bounds():
    for attempt in range(5):
        s = _backoff_seconds(attempt)
        assert s >= 1.0
        assert s <= 15.0  # max 10 base + 5 max jitter


def test_parse_retry_after():
    mock_resp = MagicMock()
    mock_resp.headers = {"Retry-After": "5"}
    assert _parse_retry_after(mock_resp, 1.0) == 5.0

    mock_resp.headers = {"Retry-After": "100"}  # capped at 30
    assert _parse_retry_after(mock_resp, 1.0) == 30.0

    mock_resp.headers = {}
    assert _parse_retry_after(mock_resp, 2.5) == 2.5


# ---------------------------------------------------------------------------
# Supplier Profile Extractor Tests
# ---------------------------------------------------------------------------

def test_confidence_for_field():
    assert _confidence_for_field("company_name") == "high"
    assert _confidence_for_field("website") == "high"
    assert _confidence_for_field("country") == "high"
    assert _confidence_for_field("certifications") == "low"
    assert _confidence_for_field("indicative_pricing") == "low"
    assert _confidence_for_field("contact_email") == "medium"


def test_extract_supplier_profile_empty():
    res = extract_supplier_profile("", "https://example.com")
    assert res["profile"]["company_name"] is None
    assert res["source_evidence"] == {}
    assert res["data_quality"] == {}
