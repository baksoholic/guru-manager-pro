import os
import asyncio
import logging
from typing import Any, Dict, List, Optional
import httpx
from fastapi import APIRouter, Header, HTTPException

logger = logging.getLogger("dms_sync")


def _get_dms_config():
    webhook_url = (os.environ.get("DMS_WEBHOOK_URL") or "").strip()
    api_key = (
        os.environ.get("DMS_API_KEY")
        or os.environ.get("DMS_WEBHOOK_SECRET")
        or os.environ.get("WEBHOOK_CRON_SECRET")
        or ""
    ).strip()
    return webhook_url, api_key


def build_dms_unit_payload(unit_doc: Dict[str, Any]) -> Dict[str, Any]:
    nama = (unit_doc.get("nama") or unit_doc.get("name") or "").strip()
    code = (unit_doc.get("code") or nama).upper().strip().replace(" ", "_")
    return {
        "externalId": str(unit_doc.get("id") or unit_doc.get("_id") or ""),
        "code": code,
        "name": nama,
        "category": unit_doc.get("category") or "UNIT",
    }


def build_dms_user_payload(
    user_doc: Dict[str, Any], emp_doc: Optional[Dict[str, Any]] = None
) -> Dict[str, Any]:
    emp = emp_doc or {}
    status_aktif = (emp.get("status_aktif") or "aktif").lower()
    is_active = status_aktif == "aktif"
    return {
        "externalId": str(user_doc.get("user_id") or user_doc.get("_id") or ""),
        "nip": emp.get("nip") or "",
        "name": (user_doc.get("name") or emp.get("nama") or "").strip(),
        "email": (user_doc.get("email") or emp.get("email") or "").strip().lower(),
        "position": emp.get("jabatan") or "",
        "role": user_doc.get("role") or "pegawai",
        "unit": emp.get("unit") or user_doc.get("unit") or "",
        "isActive": is_active,
        "avatarUrl": user_doc.get("picture") or "",
    }


async def _send_webhook(event: str, data: Any):
    webhook_url, api_key = _get_dms_config()
    if not webhook_url:
        return

    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["x-api-key"] = api_key

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(
                webhook_url,
                json={"event": event, "data": data},
                headers=headers,
            )
            if resp.status_code >= 400:
                logger.warning(
                    "DMS webhook %s returned %s: %s",
                    event,
                    resp.status_code,
                    resp.text[:200],
                )
    except Exception as exc:
        logger.warning("Failed to send DMS webhook %s: %s", event, exc)


def trigger_dms_webhook(event: str, data: Any):
    """Fire-and-forget async webhook push to Document Management System."""
    webhook_url, _ = _get_dms_config()
    if not webhook_url:
        return
    try:
        loop = asyncio.get_running_loop()
        loop.create_task(_send_webhook(event, data))
    except RuntimeError:
        pass


def create_dms_router(db) -> APIRouter:
    router = APIRouter(prefix="/api/integrations/dms", tags=["DMS Integration"])

    def _verify_key(x_api_key: Optional[str], authorization: Optional[str]):
        _, expected = _get_dms_config()
        if not expected:
            raise HTTPException(
                status_code=503,
                detail="DMS_API_KEY / WEBHOOK_CRON_SECRET belum dikonfigurasi di HRIS.",
            )
        token = (x_api_key or "").strip()
        if not token and authorization and authorization.lower().startswith("bearer "):
            token = authorization[7:].strip()
        if token != expected:
            raise HTTPException(status_code=401, detail="Invalid DMS API Key")

    @router.get("/units")
    async def export_units_for_dms(
        x_api_key: Optional[str] = Header(None),
        authorization: Optional[str] = Header(None),
    ):
        _verify_key(x_api_key, authorization)
        units = await db.units.find({}, {"_id": 0}).sort("nama", 1).to_list(1000)
        return {"data": [build_dms_unit_payload(u) for u in units]}

    @router.get("/users")
    async def export_users_for_dms(
        x_api_key: Optional[str] = Header(None),
        authorization: Optional[str] = Header(None),
    ):
        _verify_key(x_api_key, authorization)
        users = await db.users.find(
            {},
            {
                "_id": 0,
                "password_hash": 0,
                "totp_secret": 0,
                "totp_pending_secret": 0,
                "totp_backup_codes": 0,
            },
        ).to_list(2000)
        employees = await db.employees.find({}, {"_id": 0}).to_list(5000)
        emp_by_id = {e.get("id"): e for e in employees if e.get("id")}
        emp_by_email = {
            (e.get("email") or "").lower(): e for e in employees if e.get("email")
        }

        payload: List[Dict[str, Any]] = []
        for u in users:
            emp = emp_by_id.get(u.get("employee_id")) or emp_by_email.get(
                (u.get("email") or "").lower()
            )
            payload.append(build_dms_user_payload(u, emp))
        return {"data": payload}

    @router.post("/push-all")
    async def push_all_to_dms(
        x_api_key: Optional[str] = Header(None),
        authorization: Optional[str] = Header(None),
    ):
        _verify_key(x_api_key, authorization)
        units_res = await export_units_for_dms(x_api_key, authorization)
        users_res = await export_users_for_dms(x_api_key, authorization)
        await _send_webhook(
            "batch.sync",
            {"units": units_res["data"], "users": users_res["data"]},
        )
        return {
            "ok": True,
            "units_count": len(units_res["data"]),
            "users_count": len(users_res["data"]),
        }

    return router
