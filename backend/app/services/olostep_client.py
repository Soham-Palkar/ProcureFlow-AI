"""
Olostep API client for ProcureFlow AI — Phase 4 Supplier Intelligence.

Responsibilities:
  - SSRF validation before any URL is passed to Olostep
  - POST /v1/searches  (5 credits per call)
  - POST /v1/scrapes   (1 credit per successfully scraped page)
  - Exponential backoff with jitter for 429 / 5xx
  - Transparent error reporting (no silent swallowing)

Environment variable required: OLOSTEP_API_KEY
"""

import hashlib
import ipaddress
import logging
import random
import socket
import time
from typing import Any
from urllib.parse import urlparse

import httpx

from app.core.config import (
    OLOSTEP_API_KEY,
    OLOSTEP_CONNECT_TIMEOUT,
    OLOSTEP_MAX_SCRAPE_RETRIES,
    OLOSTEP_READ_TIMEOUT,
    OLOSTEP_SCRAPE_TIMEOUT,
    OLOSTEP_SEARCH_TIMEOUT,
)

logger = logging.getLogger(__name__)

OLOSTEP_BASE_URL = "https://agent.olostep.com"

# Private / link-local IP ranges that MUST NOT be scraped
_PRIVATE_NETWORKS = [
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("169.254.0.0/16"),    # link-local / AWS metadata
    ipaddress.ip_network("100.64.0.0/10"),     # shared address space (RFC 6598)
    ipaddress.ip_network("0.0.0.0/8"),
    ipaddress.ip_network("::1/128"),
    ipaddress.ip_network("fc00::/7"),
]

_BLOCKED_HOSTNAME_PATTERNS = [
    "localhost",
    "metadata.google.internal",
    "169.254.169.254",
    "instance-data",
    "computeMetadata",
]

_ALLOWED_SCHEMES = {"http", "https"}

# Retry parameters
_MAX_SEARCH_RETRIES = 2
_MAX_SCRAPE_RETRIES = OLOSTEP_MAX_SCRAPE_RETRIES
_BASE_BACKOFF_S = 1.0
_MAX_BACKOFF_S = 10.0


# ---------------------------------------------------------------------------
# SSRF guard
# ---------------------------------------------------------------------------

def validate_url_for_ssrf(url: str) -> None:
    """
    Validate that a URL is safe to pass to Olostep.

    Raises ValueError with a generic 'Blocked URL' message on any violation.
    Full details are logged at WARNING level (never exposed to callers/clients).
    """
    try:
        parsed = urlparse(url)
    except Exception as exc:
        logger.warning("SSRF guard: failed to parse URL %r — %s", url, exc)
        raise ValueError("Blocked URL")

    # 1. Scheme check
    if parsed.scheme not in _ALLOWED_SCHEMES:
        logger.warning("SSRF guard: blocked scheme %r in %r", parsed.scheme, url)
        raise ValueError("Blocked URL")

    hostname = parsed.hostname or ""

    # 2. Infrastructure hostname patterns
    for pattern in _BLOCKED_HOSTNAME_PATTERNS:
        if pattern.lower() in hostname.lower():
            logger.warning("SSRF guard: blocked hostname pattern %r in %r", pattern, url)
            raise ValueError("Blocked URL")

    # 3. DNS resolution + private IP check
    try:
        addr_infos = socket.getaddrinfo(hostname, None)
    except socket.gaierror as exc:
        logger.warning("SSRF guard: DNS resolution failed for %r — %s", hostname, exc)
        raise ValueError("Blocked URL")

    for _, _, _, _, sockaddr in addr_infos:
        raw_ip = sockaddr[0]
        try:
            addr = ipaddress.ip_address(raw_ip)
        except ValueError:
            continue
        for network in _PRIVATE_NETWORKS:
            if addr in network:
                logger.warning(
                    "SSRF guard: %r resolved to private IP %s (blocked)", url, raw_ip
                )
                raise ValueError("Blocked URL")


# ---------------------------------------------------------------------------
# Retry helper
# ---------------------------------------------------------------------------

def _backoff_seconds(attempt: int) -> float:
    """Return jittered exponential backoff for the given retry attempt (0-indexed)."""
    base = min(_BASE_BACKOFF_S * (2 ** attempt), _MAX_BACKOFF_S)
    jitter = random.uniform(0, base * 0.5)
    return base + jitter


def _parse_retry_after(response: httpx.Response, fallback_seconds: float) -> float:
    """Extract wait time from Retry-After header, or fall back to exponential backoff."""
    header = response.headers.get("Retry-After")
    if header:
        try:
            val = float(header)
            return min(max(val, 1.0), 30.0)
        except ValueError:
            pass
    return fallback_seconds


# ---------------------------------------------------------------------------
# Olostep API calls
# ---------------------------------------------------------------------------

def _headers() -> dict[str, str]:
    if not OLOSTEP_API_KEY:
        raise RuntimeError(
            "OLOSTEP_API_KEY is not configured. "
            "Add it to backend/.env to enable supplier discovery."
        )
    return {
        "Authorization": f"Bearer {OLOSTEP_API_KEY}",
        "Content-Type": "application/json",
    }


def search_suppliers(query: str, timeout: float | None = None) -> dict[str, Any]:
    """
    Call Olostep Search API.

    Returns parsed response dict on success.
    Raises RuntimeError on unrecoverable failure.

    Cost: 5-15 credits per call depending on endpoint tier.
    """
    payload = {"query": query}
    search_timeout_sec = timeout or OLOSTEP_SEARCH_TIMEOUT
    http_timeout = httpx.Timeout(
        timeout=search_timeout_sec,
        connect=OLOSTEP_CONNECT_TIMEOUT,
        read=search_timeout_sec,
        write=15.0,
        pool=15.0,
    )

    for attempt in range(_MAX_SEARCH_RETRIES + 1):
        try:
            response = httpx.post(
                f"{OLOSTEP_BASE_URL}/v1/searches",
                headers=_headers(),
                json=payload,
                timeout=http_timeout,
            )

            if response.status_code == 200:
                data = response.json()
                raw_res = data.get("result")
                links = (raw_res.get("links") if isinstance(raw_res, dict) else None) or data.get("results") or []
                credits_val = (
                    data.get("credits_consumed")
                    or data.get("credits_used")
                    or (raw_res.get("credits_consumed") if isinstance(raw_res, dict) else None)
                    or "?"
                )
                logger.info(
                    "Olostep search OK: query=%r results=%d credits=%s",
                    query,
                    len(links),
                    credits_val,
                )
                return data

            if response.status_code == 429:
                if attempt < _MAX_SEARCH_RETRIES:
                    wait = _parse_retry_after(response, _backoff_seconds(attempt))
                    logger.warning(
                        "Olostep search rate-limited (429) (attempt %d/%d); waiting %.1fs",
                        attempt + 1, _MAX_SEARCH_RETRIES + 1, wait,
                    )
                    time.sleep(wait)
                    continue
                raise RuntimeError(
                    f"Olostep search rate-limited after {_MAX_SEARCH_RETRIES + 1} attempts"
                )

            if response.status_code >= 500:
                if attempt < _MAX_SEARCH_RETRIES:
                    wait = _backoff_seconds(attempt)
                    logger.warning(
                        "Olostep search server error %d (attempt %d/%d); retrying in %.1fs",
                        response.status_code, attempt + 1, _MAX_SEARCH_RETRIES + 1, wait,
                    )
                    time.sleep(wait)
                    continue
                raise RuntimeError(
                    f"Olostep search failed after {_MAX_SEARCH_RETRIES + 1} attempts "
                    f"(last status {response.status_code})"
                )

            if response.status_code == 401:
                raise RuntimeError("Olostep API key is invalid or missing.")

            # Other 4xx client errors (do not retry)
            logger.error(
                "Olostep search client error: status=%d body=%r",
                response.status_code, response.text[:200],
            )
            raise RuntimeError(f"Olostep search error {response.status_code}: {response.text[:200]}")

        except httpx.TimeoutException:
            if attempt < _MAX_SEARCH_RETRIES:
                wait = _backoff_seconds(attempt)
                logger.warning(
                    "Olostep search timeout (attempt %d/%d); retrying in %.1fs",
                    attempt + 1, _MAX_SEARCH_RETRIES + 1, wait,
                )
                time.sleep(wait)
            else:
                raise RuntimeError("Olostep search timed out after all retries")

    raise RuntimeError("Olostep search: exhausted retry loop unexpectedly")


def scrape_url(url: str, timeout: float | None = None) -> dict[str, Any] | None:
    """
    Call Olostep Scrape API for a single URL.

    Returns parsed response dict on success.
    Returns None on target-site errors (502/504), client bad requests (400),
    or timeouts so the caller can mark the candidate as scrape_failed and
    continue the session without failing the entire discovery batch.
    Raises RuntimeError only for Olostep authentication errors.

    Cost: 1 credit per successfully scraped page.
    """
    # SSRF guard — raises ValueError("Blocked URL") if unsafe
    validate_url_for_ssrf(url)

    payload = {
        "url_to_scrape": url,
        "formats": ["markdown"],
    }
    scrape_timeout_sec = timeout or OLOSTEP_SCRAPE_TIMEOUT
    http_timeout = httpx.Timeout(
        timeout=scrape_timeout_sec,
        connect=OLOSTEP_CONNECT_TIMEOUT,
        read=OLOSTEP_READ_TIMEOUT,
        write=15.0,
        pool=15.0,
    )

    for attempt in range(_MAX_SCRAPE_RETRIES + 1):
        try:
            response = httpx.post(
                f"{OLOSTEP_BASE_URL}/v1/scrapes",
                headers=_headers(),
                json=payload,
                timeout=http_timeout,
            )

            if response.status_code == 200:
                data = response.json()
                # Validate that the returned page is not a redirect to a private IP
                returned_url = (data.get("metadata") or {}).get("url", "")
                if returned_url and returned_url != url:
                    try:
                        validate_url_for_ssrf(returned_url)
                    except ValueError:
                        logger.warning(
                            "SSRF guard: post-redirect URL %r is blocked; dropping scrape result",
                            returned_url,
                        )
                        return None
                credits_val = data.get("credits_consumed") or data.get("credits_used") or 1
                logger.info("Olostep scrape OK: url=%r credits=%s", url, credits_val)
                return data

            if response.status_code in (502, 504):
                # Target site is unreachable or timed out upstream — return None gracefully
                logger.warning(
                    "Olostep scrape: target site error %d for %r",
                    response.status_code, url,
                )
                return None

            if response.status_code == 429:
                if attempt < _MAX_SCRAPE_RETRIES:
                    wait = _parse_retry_after(response, _backoff_seconds(attempt))
                    logger.warning(
                        "Olostep scrape rate-limited (429) for %r (attempt %d/%d); waiting %.1fs",
                        url, attempt + 1, _MAX_SCRAPE_RETRIES + 1, wait,
                    )
                    time.sleep(wait)
                    continue
                logger.error("Olostep scrape 429 rate limit exhausted for %r", url)
                return None

            if response.status_code >= 500:
                if attempt < _MAX_SCRAPE_RETRIES:
                    wait = _backoff_seconds(attempt)
                    logger.warning(
                        "Olostep scrape HTTP %d for %r (attempt %d/%d); retrying in %.1fs",
                        response.status_code, url, attempt + 1, _MAX_SCRAPE_RETRIES + 1, wait,
                    )
                    time.sleep(wait)
                    continue
                logger.error("Olostep scrape failed after 5xx retries for %r", url)
                return None

            if response.status_code == 401:
                raise RuntimeError("Olostep API key is invalid or missing.")

            # Other 4xx errors (e.g. 400 bad url) — do not retry, return None
            logger.warning(
                "Olostep scrape client error %d for %r: %s",
                response.status_code, url, response.text[:200],
            )
            return None

        except httpx.TimeoutException:
            if attempt < _MAX_SCRAPE_RETRIES:
                wait = _backoff_seconds(attempt)
                logger.warning(
                    "Olostep scrape timeout for %r (attempt %d/%d); retrying in %.1fs",
                    url, attempt + 1, _MAX_SCRAPE_RETRIES + 1, wait,
                )
                time.sleep(wait)
            else:
                logger.warning("Olostep scrape timed out after %d attempts for %r; skipping target site", _MAX_SCRAPE_RETRIES + 1, url)
                return None
                return None

    return None


# ---------------------------------------------------------------------------
# Domain normalisation utility (shared with duplicate-detection logic)
# ---------------------------------------------------------------------------

def normalize_domain(url_or_domain: str) -> str:
    """
    Normalise a URL or bare domain to a canonical form for duplicate detection.

    Examples:
        "https://www.Example.com/about" -> "example.com"
        "WWW.example.com"              -> "example.com"
        "example.com/"                 -> "example.com"
    """
    text = url_or_domain.strip().lower()
    if text.startswith(("http://", "https://")):
        parsed = urlparse(text)
        hostname = parsed.hostname or ""
    else:
        hostname = text.split("/")[0]

    hostname = hostname.removeprefix("www.")
    return hostname.rstrip("/")
