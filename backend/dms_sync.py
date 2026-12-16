import os
import re
import time
import asyncio
import logging
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple
import httpx
from fastapi import APIRouter, Depends, Header, HTTPException

logger = logging.getLogger("dms_sync")

# Held at module level once create_dms_router(db, ...) is mounted so
# fire-and-forget trigger_dms_webhook() calls can read runtime settings from MongoDB.
_db_ref = None

VALID_UNIT_CATEGORIES = ("UNIT", "BIDANG", "SATGAS")


def _summarize_upstream_error(status_code: Optional[int], body_text: str) -> str:
    """Turn raw HTTP/HTML error bodies (including Cloudflare 520/524 pages) into a concise message."""
    raw = (body_text or "").strip()
    lower = raw.lower()
    if "<html" in lower or "<!doctype html" in lower or "cloudflare" in lower:
        if "520" in raw or "invalid or incomplete response" in lower:
            return (
                "Server tujuan (THI-Connect) mengembalikan Cloudflare Error 520 "
                "(origin web server gagal/memutus koneksi sebelum mengirim respons lengkap)."
            )
        if "524" in raw or "timeout occurred" in lower:
            return (
                "Server tujuan (THI-Connect) mengalami Cloudflare Error 524 "
                "(timeout karena server memproses permintaan terlalu lama)."
            )
        if "521" in raw or "web server is down" in lower:
            return "Server tujuan (THI-Connect) sedang down (Cloudflare Error 521)."
        cleaned = re.sub(r"<[^>]+>", " ", raw)
        cleaned = re.sub(r"\s+", " ", cleaned).strip()[:250]
        return f"THI-Connect mengembalikan respons HTML error (HTTP {status_code}): {cleaned}"
    return raw[:400]


def _normalize_base_url(raw_url: str) -> str:
    url = (raw_url or "").strip().rstrip("/")
    for suffix in (
        "/api/integrations/hrms/webhook",
        "/api/integrations/hrms/documents",
    ):
        if url.lower().endswith(suffix):
            url = url[: -len(suffix)].rstrip("/")
            break
    return url


def _get_env_dms_config() -> Tuple[str, str, str]:
    """Return (base_url, webhook_url_override, api_key) from environment variables."""
    env_webhook = (os.environ.get("DMS_WEBHOOK_URL") or "").strip()
    env_base = _normalize_base_url(os.environ.get("DMS_BASE_URL") or "")
    if not env_base and env_webhook:
        env_base = _normalize_base_url(env_webhook)
    env_key = (
        os.environ.get("DMS_API_KEY")
        or os.environ.get("DMS_WEBHOOK_SECRET")
        or os.environ.get("WEBHOOK_CRON_SECRET")
        or ""
    ).strip()
    return env_base, env_webhook, env_key


async def get_effective_dms_config(db=None) -> Dict[str, Any]:
    """Resolve effective THI-Connect integration config from DB settings + env fallback."""
    target_db = db if db is not None else _db_ref
    s: Dict[str, Any] = {}
    if target_db is not None:
        try:
            s = await target_db.settings.find_one({"_id": "app"}, {"_id": 0}) or {}
        except Exception as exc:
            logger.warning("Failed reading DMS settings from DB: %s", exc)

    env_base, env_webhook, env_key = _get_env_dms_config()

    db_base = _normalize_base_url(s.get("dms_base_url") or "")
    base_url = db_base or env_base

    if base_url:
        webhook_url = f"{base_url}/api/integrations/hrms/webhook"
        documents_url = f"{base_url}/api/integrations/hrms/documents"
    elif env_webhook:
        webhook_url = env_webhook
        documents_url = ""
    else:
        webhook_url = ""
        documents_url = ""

    db_key = (s.get("dms_api_key") or "").strip()
    if db_key:
        api_key = db_key
        key_source = "db"
    elif env_key:
        api_key = env_key
        key_source = "env"
    else:
        api_key = ""
        key_source = "none"

    if "dms_enabled" in s:
        enabled = bool(s.get("dms_enabled"))
    else:
        enabled = bool(webhook_url)

    return {
        "enabled": enabled,
        "base_url": base_url,
        "webhook_url": webhook_url,
        "documents_url": documents_url,
        "api_key": api_key,
        "api_key_set": bool(api_key),
        "api_key_source": key_source,
        "last_sync_at": s.get("dms_last_sync_at") or "",
        "last_sync_status": s.get("dms_last_sync_status") or "",
        "last_sync_message": s.get("dms_last_sync_message") or "",
        "last_sync_counts": s.get("dms_last_sync_counts") or {},
    }


def _get_dms_config() -> Tuple[str, str]:
    """Synchronous env fallback helper kept for backwards compatibility."""
    env_base, env_webhook, env_key = _get_env_dms_config()
    webhook_url = env_webhook or (f"{env_base}/api/integrations/hrms/webhook" if env_base else "")
    return webhook_url, env_key


def build_dms_unit_payload(unit_doc: Dict[str, Any]) -> Dict[str, Any]:
    nama = (unit_doc.get("nama") or unit_doc.get("name") or "").strip()
    code = (unit_doc.get("code") or nama).upper().strip().replace(" ", "_")
    raw_cat = str(unit_doc.get("category") or "UNIT").upper().strip()
    category = raw_cat if raw_cat in VALID_UNIT_CATEGORIES else "UNIT"
    return {
        "externalId": str(unit_doc.get("id") or unit_doc.get("_id") or ""),
        "code": code,
        "name": nama,
        "category": category,
    }


def build_dms_user_payload(
    user_doc: Dict[str, Any], emp_doc: Optional[Dict[str, Any]] = None
) -> Dict[str, Any]:
    emp = emp_doc or {}
    status_aktif = (emp.get("status_aktif") or "aktif").lower()
    is_active = status_aktif == "aktif"
    return {
        "externalId": str(
            user_doc.get("user_id")
            or user_doc.get("externalId")
            or emp.get("id")
            or user_doc.get("_id")
            or ""
        ),
        "nip": emp.get("nip") or "",
        "name": (user_doc.get("name") or emp.get("nama") or "").strip(),
        "email": (user_doc.get("email") or emp.get("email") or "").strip().lower(),
        "position": emp.get("jabatan") or "",
        "role": user_doc.get("role") or "pegawai",
        "unit": emp.get("unit") or user_doc.get("unit") or "",
        "isActive": is_active,
        "avatarUrl": user_doc.get("picture") or "",
    }


async def _post_webhook_with_result(event: str, data: Any, db=None) -> Dict[str, Any]:
    cfg = await get_effective_dms_config(db)
    webhook_url = cfg["webhook_url"]
    api_key = cfg["api_key"]
    if not cfg["enabled"] or not webhook_url:
        return {
            "ok": False,
            "skipped": True,
            "status_code": None,
            "message": "Integrasi THI-Connect belum diaktifkan atau URL belum dikonfigurasi.",
        }

    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["x-api-key"] = api_key

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(
                webhook_url,
                json={"event": event, "data": data},
                headers=headers,
            )
            body_preview = _summarize_upstream_error(resp.status_code, resp.text or "")
            try:
                parsed = resp.json()
            except Exception:
                parsed = body_preview
            if resp.status_code >= 400:
                logger.warning(
                    "DMS webhook %s returned %s: %s",
                    event,
                    resp.status_code,
                    body_preview,
                )
                return {
                    "ok": False,
                    "status_code": resp.status_code,
                    "message": f"THI-Connect mengembalikan HTTP {resp.status_code}: {body_preview}",
                    "response": parsed,
                }
            return {
                "ok": True,
                "status_code": resp.status_code,
                "message": "Sinkronisasi berhasil diterima oleh THI-Connect.",
                "response": parsed,
            }
    except Exception as exc:
        logger.warning("Failed to send DMS webhook %s: %s", event, exc)
        return {
            "ok": False,
            "status_code": None,
            "message": f"Gagal terhubung ke THI-Connect ({type(exc).__name__}): {exc}",
        }


async def _send_webhook(event: str, data: Any):
    await _post_webhook_with_result(event, data, _db_ref)


def trigger_dms_webhook(event: str, data: Any):
    """Fire-and-forget async webhook push to THI-Connect."""
    try:
        loop = asyncio.get_running_loop()
        loop.create_task(_send_webhook(event, data))
    except RuntimeError:
        pass


async def _collect_sync_data(db) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    units = await db.units.find({}, {"_id": 0}).sort("nama", 1).to_list(1000)
    unit_payload = [build_dms_unit_payload(u) for u in units]

    users = await db.users.find(
        {},
        {
            "_id": 0,
            "password_hash": 0,
            "totp_secret": 0,
            "totp_pending_secret": 0,
            "totp_backup_codes": 0,
            "email_verification_code": 0,
        },
    ).to_list(5000)
    employees = await db.employees.find({}, {"_id": 0}).to_list(5000)
    emp_by_id = {e.get("id"): e for e in employees if e.get("id")}
    emp_by_email = {
        (e.get("email") or "").strip().lower(): e
        for e in employees
        if e.get("email")
    }

    user_payload: List[Dict[str, Any]] = []
    for u in users:
        emp = emp_by_id.get(u.get("employee_id")) or emp_by_email.get(
            (u.get("email") or "").strip().lower()
        )
        user_payload.append(build_dms_user_payload(u, emp))
    return unit_payload, user_payload


def create_dms_router(
    db,
    require_superadmin=None,
    require_superadmin_or_viewer=None,
    get_current_user=None,
    check_emp_view_access=None,
) -> APIRouter:
    global _db_ref
    _db_ref = db

    router = APIRouter(prefix="/api", tags=["DMS / THI-Connect Integration"])

    async def _verify_api_key(x_api_key: Optional[str], authorization: Optional[str]):
        cfg = await get_effective_dms_config(db)
        expected = cfg["api_key"]
        if not expected:
            raise HTTPException(
                status_code=503,
                detail="DMS API Key belum dikonfigurasi di HRIS.",
            )
        token = (x_api_key or "").strip()
        if not token and authorization and authorization.lower().startswith("bearer "):
            token = authorization[7:].strip()
        if token != expected:
            raise HTTPException(status_code=401, detail="Invalid DMS API Key")

    async def _require_superadmin_dep(
        user=Depends(require_superadmin) if require_superadmin else None,
    ):
        if require_superadmin is None:
            raise HTTPException(status_code=500, detail="Auth dependency missing")
        return user

    _superadmin_or_viewer = require_superadmin_or_viewer or require_superadmin

    async def _require_superadmin_or_viewer_dep(
        user=Depends(_superadmin_or_viewer) if _superadmin_or_viewer else None,
    ):
        if _superadmin_or_viewer is None:
            raise HTTPException(status_code=500, detail="Auth dependency missing")
        return user

    async def _current_user_dep(
        user=Depends(get_current_user) if get_current_user else None,
    ):
        if get_current_user is None:
            raise HTTPException(status_code=500, detail="Auth dependency missing")
        return user

    @router.get("/integrations/dms/units")
    async def export_units_for_dms(
        x_api_key: Optional[str] = Header(None),
        authorization: Optional[str] = Header(None),
    ):
        await _verify_api_key(x_api_key, authorization)
        units = await db.units.find({}, {"_id": 0}).sort("nama", 1).to_list(1000)
        return {"data": [build_dms_unit_payload(u) for u in units]}

    @router.get("/integrations/dms/users")
    async def export_users_for_dms(
        x_api_key: Optional[str] = Header(None),
        authorization: Optional[str] = Header(None),
    ):
        await _verify_api_key(x_api_key, authorization)
        _, user_payload = await _collect_sync_data(db)
        return {"data": user_payload}

    @router.post("/integrations/dms/push-all")
    async def push_all_to_dms(
        x_api_key: Optional[str] = Header(None),
        authorization: Optional[str] = Header(None),
    ):
        await _verify_api_key(x_api_key, authorization)
        unit_payload, user_payload = await _collect_sync_data(db)
        res = await _post_webhook_with_result(
            "batch.sync",
            {"units": unit_payload, "users": user_payload},
            db,
        )
        now_iso = datetime.now(timezone.utc).isoformat()
        await db.settings.update_one(
            {"_id": "app"},
            {
                "$set": {
                    "dms_last_sync_at": now_iso,
                    "dms_last_sync_status": "success" if res.get("ok") else "error",
                    "dms_last_sync_message": res.get("message") or "",
                    "dms_last_sync_counts": {
                        "units": len(unit_payload),
                        "users": len(user_payload),
                    },
                }
            },
            upsert=True,
        )
        return {
            "ok": bool(res.get("ok")),
            "units_count": len(unit_payload),
            "users_count": len(user_payload),
            "message": res.get("message"),
        }

    @router.get("/integrations/dms/config")
    async def get_dms_config_endpoint(user=Depends(_require_superadmin_or_viewer_dep)):
        cfg = await get_effective_dms_config(db)
        return {
            "dms_enabled": cfg["enabled"],
            "dms_base_url": cfg["base_url"],
            "dms_api_key": "********" if cfg["api_key_set"] else "",
            "dms_api_key_set": cfg["api_key_set"],
            "dms_api_key_source": cfg["api_key_source"],
            "webhook_endpoint": cfg["webhook_url"],
            "documents_endpoint": cfg["documents_url"],
            "last_sync_at": cfg["last_sync_at"],
            "last_sync_status": cfg["last_sync_status"],
            "last_sync_message": cfg["last_sync_message"],
            "last_sync_counts": cfg["last_sync_counts"],
        }

    @router.put("/integrations/dms/config")
    async def update_dms_config_endpoint(
        body: dict, user=Depends(_require_superadmin_dep)
    ):
        update: Dict[str, Any] = {}
        if "dms_enabled" in body:
            update["dms_enabled"] = bool(body.get("dms_enabled"))
        if "dms_base_url" in body:
            base = _normalize_base_url(str(body.get("dms_base_url") or ""))
            if base and not (base.startswith("http://") or base.startswith("https://")):
                raise HTTPException(
                    status_code=400,
                    detail="URL THI-Connect harus diawali http:// atau https://",
                )
            update["dms_base_url"] = base
        if "dms_api_key" in body and body["dms_api_key"] not in (None, "********"):
            update["dms_api_key"] = str(body["dms_api_key"]).strip()

        if update:
            await db.settings.update_one({"_id": "app"}, {"$set": update}, upsert=True)
        return await get_dms_config_endpoint(user)

    @router.post("/integrations/dms/test")
    async def test_dms_connection(
        body: Optional[dict] = None, user=Depends(_require_superadmin_dep)
    ):
        cfg = await get_effective_dms_config(db)
        payload = body or {}
        raw_base = payload.get("dms_base_url")
        base_url = (
            _normalize_base_url(str(raw_base))
            if raw_base is not None
            else cfg["base_url"]
        )
        raw_key = payload.get("dms_api_key")
        if raw_key not in (None, "", "********"):
            api_key = str(raw_key).strip()
        else:
            api_key = cfg["api_key"]

        if not base_url:
            raise HTTPException(
                status_code=400,
                detail="Base URL THI-Connect belum diisi.",
            )
        if not api_key:
            raise HTTPException(
                status_code=400,
                detail="API Key THI-Connect belum diisi.",
            )

        target_url = f"{base_url}/api/integrations/hrms/documents"
        t0 = time.monotonic()
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                resp = await client.get(
                    target_url,
                    params={"email": "__hrms_connection_test__@local.invalid"},
                    headers={"x-api-key": api_key},
                )
            latency_ms = round((time.monotonic() - t0) * 1000)
            if resp.status_code in (401, 403):
                return {
                    "ok": False,
                    "status_code": resp.status_code,
                    "latency_ms": latency_ms,
                    "endpoint": target_url,
                    "message": f"Server THI-Connect merespons HTTP {resp.status_code}, tetapi API Key ditolak. Periksa kecocokan x-api-key.",
                }
            if resp.status_code >= 500:
                return {
                    "ok": False,
                    "status_code": resp.status_code,
                    "latency_ms": latency_ms,
                    "endpoint": target_url,
                    "message": f"Server THI-Connect mengalami error HTTP {resp.status_code}: {(resp.text or '')[:200]}",
                }
            if resp.status_code == 404:
                return {
                    "ok": False,
                    "status_code": 404,
                    "latency_ms": latency_ms,
                    "endpoint": target_url,
                    "message": "Endpoint /api/integrations/hrms/documents tidak ditemukan (404) di URL tersebut.",
                }
            return {
                "ok": True,
                "status_code": resp.status_code,
                "latency_ms": latency_ms,
                "endpoint": target_url,
                "message": f"Koneksi berhasil & API Key tervalidasi ({latency_ms} ms).",
            }
        except Exception as exc:
            latency_ms = round((time.monotonic() - t0) * 1000)
            return {
                "ok": False,
                "status_code": None,
                "latency_ms": latency_ms,
                "endpoint": target_url,
                "message": f"Gagal menghubungi {target_url} ({type(exc).__name__}): {exc}",
            }

    @router.post("/integrations/dms/sync")
    async def manual_batch_sync(user=Depends(_require_superadmin_dep)):
        cfg = await get_effective_dms_config(db)
        if not cfg["webhook_url"]:
            raise HTTPException(
                status_code=400,
                detail="Base URL THI-Connect belum dikonfigurasi.",
            )
        if not cfg["api_key"]:
            raise HTTPException(
                status_code=400,
                detail="API Key THI-Connect belum dikonfigurasi.",
            )

        unit_payload, user_payload = await _collect_sync_data(db)
        # Send batch.sync even if dms_enabled toggle is currently off when manually triggered?
        # Reuse direct HTTP call so manual sync works as explicit admin push-all action.
        headers = {
            "Content-Type": "application/json",
            "x-api-key": cfg["api_key"],
        }
        now_iso = datetime.now(timezone.utc).isoformat()
        try:
            async with httpx.AsyncClient(timeout=60.0) as client:
                resp = await client.post(
                    cfg["webhook_url"],
                    json={
                        "event": "batch.sync",
                        "data": {"units": unit_payload, "users": user_payload},
                    },
                    headers=headers,
                )
            body_preview = _summarize_upstream_error(resp.status_code, resp.text or "")
            try:
                parsed = resp.json()
            except Exception:
                parsed = body_preview

            ok = resp.status_code < 400
            if ok:
                msg = (
                    f"Batch sync berhasil: {len(unit_payload)} unit & "
                    f"{len(user_payload)} akun pengguna dikirim ke THI-Connect."
                )
            else:
                msg = f"THI-Connect menolak batch sync (HTTP {resp.status_code}): {body_preview}"
                if (
                    isinstance(parsed, dict)
                    and isinstance(parsed.get("units"), dict)
                    and isinstance(parsed.get("users"), dict)
                    and parsed["units"].get("total") == 0
                    and parsed["users"].get("total") == 0
                    and (len(unit_payload) > 0 or len(user_payload) > 0)
                ):
                    msg += (
                        f" — Catatan: HRIS sudah mengirim {len(unit_payload)} unit & "
                        f"{len(user_payload)} user di payload, tetapi endpoint webhook THI-Connect "
                        "membaca total=0. Periksa handler batch.sync di THI-Connect."
                    )

            await db.settings.update_one(
                {"_id": "app"},
                {
                    "$set": {
                        "dms_last_sync_at": now_iso,
                        "dms_last_sync_status": "success" if ok else "error",
                        "dms_last_sync_message": msg,
                        "dms_last_sync_counts": {
                            "units": len(unit_payload),
                            "users": len(user_payload),
                        },
                    }
                },
                upsert=True,
            )
            return {
                "ok": ok,
                "units_count": len(unit_payload),
                "users_count": len(user_payload),
                "status_code": resp.status_code,
                "synced_at": now_iso,
                "message": msg,
                "response": parsed,
            }
        except HTTPException:
            raise
        except Exception as exc:
            msg = f"Gagal mengirim batch sync ke THI-Connect ({type(exc).__name__}): {exc}"
            await db.settings.update_one(
                {"_id": "app"},
                {
                    "$set": {
                        "dms_last_sync_at": now_iso,
                        "dms_last_sync_status": "error",
                        "dms_last_sync_message": msg,
                    }
                },
                upsert=True,
            )
            return {
                "ok": False,
                "units_count": len(unit_payload),
                "users_count": len(user_payload),
                "status_code": None,
                "synced_at": now_iso,
                "message": msg,
            }

    @router.get("/employees/{emp_id}/dms-documents")
    async def get_employee_dms_documents(
        emp_id: str, user=Depends(_current_user_dep)
    ):
        emp_doc = await db.employees.find_one({"id": emp_id}, {"_id": 0})
        if check_emp_view_access is not None:
            await check_emp_view_access(user, emp_id, emp_doc)
        if not emp_doc:
            raise HTTPException(status_code=404, detail="Pegawai tidak ditemukan")

        cfg = await get_effective_dms_config(db)
        if not cfg["enabled"] or not cfg["documents_url"]:
            return {
                "configured": False,
                "documents": [],
                "message": "Integrasi THI-Connect belum diaktifkan atau URL belum diatur.",
            }

        user_doc = await db.users.find_one(
            {"employee_id": emp_id}, {"_id": 0, "user_id": 1, "email": 1}
        )
        if not user_doc and emp_doc.get("email"):
            user_doc = await db.users.find_one(
                {"email": (emp_doc.get("email") or "").strip().lower()},
                {"_id": 0, "user_id": 1, "email": 1},
            )

        email = (
            (user_doc or {}).get("email") or emp_doc.get("email") or ""
        ).strip().lower()
        external_id = str((user_doc or {}).get("user_id") or "")
        nip = (emp_doc.get("nip") or "").strip()

        params: Dict[str, str] = {}
        if email:
            params["email"] = email
        if external_id:
            params["externalId"] = external_id
        if nip:
            params["nip"] = nip

        if not params:
            return {
                "configured": True,
                "documents": [],
                "message": "Pegawai ini belum memiliki email, akun user, atau NIP untuk dicocokkan dengan THI-Connect.",
            }

        headers: Dict[str, str] = {}
        if cfg["api_key"]:
            headers["x-api-key"] = cfg["api_key"]

        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                resp = await client.get(
                    cfg["documents_url"], params=params, headers=headers
                )
            if resp.status_code >= 400:
                return {
                    "configured": True,
                    "error": f"THI-Connect mengembalikan HTTP {resp.status_code}: {_summarize_upstream_error(resp.status_code, resp.text or '')}",
                    "documents": [],
                    "dms_base_url": cfg["base_url"],
                }
            data = resp.json()
            docs = []
            if isinstance(data, list):
                docs = data
            elif isinstance(data, dict):
                candidate = (
                    data.get("documents")
                    or data.get("letters")
                    or data.get("items")
                    or data.get("data")
                    or []
                )
                if isinstance(candidate, dict):
                    candidate = (
                        candidate.get("documents")
                        or candidate.get("letters")
                        or candidate.get("items")
                        or []
                    )
                if isinstance(candidate, list):
                    docs = candidate
            docs = [d for d in docs if isinstance(d, dict)]
            return {
                "configured": True,
                "documents": docs,
                "total": len(docs),
                "dms_base_url": cfg["base_url"],
                "query": params,
            }
        except Exception as exc:
            return {
                "configured": True,
                "error": f"Tidak dapat menghubungi THI-Connect ({type(exc).__name__}): {exc}",
                "documents": [],
                "dms_base_url": cfg["base_url"],
            }

    return router
