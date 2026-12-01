"""HR Management System - Data Guru & Pegawai
FastAPI backend with Emergent Google Auth, RBAC, Employees CRUD, Photo Upload, Export.
REMINDER: DO NOT HARDCODE THE URL, OR ADD ANY FALLBACKS OR REDIRECT URLS, THIS BREAKS THE AUTH
"""
from fastapi import FastAPI, APIRouter, HTTPException, Depends, Request, Response, UploadFile, File, Header, Query, BackgroundTasks
from fastapi.responses import StreamingResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
import os
import io
import csv
import re
import uuid
import secrets
import bcrypt
import ipaddress
import logging
import asyncio
import requests
import httpx
import mimetypes
from html import escape
from html.parser import HTMLParser
from urllib.parse import urlparse
from pathlib import Path
from pydantic import BaseModel, Field
from typing import List, Optional, Literal
from datetime import datetime, timezone, timedelta

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

mongo_url = os.environ.get('MONGO_URL', 'mongodb://localhost:27017')
db_name = os.environ.get('DB_NAME', 'hrms_db')
client = AsyncIOMotorClient(mongo_url)
db = client[db_name]

APP_NAME = os.environ.get('APP_NAME', 'hrms')
EMERGENT_LLM_KEY = os.environ.get('EMERGENT_LLM_KEY')
STORAGE_MODE = os.environ.get('STORAGE_MODE', 'emergent' if EMERGENT_LLM_KEY else 'local')
LOCAL_STORAGE_DIR = Path(os.environ.get('LOCAL_STORAGE_DIR', ROOT_DIR / 'uploads'))
STORAGE_URL = "https://integrations.emergentagent.com/objstore/api/v1/storage"
AUTH_SESSION_URL = "https://demobackend.emergentagent.com/auth/v1/env/oauth/session-data"

ADMIN_EMAIL = os.environ.get('ADMIN_EMAIL', 'admin@hrms.local')
ADMIN_PASSWORD = os.environ.get('ADMIN_PASSWORD', 'Admin@123')
ADMIN_NAME = os.environ.get('ADMIN_NAME', 'Administrator')
FINGERSPOT_API_KEY = os.environ.get('FINGERSPOT_API_KEY', '').strip()

storage_key = None
logger = logging.getLogger(__name__)
logging.basicConfig(level=logging.INFO)

# Email (Emergent Resend)
EMAIL_BASE_URL = "https://integrations.emergentagent.com"
EMAIL_KEY = os.environ.get("EMERGENT_EMAIL_KEY")
EMAIL_FROM_NAME = os.environ.get("EMAIL_FROM_NAME", "HRMS Institusi")

# ---------- Email guardrails ----------
_SHORTENERS = ("bit.ly", "tinyurl.com", "t.co", "is.gd", "cutt.ly", "goo.gl", "rebrand.ly")
_CRED_ASK = ("reply with your password", "reply with the code", "send your password", "cvv",
             "send us your password", "enter your password below", "confirm your card number",
             "your full card number", "seed phrase", "recovery phrase", "verify your card",
             "social security number", "confirm your bank details")
_HOSTISH = re.compile(r"\b(?:https?://)?((?:[a-z0-9-]+\.)+[a-z]{2,})", re.I)


def _host_ok(host: str) -> bool:
    if not host or "xn--" in host:
        return False
    try:
        ipaddress.ip_address(host)
        return False
    except ValueError:
        pass
    return not any(host == s or host.endswith("." + s) for s in _SHORTENERS)


def _same_site(shown: str, real: str) -> bool:
    return shown == real or real.endswith("." + shown) or shown.endswith("." + real)


class _EmailScan(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tags, self.urls, self.anchors = set(), [], []
        self._href, self._text = None, []

    def handle_starttag(self, tag, attrs):
        self.tags.add(tag.lower())
        self.urls += [v for k, v in attrs if k.lower() in ("href", "src") and v]
        if tag.lower() == "a":
            self._href = dict((k.lower(), v) for k, v in attrs).get("href")
            self._text = []

    def handle_data(self, data):
        if self._href is not None:
            self._text.append(data)

    def handle_endtag(self, tag):
        if tag.lower() == "a" and self._href is not None:
            self.anchors.append((self._href, "".join(self._text)))
            self._href, self._text = None, []


def _assert_safe_email(subject: str, html: str) -> None:
    scan = _EmailScan(); scan.feed(html)
    if scan.tags & {"form", "input", "textarea", "select"}:
        raise ValueError("No forms or input fields in email (G2)")
    body = f"{subject}\n{html}".lower()
    for p in _CRED_ASK:
        if p in body:
            raise ValueError(f"Email asks the recipient for credentials: {p!r} (G2)")
    for url in scan.urls:
        low = url.strip().lower()
        if low.startswith(("mailto:", "tel:", "cid:", "#")):
            continue
        if not low.startswith("https://"):
            raise ValueError(f"Email links/assets must be absolute https: {url!r} (G3)")
        host = urlparse(low).hostname or ""
        if not _host_ok(host) or urlparse(low).username is not None:
            raise ValueError(f"Shortened, numeric-host or credential-bearing URL: {url!r} (G3)")
    for href, text in scan.anchors:
        real = urlparse(href.strip().lower()).hostname or ""
        if not real:
            continue
        for m in _HOSTISH.finditer(text):
            if not _same_site(m.group(1).lower(), real):
                raise ValueError(f"Anchor text {m.group(1)!r} ≠ real link host {real!r} (G3)")


async def send_email(*, to: str, subject: str, html: str) -> Optional[str]:
    if not EMAIL_KEY:
        logger.warning("EMERGENT_EMAIL_KEY not configured — skipping email send")
        return None
    _assert_safe_email(subject, html)
    payload = {"to": [to], "subject": subject, "html": html, "from_name": EMAIL_FROM_NAME}
    try:
        async with httpx.AsyncClient(timeout=30) as c:
            resp = await c.post(f"{EMAIL_BASE_URL}/api/v1/email/send",
                                 headers={"X-Email-Key": EMAIL_KEY}, json=payload)
        resp.raise_for_status()
        return resp.json().get("id")
    except Exception as e:
        logger.error(f"Email send failed: {e}")
        return None


# ---------- PPh21 Progressive Tax (Indonesia) ----------
PTKP_TK0 = 54_000_000  # single, no dependents (annual)

def compute_pph21_monthly(gross_monthly: float, ptkp: float = PTKP_TK0) -> float:
    """Compute monthly PPh21 using progressive annual rates (Indonesia 2024)."""
    annual = gross_monthly * 12
    taxable = max(0, annual - ptkp)
    brackets = [
        (60_000_000, 0.05),
        (250_000_000, 0.15),
        (500_000_000, 0.25),
        (5_000_000_000, 0.30),
        (float("inf"), 0.35),
    ]
    tax = 0.0
    prev = 0
    for cap, rate in brackets:
        if taxable <= 0:
            break
        chunk = min(taxable, cap - prev)
        tax += chunk * rate
        taxable -= chunk
        prev = cap
    return round(tax / 12, 2)

app = FastAPI(title="HRMS Guru & Pegawai")
api_router = APIRouter(prefix="/api")


# ---------- Storage helpers ----------
def init_storage():
    global storage_key
    if STORAGE_MODE == "local" or not EMERGENT_LLM_KEY:
        LOCAL_STORAGE_DIR.mkdir(parents=True, exist_ok=True)
        return "local"
    if storage_key:
        return storage_key
    resp = requests.post(f"{STORAGE_URL}/init", json={"emergent_key": EMERGENT_LLM_KEY}, timeout=30)
    resp.raise_for_status()
    storage_key = resp.json()["storage_key"]
    return storage_key


def put_object(path: str, data: bytes, content_type: str) -> dict:
    if STORAGE_MODE == "local" or not EMERGENT_LLM_KEY:
        clean_path = path.lstrip("/\\")
        target_file = LOCAL_STORAGE_DIR / clean_path
        target_file.parent.mkdir(parents=True, exist_ok=True)
        target_file.write_bytes(data)
        return {"path": path, "size": len(data), "content_type": content_type}

    key = init_storage()
    resp = requests.put(
        f"{STORAGE_URL}/objects/{path}",
        headers={"X-Storage-Key": key, "Content-Type": content_type},
        data=data, timeout=120
    )
    resp.raise_for_status()
    return resp.json()


def get_object(path: str):
    if STORAGE_MODE == "local" or not EMERGENT_LLM_KEY:
        clean_path = path.lstrip("/\\")
        target_file = LOCAL_STORAGE_DIR / clean_path
        if not target_file.exists() or not target_file.is_file():
            raise FileNotFoundError(f"Object not found: {path}")
        data = target_file.read_bytes()
        guessed_type, _ = mimetypes.guess_type(target_file.name)
        return data, (guessed_type or "application/octet-stream")

    key = init_storage()
    resp = requests.get(
        f"{STORAGE_URL}/objects/{path}",
        headers={"X-Storage-Key": key}, timeout=60
    )
    resp.raise_for_status()
    return resp.content, resp.headers.get("Content-Type", "application/octet-stream")


# ---------- Models ----------
class FamilyMember(BaseModel):
    hubungan: str  # Suami/Istri/Anak/Ayah/Ibu
    nama: str
    tanggal_lahir: Optional[str] = None
    pekerjaan: Optional[str] = None


class Education(BaseModel):
    jenjang: str  # SD/SMP/SMA/D3/S1/S2/S3
    nama_institusi: str
    jurusan: Optional[str] = None
    tahun_masuk: Optional[str] = None
    tahun_lulus: Optional[str] = None


class Career(BaseModel):
    jabatan: str
    instansi: str
    tahun_mulai: Optional[str] = None
    tahun_selesai: Optional[str] = None
    deskripsi: Optional[str] = None


class Training(BaseModel):
    nama_pelatihan: str
    penyelenggara: Optional[str] = None
    tahun: Optional[str] = None
    durasi: Optional[str] = None
    sertifikat: Optional[str] = None


class EmployeeBase(BaseModel):
    nip: str
    nama: str
    gender: Literal["L", "P"]
    tempat_lahir: Optional[str] = ""
    tanggal_lahir: Optional[str] = ""
    agama: Optional[str] = ""
    alamat: Optional[str] = ""
    no_hp: Optional[str] = ""
    email: Optional[str] = ""
    status_pernikahan: Optional[str] = ""
    jabatan: str
    unit: str
    status_kepegawaian: Optional[str] = ""
    tanggal_masuk: Optional[str] = ""
    foto_path: Optional[str] = ""
    atasan_langsung: Optional[str] = ""
    penilai_tier2: Optional[str] = ""  # evaluator Tier 2 (ditentukan Kabid SDM); kosong = atasan tidak langsung
    kuota_cuti_tahunan: int = 12  # jatah cuti tahunan dalam hari
    pin_presensi: Optional[str] = ""
    status_aktif: Optional[str] = "aktif"  # "aktif" | "resign"
    tanggal_resign: Optional[str] = ""
    alasan_resign: Optional[str] = ""
    keterangan_resign: Optional[str] = ""
    keluarga: List[FamilyMember] = []
    pendidikan: List[Education] = []
    karir: List[Career] = []
    pelatihan: List[Training] = []
    gaji_template: Optional[dict] = None
    custom_fields: dict = {}


class Employee(EmployeeBase):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class UserOut(BaseModel):
    user_id: str
    email: str
    name: str
    picture: Optional[str] = ""
    role: Literal["admin", "viewer", "keuangan", "pegawai", "kabid_sdm", "kabid_keuangan"]
    employee_id: Optional[str] = ""


class GajiTemplate(BaseModel):
    gaji_pokok: float = 0
    tunjangan_tetap: float = 0
    pendapatan_lain: List["KomponenGaji"] = []
    potongan: List["KomponenGaji"] = []


class KomponenGaji(BaseModel):
    nama: str
    jumlah: float = 0


class GajiBase(BaseModel):
    pegawai_id: str
    bulan: int  # 1-12
    tahun: int
    gaji_pokok: float = 0
    tunjangan_tetap: float = 0  # Tunjangan tetap (jabatan/keluarga/dsb)
    transport_harian: float = 0
    tarif_jam: float = 0
    pendapatan_lain: List[KomponenGaji] = []  # dynamic (tunjangan transport, honor, dll)
    potongan: List[KomponenGaji] = []  # dynamic (BPJS, PPh21, koperasi, pinjaman)
    catatan: Optional[str] = ""


class Gaji(GajiBase):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    total_pendapatan: float = 0
    total_potongan: float = 0
    gaji_bersih: float = 0
    status: Literal["draft", "approved"] = "draft"
    approved_by: Optional[str] = ""
    approved_at: Optional[str] = ""
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    created_by: Optional[str] = ""


# ---------- Auth helpers ----------
async def current_user(request: Request, authorization: Optional[str] = Header(None)) -> UserOut:
    token = request.cookies.get("session_token")
    if not token and authorization and authorization.startswith("Bearer "):
        token = authorization.split(" ", 1)[1]
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated")

    session = await db.user_sessions.find_one({"session_token": token}, {"_id": 0})
    if not session:
        raise HTTPException(status_code=401, detail="Invalid session")

    expires_at = session.get("expires_at")
    if isinstance(expires_at, str):
        expires_at = datetime.fromisoformat(expires_at)
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at < datetime.now(timezone.utc):
        raise HTTPException(status_code=401, detail="Session expired")

    user_doc = await db.users.find_one({"user_id": session["user_id"]}, {"_id": 0})
    if not user_doc:
        raise HTTPException(status_code=401, detail="User not found")
    return UserOut(**user_doc)


async def require_admin(user: UserOut = Depends(current_user)) -> UserOut:
    # Kabid SDM is a super admin with the same access as admin
    if user.role not in ("admin", "kabid_sdm"):
        raise HTTPException(status_code=403, detail="Admin access required")
    return user


async def require_finance(user: UserOut = Depends(current_user)) -> UserOut:
    # Admin SDM no longer has access to salary; Kabid SDM (super admin) does
    if user.role not in ("keuangan", "kabid_sdm"):
        raise HTTPException(status_code=403, detail="Finance access required")
    return user


async def require_approver(user: UserOut = Depends(current_user)) -> UserOut:
    if user.role not in ("admin", "kabid_sdm"):
        raise HTTPException(status_code=403, detail="Approver access required (Admin/Kabid SDM)")
    return user


HR_ROLES = ("admin", "kabid_sdm")
# Admin removed: Admin SDM cannot see other employees' salary (only own slip)
GAJI_ROLES = ("keuangan", "kabid_keuangan", "kabid_sdm")
GAJI_APPROVER_ROLES = ("kabid_keuangan", "kabid_sdm")


async def require_gaji_approver(user: UserOut = Depends(current_user)) -> UserOut:
    if user.role not in GAJI_APPROVER_ROLES:
        raise HTTPException(status_code=403, detail="Hanya Kabid Keuangan/Kabid SDM yang dapat menyetujui gaji")
    return user


async def require_superadmin(user: UserOut = Depends(current_user)) -> UserOut:
    # Super Admin only (Kabid SDM): kelola Pengguna & Data Master. Admin SDM tidak boleh.
    if user.role != "kabid_sdm":
        raise HTTPException(status_code=403, detail="Hanya Kabid SDM (Super Admin) yang berhak")
    return user


# ---------- Auth endpoints ----------
def is_request_secure(request: Request) -> bool:
    cookie_sec = os.environ.get("COOKIE_SECURE", "").strip().lower()
    if cookie_sec in ("1", "true", "yes"):
        return True
    if cookie_sec in ("0", "false", "no"):
        return False
    proto = request.headers.get("x-forwarded-proto", "").lower()
    return proto == "https" or request.url.scheme == "https"


@api_router.post("/auth/session")
async def create_session(request: Request, response: Response):
    body = await request.json()
    session_id = body.get("session_id")
    if not session_id:
        raise HTTPException(status_code=400, detail="session_id required")

    resp = requests.get(AUTH_SESSION_URL, headers={"X-Session-ID": session_id}, timeout=15)
    if resp.status_code != 200:
        raise HTTPException(status_code=401, detail="Invalid session_id")
    data = resp.json()
    email = data["email"]

    existing = await db.users.find_one({"email": email}, {"_id": 0})
    if existing:
        user_id = existing["user_id"]
        await db.users.update_one(
            {"user_id": user_id},
            {"$set": {"name": data.get("name", ""), "picture": data.get("picture", "")}}
        )
        role = existing.get("role", "viewer")
    else:
        user_id = f"user_{uuid.uuid4().hex[:12]}"
        count = await db.users.count_documents({})
        # Auto-link to employee by email → pegawai role
        emp = await db.employees.find_one({"email": email}, {"_id": 0})
        if count == 0:
            role = "admin"
            employee_id = ""
        elif emp:
            role = "pegawai"
            employee_id = emp["id"]
        else:
            role = "viewer"
            employee_id = ""
        await db.users.insert_one({
            "user_id": user_id,
            "email": email,
            "name": data.get("name", ""),
            "picture": data.get("picture", ""),
            "role": role,
            "employee_id": employee_id,
            "created_at": datetime.now(timezone.utc).isoformat(),
        })

    session_token = data["session_token"]
    expires_at = datetime.now(timezone.utc) + timedelta(days=7)
    await db.user_sessions.insert_one({
        "user_id": user_id,
        "session_token": session_token,
        "expires_at": expires_at.isoformat(),
        "created_at": datetime.now(timezone.utc).isoformat(),
    })

    response.set_cookie(
        key="session_token", value=session_token,
        max_age=7 * 24 * 3600, httponly=True, secure=is_request_secure(request), samesite="lax", path="/"
    )
    user_doc = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    return user_doc


@api_router.get("/auth/me", response_model=UserOut)
async def me(user: UserOut = Depends(current_user)):
    return user


@api_router.post("/auth/logout")
async def logout(request: Request, response: Response):
    token = request.cookies.get("session_token")
    if token:
        await db.user_sessions.delete_one({"session_token": token})
    response.delete_cookie("session_token", path="/")
    return {"ok": True}


@api_router.post("/auth/login")
async def password_login(body: dict, request: Request, response: Response):
    email = (body.get("email") or "").strip().lower()
    password = body.get("password") or ""
    ip = request.headers.get("x-forwarded-for", request.client.host if request.client else "").split(",")[0].strip()
    ident = f"{ip}:{email}"
    now = datetime.now(timezone.utc)
    att = await db.login_attempts.find_one({"identifier": ident}, {"_id": 0})
    if att and att.get("count", 0) >= 5 and att.get("locked_until") and datetime.fromisoformat(att["locked_until"]) > now:
        raise HTTPException(status_code=429, detail="Terlalu banyak percobaan. Coba lagi 15 menit lagi.")
    u = await db.users.find_one({"email": email}, {"_id": 0})
    if not u or not u.get("password_hash") or not bcrypt.checkpw(password.encode(), u["password_hash"].encode()):
        cnt = (att or {}).get("count", 0) + 1
        await db.login_attempts.update_one({"identifier": ident}, {"$set": {
            "count": cnt, "locked_until": (now + timedelta(minutes=15)).isoformat() if cnt >= 5 else ""}}, upsert=True)
        raise HTTPException(status_code=401, detail="Email atau kata sandi salah")
    await db.login_attempts.delete_one({"identifier": ident})
    token = secrets.token_urlsafe(32)
    await db.user_sessions.insert_one({
        "user_id": u["user_id"], "session_token": token,
        "expires_at": (now + timedelta(days=7)).isoformat(), "created_at": now.isoformat(),
    })
    response.set_cookie(key="session_token", value=token, max_age=7 * 24 * 3600,
                        httponly=True, secure=is_request_secure(request), samesite="lax", path="/")
    u.pop("password_hash", None)
    return u


async def seed_initial_admin():
    if not ADMIN_EMAIL or not ADMIN_PASSWORD:
        return
    clean_email = ADMIN_EMAIL.strip().lower()
    existing = await db.users.find_one({"email": clean_email})
    if not existing:
        admin_user_id = f"user_{uuid.uuid4().hex[:12]}"
        await db.users.insert_one({
            "user_id": admin_user_id,
            "email": clean_email,
            "name": ADMIN_NAME,
            "picture": "",
            "role": "kabid_sdm",  # Super Admin with full master, payroll, and employee access
            "employee_id": "",
            "is_demo": False,
            "password_hash": bcrypt.hashpw(ADMIN_PASSWORD.encode(), bcrypt.gensalt()).decode(),
            "created_at": datetime.now(timezone.utc).isoformat(),
        })
        logger.info(f"Super Admin initialized: {clean_email}")
    else:
        updates = {}
        if existing.get("role") != "kabid_sdm":
            updates["role"] = "kabid_sdm"
        if not existing.get("password_hash") or os.environ.get("RESET_ADMIN_PASSWORD", "").lower() in ("1", "true", "yes"):
            updates["password_hash"] = bcrypt.hashpw(ADMIN_PASSWORD.encode(), bcrypt.gensalt()).decode()
        if updates:
            await db.users.update_one({"email": clean_email}, {"$set": updates})
            logger.info(f"Super Admin synced: {clean_email}")


# Demo accounts per role: (email, name, role, employee name to link)
DEMO_ACCOUNTS = [
    ("admin.demo@hrms.demo", "Demo Admin", "admin", None),
    ("kabid.demo@hrms.demo", "Demo Kabid SDM", "kabid_sdm", None),
    ("keuangan.demo@hrms.demo", "Demo Keuangan", "keuangan", None),
    ("viewer.demo@hrms.demo", "Demo Viewer", "viewer", None),
    ("kabidkeu.demo@hrms.demo", "Demo Kabid Keuangan", "kabid_keuangan", None),
    ("atasan.demo@hrms.demo", "Demo Atasan (Siti Nurhaliza)", "pegawai", "Siti Nurhaliza"),
    ("pegawai.demo@hrms.demo", "Demo Pegawai (Dewi Lestari)", "pegawai", "Dewi Lestari"),
]


async def seed_demo_accounts():
    pwd = os.environ.get("DEMO_PASSWORD")
    if not pwd:
        return
    for email, name, role, emp_name in DEMO_ACCOUNTS:
        if await db.users.find_one({"email": email}):
            continue
        emp = await db.employees.find_one({"nama": emp_name}, {"_id": 0}) if emp_name else None
        await db.users.insert_one({
            "user_id": f"user_{uuid.uuid4().hex[:12]}", "email": email, "name": name, "picture": "",
            "role": role, "employee_id": emp["id"] if emp else "", "is_demo": True,
            "password_hash": bcrypt.hashpw(pwd.encode(), bcrypt.gensalt()).decode(),
            "created_at": datetime.now(timezone.utc).isoformat(),
        })
    # Demo org structure: Dewi, Doni, Maya report to Siti (only if unset)
    siti = await db.employees.find_one({"nama": "Siti Nurhaliza"}, {"_id": 0})
    if siti:
        await db.employees.update_many(
            {"nama": {"$in": ["Dewi Lestari", "Doni Kurniawan", "Maya Anggraini"]},
             "$or": [{"atasan_langsung": ""}, {"atasan_langsung": {"$exists": False}}]},
            {"$set": {"atasan_langsung": siti["id"]}})


# ---------- Users (admin management) ----------
class UserCreate(BaseModel):
    name: str
    email: str
    password: str
    role: Literal["admin", "viewer", "keuangan", "pegawai", "kabid_sdm", "kabid_keuangan"] = "viewer"
    employee_id: Optional[str] = ""


@api_router.get("/users")
async def list_users(user: UserOut = Depends(require_superadmin)):
    users = await db.users.find({}, {"_id": 0, "password_hash": 0}).to_list(1000)
    return users


@api_router.post("/users")
async def create_user(body: UserCreate, user: UserOut = Depends(require_superadmin)):
    clean_email = body.email.strip().lower()
    if not clean_email or "@" not in clean_email:
        raise HTTPException(status_code=400, detail="Format email tidak valid")
    if len(body.password.strip()) < 6:
        raise HTTPException(status_code=400, detail="Kata sandi minimal 6 karakter")
    if not body.name.strip():
        raise HTTPException(status_code=400, detail="Nama lengkap pengguna wajib diisi")

    existing = await db.users.find_one({"email": clean_email})
    if existing:
        raise HTTPException(status_code=400, detail="Pengguna dengan email ini sudah terdaftar")

    if body.employee_id:
        emp = await db.employees.find_one({"id": body.employee_id}, {"_id": 0, "id": 1})
        if not emp:
            raise HTTPException(status_code=400, detail="Data pegawai yang ditautkan tidak ditemukan")

    user_id = f"user_{uuid.uuid4().hex[:12]}"
    pwd_hash = bcrypt.hashpw(body.password.strip().encode(), bcrypt.gensalt()).decode()
    new_user = {
        "user_id": user_id,
        "email": clean_email,
        "name": body.name.strip(),
        "picture": "",
        "role": body.role,
        "employee_id": body.employee_id or "",
        "password_hash": pwd_hash,
        "created_at": datetime.now(timezone.utc).isoformat()
    }
    await db.users.insert_one(new_user)
    new_user.pop("password_hash", None)
    new_user.pop("_id", None)
    return new_user


@api_router.delete("/users/{user_id}")
async def delete_user(user_id: str, user: UserOut = Depends(require_superadmin)):
    if user.user_id == user_id:
        raise HTTPException(status_code=400, detail="Anda tidak dapat menghapus akun Anda sendiri yang sedang aktif")

    target = await db.users.find_one({"user_id": user_id})
    if not target:
        raise HTTPException(status_code=404, detail="Pengguna tidak ditemukan")

    if target.get("email") == ADMIN_EMAIL.strip().lower():
        raise HTTPException(status_code=400, detail="Akun administrator utama sistem tidak dapat dihapus")

    await db.users.delete_one({"user_id": user_id})
    await db.user_sessions.delete_many({"user_id": user_id})
    return {"ok": True, "user_id": user_id}


@api_router.patch("/users/{user_id}/password")
async def reset_user_password(user_id: str, body: dict, user: UserOut = Depends(require_superadmin)):
    new_pwd = (body.get("password") or "").strip()
    if len(new_pwd) < 6:
        raise HTTPException(status_code=400, detail="Kata sandi baru minimal 6 karakter")

    target = await db.users.find_one({"user_id": user_id})
    if not target:
        raise HTTPException(status_code=404, detail="Pengguna tidak ditemukan")

    pwd_hash = bcrypt.hashpw(new_pwd.encode(), bcrypt.gensalt()).decode()
    await db.users.update_one({"user_id": user_id}, {"$set": {"password_hash": pwd_hash}})
    return {"ok": True}


@api_router.patch("/users/{user_id}")
async def update_user_profile(user_id: str, body: dict, user: UserOut = Depends(require_superadmin)):
    """Update user's email (login username) and display name."""
    target = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    if not target:
        raise HTTPException(status_code=404, detail="Pengguna tidak ditemukan")

    clean_email = (body.get("email") if "email" in body else target.get("email", "")).strip().lower()
    clean_name = (body.get("name") if "name" in body else target.get("name", "")).strip()

    if not clean_email or "@" not in clean_email:
        raise HTTPException(status_code=400, detail="Format email tidak valid")
    if not clean_name:
        raise HTTPException(status_code=400, detail="Nama lengkap pengguna wajib diisi")

    conflict = await db.users.find_one({"email": clean_email, "user_id": {"$ne": user_id}})
    if conflict:
        raise HTTPException(status_code=400, detail="Email ini sudah digunakan oleh akun pengguna lain")

    await db.users.update_one(
        {"user_id": user_id},
        {"$set": {"email": clean_email, "name": clean_name}}
    )
    updated = await db.users.find_one({"user_id": user_id}, {"_id": 0, "password_hash": 0})
    return updated


@api_router.patch("/users/{user_id}/role")
async def update_role(user_id: str, body: dict, user: UserOut = Depends(require_superadmin)):
    role = body.get("role")
    if role not in ("admin", "viewer", "keuangan", "pegawai", "kabid_sdm", "kabid_keuangan"):
        raise HTTPException(status_code=400, detail="Invalid role")
    employee_id = body.get("employee_id", "")
    await db.users.update_one({"user_id": user_id}, {"$set": {"role": role, "employee_id": employee_id}})
    return {"ok": True}


# ---------- Employees ----------
class ResignRequest(BaseModel):
    tanggal_resign: str
    alasan_resign: str
    keterangan_resign: Optional[str] = ""


@api_router.get("/employees")
async def list_employees(user: UserOut = Depends(current_user), status_aktif: Optional[str] = Query(None)):
    q = {}
    if status_aktif:
        if status_aktif == "aktif":
            q["$or"] = [{"status_aktif": "aktif"}, {"status_aktif": {"$exists": False}}, {"status_aktif": ""}]
        elif status_aktif == "resign":
            q["status_aktif"] = "resign"

    if user.role == "pegawai":
        own = await db.employees.find({"id": user.employee_id or "-"}, {"_id": 0}).to_list(1)
        subs = await db.employees.find({"atasan_langsung": user.employee_id or "-", **q},
            {"_id": 0, "id": 1, "nama": 1, "jabatan": 1, "unit": 1, "atasan_langsung": 1, "status_aktif": 1, "status_kepegawaian": 1}).sort("nama", 1).to_list(500)
        for d in own:
            d.pop("gaji_template", None)
            if not d.get("status_aktif"):
                d["status_aktif"] = "aktif"
        for d in subs:
            if not d.get("status_aktif"):
                d["status_aktif"] = "aktif"
        return own + subs

    docs = await db.employees.find(q, {"_id": 0}).sort("nama", 1).to_list(2000)
    for d in docs:
        if not d.get("status_aktif"):
            d["status_aktif"] = "aktif"
        if user.role not in GAJI_ROLES:
            d.pop("gaji_template", None)
        if user.role == "viewer":
            # Projection for viewer: hide sensitive financial and personal family data
            d.pop("keluarga", None)
            d.pop("gaji_template", None)
    return docs


def _only_self(user: UserOut, emp_id: str):
    if user.role == "pegawai" and user.employee_id != emp_id:
        raise HTTPException(status_code=403, detail="Pegawai hanya dapat melihat data dirinya sendiri")


@api_router.get("/employees/{emp_id}")
async def get_employee(emp_id: str, user: UserOut = Depends(current_user)):
    _only_self(user, emp_id)
    doc = await db.employees.find_one({"id": emp_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Not found")
    if not doc.get("status_aktif"):
        doc["status_aktif"] = "aktif"
    if user.role not in GAJI_ROLES:
        doc.pop("gaji_template", None)
    if user.role == "viewer":
        doc.pop("keluarga", None)
        doc.pop("gaji_template", None)
    return doc


@api_router.post("/employees/{emp_id}/resign")
async def resign_employee(emp_id: str, body: ResignRequest, user: UserOut = Depends(require_admin)):
    emp = await db.employees.find_one({"id": emp_id})
    if not emp:
        raise HTTPException(status_code=404, detail="Pegawai tidak ditemukan")
    if not body.tanggal_resign.strip():
        raise HTTPException(status_code=400, detail="Tanggal efektif resign wajib diisi")
    if not body.alasan_resign.strip():
        raise HTTPException(status_code=400, detail="Alasan resign wajib dipilih/diisi")

    await db.employees.update_one(
        {"id": emp_id},
        {"$set": {
            "status_aktif": "resign",
            "tanggal_resign": body.tanggal_resign.strip(),
            "alasan_resign": body.alasan_resign.strip(),
            "keterangan_resign": (body.keterangan_resign or "").strip(),
            "updated_at": datetime.now(timezone.utc).isoformat()
        }}
    )
    return {"ok": True, "id": emp_id, "status_aktif": "resign"}


@api_router.post("/employees/{emp_id}/activate")
async def activate_employee(emp_id: str, user: UserOut = Depends(require_admin)):
    emp = await db.employees.find_one({"id": emp_id})
    if not emp:
        raise HTTPException(status_code=404, detail="Pegawai tidak ditemukan")

    await db.employees.update_one(
        {"id": emp_id},
        {"$set": {
            "status_aktif": "aktif",
            "tanggal_resign": "",
            "alasan_resign": "",
            "keterangan_resign": "",
            "updated_at": datetime.now(timezone.utc).isoformat()
        }}
    )
    return {"ok": True, "id": emp_id, "status_aktif": "aktif"}


@api_router.post("/employees")
async def create_employee(body: EmployeeBase, user: UserOut = Depends(require_admin)):
    emp = Employee(**body.model_dump())
    doc = emp.model_dump()
    await db.employees.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api_router.put("/employees/{emp_id}")
async def update_employee(emp_id: str, body: EmployeeBase, user: UserOut = Depends(require_admin)):
    existing = await db.employees.find_one({"id": emp_id}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Not found")
    update = body.model_dump()
    update.pop("gaji_template", None)  # salary template managed only via /employees/{id}/template
    if update.get("penilai_tier2"):
        if update["penilai_tier2"] == emp_id:
            raise HTTPException(status_code=400, detail="Pegawai tidak boleh menjadi penilai Tier 2 dirinya sendiri")
        if not await db.employees.find_one({"id": update["penilai_tier2"]}, {"_id": 0, "id": 1}):
            raise HTTPException(status_code=400, detail="Penilai Tier 2 tidak ditemukan")
    cur, seen = update.get("atasan_langsung"), set()
    while cur and cur not in seen:
        if cur == emp_id:
            raise HTTPException(status_code=400, detail="Struktur atasan melingkar: pegawai tidak boleh menjadi atasan dari atasannya sendiri")
        seen.add(cur)
        boss = await db.employees.find_one({"id": cur}, {"_id": 0, "atasan_langsung": 1})
        cur = (boss or {}).get("atasan_langsung")
    update["updated_at"] = datetime.now(timezone.utc).isoformat()
    await db.employees.update_one({"id": emp_id}, {"$set": update})
    result = {**existing, **update}
    if user.role not in GAJI_ROLES:
        result.pop("gaji_template", None)
    return result


@api_router.delete("/employees/{emp_id}")
async def delete_employee(emp_id: str, user: UserOut = Depends(require_admin)):
    res = await db.employees.delete_one({"id": emp_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    return {"ok": True}


@api_router.post("/employees/bulk-status")
async def bulk_update_status(body: dict, user: UserOut = Depends(require_admin)):
    """Change employment status for many employees at once (PTY/PTTY/PKWT/CAPEG/Freelance)."""
    ids = body.get("ids") or []
    status = (body.get("status_kepegawaian") or "").strip()
    if not ids:
        raise HTTPException(status_code=400, detail="Tidak ada pegawai dipilih")
    if status not in STATUS_CODES:
        raise HTTPException(status_code=400, detail="Status harus salah satu: PTY, PTTY, PKWT, CAPEG, Freelance")
    res = await db.employees.update_many(
        {"id": {"$in": ids}},
        {"$set": {"status_kepegawaian": status, "updated_at": datetime.now(timezone.utc).isoformat()}})
    return {"ok": True, "updated": res.modified_count, "status_kepegawaian": status}


# ---------- Photo upload ----------
@api_router.post("/employees/{emp_id}/photo")
async def upload_photo(emp_id: str, file: UploadFile = File(...), user: UserOut = Depends(require_admin)):
    existing = await db.employees.find_one({"id": emp_id}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Employee not found")
    ext = (file.filename or "img").rsplit(".", 1)[-1].lower() if "." in (file.filename or "") else "jpg"
    if ext not in ("jpg", "jpeg", "png", "webp"):
        raise HTTPException(status_code=400, detail="Only JPG/PNG/WEBP allowed")
    path = f"{APP_NAME}/employees/{emp_id}/{uuid.uuid4().hex}.{ext}"
    data = await file.read()
    result = put_object(path, data, file.content_type or f"image/{ext}")
    await db.employees.update_one({"id": emp_id}, {"$set": {"foto_path": result["path"]}})
    return {"foto_path": result["path"]}


@api_router.get("/files/{path:path}")
async def get_file(path: str, request: Request, auth: Optional[str] = Query(None),
                    authorization: Optional[str] = Header(None)):
    # Auth check (cookie or token in ?auth= for <img>)
    token = request.cookies.get("session_token") or auth
    if not token and authorization and authorization.startswith("Bearer "):
        token = authorization.split(" ", 1)[1]
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    session = await db.user_sessions.find_one({"session_token": token}, {"_id": 0})
    if not session:
        raise HTTPException(status_code=401, detail="Invalid session")
    if session.get("expires_at"):
        try:
            if datetime.fromisoformat(session["expires_at"]) < datetime.now(timezone.utc):
                raise HTTPException(status_code=401, detail="Session expired")
        except (ValueError, TypeError):
            pass
    # Object-level authorization: only serve objects under this app's prefix,
    # reject path traversal, and never serve sensitive backup exports here.
    safe_prefix = f"{APP_NAME}/"
    if ".." in path or path.startswith("/") or not path.startswith(safe_prefix) or path.startswith(f"{APP_NAME}/backups/"):
        raise HTTPException(status_code=403, detail="Akses file tidak diizinkan")
    try:
        data, content_type = get_object(path)
        return Response(content=data, media_type=content_type)
    except (FileNotFoundError, requests.HTTPError):
        raise HTTPException(status_code=404, detail="File tidak ditemukan")


# ---------- Statistics ----------
@api_router.get("/stats/dashboard")
async def dashboard_stats(user: UserOut = Depends(current_user)):
    if user.role == "pegawai":
        raise HTTPException(status_code=403, detail="Tidak berhak")
    docs = await db.employees.find({}, {"_id": 0}).to_list(2000)
    total = len(docs)
    by_gender = {"L": 0, "P": 0}
    by_jabatan: dict = {}
    by_unit: dict = {}
    by_status: dict = {}
    for d in docs:
        by_gender[d.get("gender", "L")] = by_gender.get(d.get("gender", "L"), 0) + 1
        j = d.get("jabatan") or "-"
        u = d.get("unit") or "-"
        s = d.get("status_kepegawaian") or "-"
        by_jabatan[j] = by_jabatan.get(j, 0) + 1
        by_unit[u] = by_unit.get(u, 0) + 1
        by_status[s] = by_status.get(s, 0) + 1
    return {
        "total": total,
        "total_aktif": sum(1 for d in docs if d.get("status_aktif") != "resign"),
        "total_resign": sum(1 for d in docs if d.get("status_aktif") == "resign"),
        "gender": [{"name": "Laki-laki", "value": by_gender.get("L", 0)},
                   {"name": "Perempuan", "value": by_gender.get("P", 0)}],
        "jabatan": [{"name": k, "value": v} for k, v in sorted(by_jabatan.items(), key=lambda x: -x[1])],
        "unit": [{"name": k, "value": v} for k, v in sorted(by_unit.items(), key=lambda x: -x[1])],
        "status_kepegawaian": [{"name": k, "value": v} for k, v in by_status.items()],
    }


# ---------- Dashboard Rekap Widget (Current Month) ----------
@api_router.get("/stats/current-month-rekap")
async def current_month_rekap(user: UserOut = Depends(current_user)):
    if user.role == "pegawai":
        raise HTTPException(status_code=403, detail="Tidak berhak")
    now = datetime.now(timezone.utc)
    bulan, tahun = now.month, now.year
    docs = await db.gaji.find({"bulan": bulan, "tahun": tahun}, {"_id": 0}).to_list(5000)
    approved = sum(1 for d in docs if d.get("status") == "approved")
    return {
        "bulan": bulan, "tahun": tahun, "nama_bulan": BULAN_ID[bulan-1],
        "total_slip": len(docs),
        "approved": approved,
        "draft": len(docs) - approved,
        "total_pendapatan": sum(float(d.get("total_pendapatan", 0) or 0) for d in docs),
        "total_potongan": sum(float(d.get("total_potongan", 0) or 0) for d in docs),
        "total_bersih": sum(float(d.get("gaji_bersih", 0) or 0) for d in docs),
    }


# ---------- Master Data: Institution Settings ----------
DEFAULT_INSTITUTION_NAME = os.environ.get("INSTITUTION_NAME", "HRMS YPI Tunas Harapan Ilahi")
DEFAULT_BRAND_COLOR = os.environ.get("BRAND_COLOR", "#047857")

@api_router.get("/settings")
async def get_settings(user: UserOut = Depends(current_user)):
    s = await db.settings.find_one({"_id": "app"}) or {}
    s.pop("_id", None)
    return {
        "institution_name": s.get("institution_name", DEFAULT_INSTITUTION_NAME),
        "institution_subtitle": s.get("institution_subtitle", "Guru & Pegawai"),
        "logo_path": s.get("logo_path", ""),
        "brand_color": s.get("brand_color", DEFAULT_BRAND_COLOR),
        "login_bg_path": s.get("login_bg_path", ""),
        "custom_employee_fields": s.get("custom_employee_fields", []),
        "aspek_penilaian": s.get("aspek_penilaian") or DEFAULT_ASPEK,
        "jam_masuk_jabatan": s.get("jam_masuk_jabatan") or {},
        "qris_path": s.get("qris_path", ""),
    }


@api_router.get("/settings/public")
async def get_public_settings():
    s = await db.settings.find_one({"_id": "app"}) or {}
    return {
        "institution_name": s.get("institution_name", DEFAULT_INSTITUTION_NAME),
        "institution_subtitle": s.get("institution_subtitle", "Guru & Pegawai"),
        "logo_path": s.get("logo_path", ""),
        "brand_color": s.get("brand_color", DEFAULT_BRAND_COLOR),
        "login_bg_path": s.get("login_bg_path", ""),
    }


DEFAULT_ASPEK = ["Disiplin & Kehadiran", "Kualitas Kerja", "Tanggung Jawab", "Kerjasama Tim", "Inisiatif & Kreativitas"]
STATUS_CODES = ["PTY", "PTTY", "PKWT", "CAPEG", "Freelance"]
TATAP_MUKA = "Tunjangan Tatap Muka"


def _status_code(status: str) -> str:
    s = (status or "").upper()
    for c in ("PTTY", "PTY", "PKWT", "CAPEG", "FREELANCE"):
        if c in s:
            return "Freelance" if c == "FREELANCE" else c
    return ""


def _label_pokok(status: str) -> str:
    c = _status_code(status)
    return TATAP_MUKA if c == "PTTY" else ("Tunjangan Pokok" if c in ("PKWT", "Freelance") else "Gaji Pokok")


@api_router.put("/penilaian-aspek")
async def put_aspek(body: dict, user: UserOut = Depends(require_superadmin)):
    names = [str(n).strip() for n in (body.get("aspek") or []) if str(n).strip()]
    if not names or len(set(names)) != len(names):
        raise HTTPException(status_code=400, detail="Aspek wajib diisi dan tidak boleh duplikat")
    await db.settings.update_one({"_id": "app"}, {"$set": {"aspek_penilaian": names}}, upsert=True)
    return {"aspek_penilaian": names}


@api_router.put("/presensi-jam-masuk")
async def put_jam_masuk(body: dict, user: UserOut = Depends(require_approver)):
    out = {}
    for jab, raw in (body.get("jam_masuk_jabatan") or {}).items():
        v = str(raw or "").strip()
        if v:
            if not re.match(r"^\d{2}:\d{2}$", v):
                raise HTTPException(status_code=400, detail="Format jam harus HH:MM")
            out[str(jab).strip()] = v
    await db.settings.update_one({"_id": "app"}, {"$set": {"jam_masuk_jabatan": out}}, upsert=True)
    return {"jam_masuk_jabatan": out}


@api_router.put("/settings")
async def put_settings(body: dict, user: UserOut = Depends(require_superadmin)):
    allowed = ["institution_name", "institution_subtitle", "logo_path", "brand_color", "login_bg_path", "custom_employee_fields", "qris_path"]
    update = {k: body[k] for k in allowed if k in body}
    await db.settings.update_one({"_id": "app"}, {"$set": update}, upsert=True)
    return await get_settings(user)


@api_router.post("/settings/login-bg")
async def upload_login_bg(file: UploadFile = File(...), user: UserOut = Depends(require_superadmin)):
    ext = (file.filename or "jpg").rsplit(".", 1)[-1].lower() if "." in (file.filename or "") else "jpg"
    if ext not in ("jpg", "jpeg", "png", "webp"):
        raise HTTPException(status_code=400, detail="Hanya format JPG, JPEG, PNG, atau WebP yang diperbolehkan")
    path = f"{APP_NAME}/settings/login-bg-{uuid.uuid4().hex[:8]}.{ext}"
    data = await file.read()
    if len(data) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Ukuran foto maksimal 10 MB")
    result = put_object(path, data, file.content_type or f"image/{ext}")
    await db.settings.update_one({"_id": "app"}, {"$set": {"login_bg_path": result["path"]}}, upsert=True)
    return {"login_bg_path": result["path"]}


@api_router.delete("/settings/login-bg")
async def delete_login_bg(user: UserOut = Depends(require_superadmin)):
    await db.settings.update_one({"_id": "app"}, {"$set": {"login_bg_path": ""}}, upsert=True)
    return {"ok": True}


@api_router.post("/settings/logo")
async def upload_logo(file: UploadFile = File(...), user: UserOut = Depends(require_superadmin)):
    ext = (file.filename or "png").rsplit(".", 1)[-1].lower() if "." in (file.filename or "") else "png"
    if ext not in ("jpg", "jpeg", "png", "webp", "svg"):
        raise HTTPException(status_code=400, detail="Only JPG/PNG/WEBP/SVG allowed")
    path = f"{APP_NAME}/settings/logo-{uuid.uuid4().hex[:8]}.{ext}"
    data = await file.read()
    result = put_object(path, data, file.content_type or f"image/{ext}")
    await db.settings.update_one({"_id": "app"}, {"$set": {"logo_path": result["path"]}}, upsert=True)
    return {"logo_path": result["path"]}


@api_router.post("/settings/qris")
async def upload_qris(file: UploadFile = File(...), user: UserOut = Depends(require_superadmin)):
    ext = (file.filename or "png").rsplit(".", 1)[-1].lower() if "." in (file.filename or "") else "png"
    if ext not in ("jpg", "jpeg", "png", "webp"):
        raise HTTPException(status_code=400, detail="Only JPG/PNG/WEBP allowed")
    path = f"{APP_NAME}/settings/qris-{uuid.uuid4().hex[:8]}.{ext}"
    data = await file.read()
    result = put_object(path, data, file.content_type or f"image/{ext}")
    await db.settings.update_one({"_id": "app"}, {"$set": {"qris_path": result["path"]}}, upsert=True)
    return {"qris_path": result["path"]}


# ---------- Master Data: Units & Jabatans ----------
@api_router.get("/master/units")
async def list_units(user: UserOut = Depends(current_user)):
    docs = await db.units.find({}, {"_id": 0}).sort("nama", 1).to_list(500)
    return docs


@api_router.post("/master/units")
async def create_unit(body: dict, user: UserOut = Depends(require_superadmin)):
    nama = (body.get("nama") or "").strip()
    if not nama:
        raise HTTPException(status_code=400, detail="Nama unit wajib diisi")
    if await db.units.find_one({"nama": nama}):
        raise HTTPException(status_code=400, detail="Unit sudah ada")
    doc = {"id": str(uuid.uuid4()), "nama": nama, "keterangan": body.get("keterangan", ""),
            "created_at": datetime.now(timezone.utc).isoformat()}
    await db.units.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api_router.delete("/master/units/{unit_id}")
async def delete_unit(unit_id: str, user: UserOut = Depends(require_superadmin)):
    res = await db.units.delete_one({"id": unit_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Tidak ditemukan")
    return {"ok": True}


@api_router.get("/master/jabatans")
async def list_jabatans(user: UserOut = Depends(current_user)):
    return await db.jabatans.find({}, {"_id": 0}).sort("nama", 1).to_list(500)


@api_router.post("/master/jabatans")
async def create_jabatan(body: dict, user: UserOut = Depends(require_superadmin)):
    nama = (body.get("nama") or "").strip()
    if not nama:
        raise HTTPException(status_code=400, detail="Nama jabatan wajib diisi")
    if await db.jabatans.find_one({"nama": nama}):
        raise HTTPException(status_code=400, detail="Jabatan sudah ada")
    doc = {"id": str(uuid.uuid4()), "nama": nama, "keterangan": body.get("keterangan", ""),
            "created_at": datetime.now(timezone.utc).isoformat()}
    await db.jabatans.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api_router.delete("/master/jabatans/{jabatan_id}")
async def delete_jabatan(jabatan_id: str, user: UserOut = Depends(require_superadmin)):
    res = await db.jabatans.delete_one({"id": jabatan_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Tidak ditemukan")
    return {"ok": True}


# ---------- Export ----------
@api_router.get("/employees/export/csv")
async def export_csv(user: UserOut = Depends(current_user)):
    _only_self(user, "")
    docs = await db.employees.find({}, {"_id": 0}).sort("nama", 1).to_list(5000)
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["NIP", "Nama", "Gender", "Tempat Lahir", "Tanggal Lahir", "Agama",
                     "Alamat", "No HP", "Email", "Status Pernikahan", "Jabatan", "Unit",
                     "Status Kepegawaian", "Tanggal Masuk"])
    for d in docs:
        writer.writerow([d.get("nip"), d.get("nama"), d.get("gender"), d.get("tempat_lahir"),
                          d.get("tanggal_lahir"), d.get("agama"), d.get("alamat"),
                          d.get("no_hp"), d.get("email"), d.get("status_pernikahan"),
                          d.get("jabatan"), d.get("unit"), d.get("status_kepegawaian"),
                          d.get("tanggal_masuk")])
    out.seek(0)
    return StreamingResponse(iter([out.getvalue()]), media_type="text/csv",
                              headers={"Content-Disposition": "attachment; filename=pegawai.csv"})


@api_router.get("/employees/export/xlsx")
async def export_xlsx(user: UserOut = Depends(current_user)):
    from openpyxl import Workbook
    _only_self(user, "")
    docs = await db.employees.find({}, {"_id": 0}).sort("nama", 1).to_list(5000)
    wb = Workbook()
    ws = wb.active
    ws.title = "Pegawai"
    headers = ["NIP", "Nama", "Gender", "Tempat Lahir", "Tanggal Lahir", "Agama", "Alamat",
               "No HP", "Email", "Status Pernikahan", "Jabatan", "Unit", "Status Kepegawaian", "Tanggal Masuk"]
    ws.append(headers)
    for d in docs:
        ws.append([d.get("nip"), d.get("nama"), d.get("gender"), d.get("tempat_lahir"),
                    d.get("tanggal_lahir"), d.get("agama"), d.get("alamat"), d.get("no_hp"),
                    d.get("email"), d.get("status_pernikahan"), d.get("jabatan"), d.get("unit"),
                    d.get("status_kepegawaian"), d.get("tanggal_masuk")])
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                              headers={"Content-Disposition": "attachment; filename=pegawai.xlsx"})


# ---------- Gaji (Salary) ----------
def _normalize_gaji(g: dict) -> dict:
    """Migrate legacy flat fields → dynamic arrays. Idempotent."""
    if "tunjangan_tetap" not in g and "tunjangan_jabatan" in g:
        g["tunjangan_tetap"] = float(g.pop("tunjangan_jabatan", 0) or 0)
    if "pendapatan_lain" not in g or not isinstance(g.get("pendapatan_lain"), list):
        arr = []
        v = float(g.pop("tunjangan_lainnya", 0) or 0)
        if v:
            arr.append({"nama": "Tunjangan Lainnya", "jumlah": v})
        g["pendapatan_lain"] = arr
    if "potongan" not in g or not isinstance(g.get("potongan"), list) or (isinstance(g.get("potongan"), list) and g.get("potongan") and isinstance(g["potongan"][0], (int, float))):
        arr = []
        for k, label in [("potongan_bpjs", "BPJS"), ("potongan_pajak", "PPh21"), ("potongan_lainnya", "Potongan Lainnya")]:
            v = float(g.pop(k, 0) or 0)
            if v:
                arr.append({"nama": label, "jumlah": v})
        g["potongan"] = arr
    return g


TRANSPORT_PREFIX = "Tunjangan Transport ("


async def _kehadiran(emp_id: str, bulan: int, tahun: int) -> dict:
    inp = await db.gaji_input.find_one({"pegawai_id": emp_id, "bulan": bulan, "tahun": tahun}, {"_id": 0}) or {}
    auto = await db.presensi.count_documents({"pegawai_id": emp_id, "tanggal": {"$regex": f"^{tahun}-{bulan:02d}"}})
    hari = inp.get("hari_hadir")
    return {"hari_presensi": auto, "hari_hadir": auto if hari is None else hari,
            "jam_mengajar": inp.get("jam_mengajar") or 0, "manual": hari is not None}


async def _apply_struktur(g: dict, emp: dict) -> dict:
    k = await _kehadiran(g["pegawai_id"], g["bulan"], g["tahun"])
    g["label_pokok"] = _label_pokok(emp.get("status_kepegawaian"))
    g["hari_hadir"], g["jam_mengajar"] = k["hari_hadir"], k["jam_mengajar"]
    th, tj = float(g.get("transport_harian", 0) or 0), float(g.get("tarif_jam", 0) or 0)
    if g["label_pokok"] == TATAP_MUKA:
        g["gaji_pokok"] = round(k["jam_mengajar"] * tj, 2)
    lain = [x for x in (g.get("pendapatan_lain") or []) if not (x.get("nama") or "").startswith(TRANSPORT_PREFIX)]
    if th and k["hari_hadir"]:
        lain.insert(0, {"nama": f"{TRANSPORT_PREFIX}{k['hari_hadir']:g} hari x {_rupiah(th)})", "jumlah": round(k["hari_hadir"] * th, 2)})
    g["pendapatan_lain"] = lain
    return g


def _compute_totals(g: dict) -> dict:
    _normalize_gaji(g)
    pokok = float(g.get("gaji_pokok", 0) or 0)
    tetap = float(g.get("tunjangan_tetap", 0) or 0)
    pendapatan_lain = sum(float(k.get("jumlah", 0) or 0) for k in (g.get("pendapatan_lain") or []))
    total_pendapatan = pokok + tetap + pendapatan_lain
    total_potongan = sum(float(k.get("jumlah", 0) or 0) for k in (g.get("potongan") or []))
    g["total_pendapatan"] = round(total_pendapatan, 2)
    g["total_potongan"] = round(total_potongan, 2)
    g["gaji_bersih"] = round(total_pendapatan - total_potongan, 2)
    return g


async def _log_audit(gaji_id: str, action: str, user: UserOut, details: Optional[dict] = None):
    """Insert audit log for gaji actions."""
    await db.gaji_audit.insert_one({
        "id": str(uuid.uuid4()),
        "gaji_id": gaji_id,
        "action": action,  # created / edited / approved / unapproved / deleted
        "actor_user_id": user.user_id,
        "actor_name": user.name,
        "actor_role": user.role,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "details": details or {},
    })


@api_router.get("/gaji/pending-count")
async def pending_count(user: UserOut = Depends(current_user)):
    """Count of draft gaji slips (for approver badge)."""
    if user.role not in GAJI_APPROVER_ROLES:
        return {"count": 0}
    c = await db.gaji.count_documents({"status": "draft"})
    return {"count": c}


@api_router.post("/gaji/bulk-approve")
async def bulk_approve(body: dict, background: BackgroundTasks, user: UserOut = Depends(require_gaji_approver)):
    ids = body.get("ids") or []
    if not ids:
        raise HTTPException(status_code=400, detail="Tidak ada slip dipilih")
    approved = 0
    now = datetime.now(timezone.utc).isoformat()
    for gid in ids:
        g = await db.gaji.find_one({"id": gid, "status": "draft"}, {"_id": 0})
        if not g:
            continue
        await db.gaji.update_one({"id": gid},
            {"$set": {"status": "approved", "approved_by": user.user_id, "approved_at": now}})
        await _log_audit(gid, "approved", user, {"bulk": True})
        emp = await db.employees.find_one({"id": g["pegawai_id"]}, {"_id": 0})
        if emp and emp.get("email") and EMAIL_KEY:
            _normalize_gaji(g)
            g["status"] = "approved"
            background.add_task(_send_slip_email, emp, g)
        approved += 1
    return {"approved": approved, "total_selected": len(ids)}


@api_router.get("/gaji/{gaji_id}/audit")
async def get_audit(gaji_id: str, user: UserOut = Depends(current_user)):
    if user.role not in GAJI_ROLES:
        raise HTTPException(status_code=403, detail="Tidak berhak")
    logs = await db.gaji_audit.find({"gaji_id": gaji_id}, {"_id": 0}).sort("timestamp", -1).to_list(200)
    return logs


@api_router.get("/reports/monthly-summary")
async def monthly_summary(tahun: Optional[int] = None, unit: Optional[str] = None,
                          jabatan: Optional[str] = None,
                          user: UserOut = Depends(current_user)):
    if user.role not in GAJI_ROLES:
        raise HTTPException(status_code=403, detail="Tidak berhak")
    tahun = tahun or datetime.now(timezone.utc).year
    # Build employee filter
    emp_q = {}
    if unit: emp_q["unit"] = unit
    if jabatan: emp_q["jabatan"] = jabatan
    emp_ids_filter = None
    if emp_q:
        emp_ids_filter = [e["id"] for e in await db.employees.find(emp_q, {"_id": 0, "id": 1}).to_list(5000)]
    gaji_q = {"tahun": tahun}
    if emp_ids_filter is not None:
        gaji_q["pegawai_id"] = {"$in": emp_ids_filter}
    docs = await db.gaji.find(gaji_q, {"_id": 0}).to_list(10000)
    by_bulan = {i: {"bulan": i, "nama_bulan": BULAN_ID[i-1][:3], "total_pendapatan": 0,
                     "total_potongan": 0, "total_bersih": 0, "count": 0, "approved": 0}
                 for i in range(1, 13)}
    by_unit: dict = {}
    by_jabatan: dict = {}
    total_all = {"pendapatan": 0, "potongan": 0, "bersih": 0, "count": 0, "approved": 0}
    emp_ids = list({d["pegawai_id"] for d in docs})
    emps = {e["id"]: e for e in await db.employees.find({"id": {"$in": emp_ids}}, {"_id": 0}).to_list(5000)}
    for d in docs:
        b = d.get("bulan", 0)
        if b in by_bulan:
            by_bulan[b]["total_pendapatan"] += float(d.get("total_pendapatan", 0) or 0)
            by_bulan[b]["total_potongan"] += float(d.get("total_potongan", 0) or 0)
            by_bulan[b]["total_bersih"] += float(d.get("gaji_bersih", 0) or 0)
            by_bulan[b]["count"] += 1
            if d.get("status") == "approved":
                by_bulan[b]["approved"] += 1
        total_all["pendapatan"] += float(d.get("total_pendapatan", 0) or 0)
        total_all["potongan"] += float(d.get("total_potongan", 0) or 0)
        total_all["bersih"] += float(d.get("gaji_bersih", 0) or 0)
        total_all["count"] += 1
        if d.get("status") == "approved":
            total_all["approved"] += 1
        emp = emps.get(d["pegawai_id"], {})
        u = emp.get("unit") or "-"
        j = emp.get("jabatan") or "-"
        by_unit.setdefault(u, {"unit": u, "total_bersih": 0, "count": 0})
        by_unit[u]["total_bersih"] += float(d.get("gaji_bersih", 0) or 0)
        by_unit[u]["count"] += 1
        by_jabatan.setdefault(j, {"jabatan": j, "total_bersih": 0, "count": 0})
        by_jabatan[j]["total_bersih"] += float(d.get("gaji_bersih", 0) or 0)
        by_jabatan[j]["count"] += 1
    return {
        "tahun": tahun,
        "filter": {"unit": unit or "", "jabatan": jabatan or ""},
        "total": total_all,
        "per_bulan": list(by_bulan.values()),
        "per_unit": sorted(by_unit.values(), key=lambda x: -x["total_bersih"]),
        "per_jabatan": sorted(by_jabatan.values(), key=lambda x: -x["total_bersih"]),
    }


@api_router.get("/reports/monthly-summary/export")
async def export_rekap(tahun: Optional[int] = None, unit: Optional[str] = None,
                        jabatan: Optional[str] = None,
                        user: UserOut = Depends(current_user)):
    if user.role not in GAJI_ROLES:
        raise HTTPException(status_code=403, detail="Tidak berhak")
    summary = await monthly_summary(tahun, unit, jabatan, user)
    from openpyxl import Workbook
    wb = Workbook()
    ws = wb.active
    ws.title = f"Rekap {summary['tahun']}"
    ws.append([f"REKAP GAJI TAHUN {summary['tahun']}"])
    if unit or jabatan:
        ws.append([f"Filter: unit={unit or 'semua'} / jabatan={jabatan or 'semua'}"])
    ws.append([])
    ws.append(["Bulan", "Jumlah Slip", "Disetujui", "Total Pendapatan", "Total Potongan", "Total Gaji Bersih"])
    for m in summary["per_bulan"]:
        if m["count"] > 0:
            ws.append([m["nama_bulan"], m["count"], m["approved"],
                        m["total_pendapatan"], m["total_potongan"], m["total_bersih"]])
    ws.append([])
    ws.append(["TOTAL", summary["total"]["count"], summary["total"]["approved"],
                summary["total"]["pendapatan"], summary["total"]["potongan"], summary["total"]["bersih"]])
    ws.append([])
    ws.append(["Ringkasan per Unit"])
    ws.append(["Unit", "Jumlah Slip", "Total Gaji Bersih"])
    for u in summary["per_unit"]:
        ws.append([u["unit"], u["count"], u["total_bersih"]])
    ws.append([])
    ws.append(["Ringkasan per Jabatan"])
    ws.append(["Jabatan", "Jumlah Slip", "Total Gaji Bersih"])
    for j in summary["per_jabatan"]:
        ws.append([j["jabatan"], j["count"], j["total_bersih"]])
    buf = io.BytesIO()
    wb.save(buf); buf.seek(0)
    filename = f"rekap-gaji-{summary['tahun']}"
    if unit: filename += f"-{unit}"
    if jabatan: filename += f"-{jabatan}"
    return StreamingResponse(buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename={filename}.xlsx"})


@api_router.get("/gaji")
async def list_gaji(pegawai_id: Optional[str] = None, tahun: Optional[int] = None,
                     bulan: Optional[int] = None, user: UserOut = Depends(current_user)):
    q: dict = {}
    if user.role not in GAJI_ROLES:
        if not user.employee_id:
            return []
        q["pegawai_id"] = user.employee_id
        q["status"] = "approved"  # Pegawai only sees approved slips
    elif pegawai_id:
        q["pegawai_id"] = pegawai_id
    if tahun: q["tahun"] = tahun
    if bulan: q["bulan"] = bulan
    docs = await db.gaji.find(q, {"_id": 0}).sort([("tahun", -1), ("bulan", -1)]).to_list(2000)
    for d in docs:
        _normalize_gaji(d)
    # attach pegawai info
    emp_ids = list({d["pegawai_id"] for d in docs})
    emps = {e["id"]: e for e in await db.employees.find({"id": {"$in": emp_ids}}, {"_id": 0, "id": 1, "nama": 1, "nip": 1, "jabatan": 1, "unit": 1, "status_kepegawaian": 1}).to_list(2000)}
    for d in docs:
        d["pegawai"] = emps.get(d["pegawai_id"])
    return docs


GAJI_ROLE_LABELS = {"kabid_keuangan": "Kabid Keuangan", "kabid_sdm": "Kabid SDM", "keuangan": "Admin Keuangan", "admin": "Admin SDM"}


async def _approver_info(user_id: str):
    if not user_id:
        return None
    u = await db.users.find_one({"user_id": user_id}, {"_id": 0}) or {}
    nama = u.get("name") or (u.get("email") or "").split("@")[0] or "Penyetuju"
    jabatan = GAJI_ROLE_LABELS.get(u.get("role", ""), "Penyetuju")
    if u.get("employee_id"):
        e = await db.employees.find_one({"id": u["employee_id"]}, {"_id": 0, "nama": 1, "jabatan": 1}) or {}
        if e.get("nama"):
            nama = e["nama"]
        if e.get("jabatan"):
            jabatan = e["jabatan"]
    return {"nama": nama, "jabatan": jabatan}


@api_router.get("/gaji/{gaji_id}")
async def get_gaji(gaji_id: str, user: UserOut = Depends(current_user)):
    doc = await db.gaji.find_one({"id": gaji_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Tidak ditemukan")
    if user.role not in GAJI_ROLES and doc["pegawai_id"] != user.employee_id:
        raise HTTPException(status_code=403, detail="Tidak berhak")
    if user.role not in GAJI_ROLES and doc.get("status") != "approved":
        raise HTTPException(status_code=403, detail="Slip belum disetujui")
    _normalize_gaji(doc)
    emp = await db.employees.find_one({"id": doc["pegawai_id"]}, {"_id": 0})
    doc["pegawai"] = emp
    doc["approver"] = await _approver_info(doc.get("approved_by")) if doc.get("status") == "approved" else None
    return doc


@api_router.post("/gaji")
async def create_gaji(body: GajiBase, background: BackgroundTasks, user: UserOut = Depends(require_finance)):
    emp = await db.employees.find_one({"id": body.pegawai_id}, {"_id": 0})
    if not emp:
        raise HTTPException(status_code=404, detail="Pegawai tidak ditemukan")
    exists = await db.gaji.find_one({"pegawai_id": body.pegawai_id, "bulan": body.bulan, "tahun": body.tahun})
    if exists:
        raise HTTPException(status_code=400, detail="Slip untuk pegawai & periode ini sudah ada")
    g = Gaji(**body.model_dump(), created_by=user.user_id)
    doc = g.model_dump()
    await _apply_struktur(doc, emp)
    _compute_totals(doc)
    await db.gaji.insert_one(doc)
    doc.pop("_id", None)
    await _log_audit(doc["id"], "created", user, {"bulan": doc["bulan"], "tahun": doc["tahun"], "gaji_bersih": doc["gaji_bersih"]})
    return doc


BULAN_ID = ["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"]


def _rupiah(n) -> str:
    try:
        return "Rp " + f"{int(round(float(n))):,}".replace(",", ".")
    except Exception:
        return "Rp 0"


async def _send_slip_email(emp: dict, gaji: dict):
    _normalize_gaji(gaji)
    subject = f"Slip Gaji {BULAN_ID[gaji['bulan']-1]} {gaji['tahun']} — {EMAIL_FROM_NAME}"
    rows_pendapatan = f'<tr><td style="padding:6px 0;color:#64748B">{escape(gaji.get("label_pokok") or "Gaji Pokok")}</td><td style="padding:6px 0;text-align:right;color:#0F172A">{_rupiah(gaji.get("gaji_pokok",0))}</td></tr>'
    if gaji.get("tunjangan_tetap"):
        rows_pendapatan += f'<tr><td style="padding:6px 0;color:#64748B">Tunjangan Tetap</td><td style="padding:6px 0;text-align:right;color:#0F172A">{_rupiah(gaji["tunjangan_tetap"])}</td></tr>'
    for k in (gaji.get("pendapatan_lain") or []):
        rows_pendapatan += f'<tr><td style="padding:6px 0;color:#64748B">{escape(str(k.get("nama","")))}</td><td style="padding:6px 0;text-align:right;color:#0F172A">{_rupiah(k.get("jumlah",0))}</td></tr>'
    rows_potongan = ""
    for k in (gaji.get("potongan") or []):
        rows_potongan += f'<tr><td style="padding:6px 0;color:#64748B">{escape(str(k.get("nama","")))}</td><td style="padding:6px 0;text-align:right;color:#DC2626">− {_rupiah(k.get("jumlah",0))}</td></tr>'
    if not rows_potongan:
        rows_potongan = '<tr><td colspan="2" style="padding:6px 0;color:#94A3B8;font-size:12px">Tidak ada potongan</td></tr>'
    html = f'''<table role="presentation" width="100%" style="font-family:Arial,sans-serif;max-width:640px;margin:0 auto;background:#F4F4F5">
<tr><td style="padding:24px">
  <table role="presentation" width="100%" style="background:#fff;border:1px solid #E4E4E7">
    <tr><td style="padding:24px;border-bottom:2px solid #047857">
      <p style="margin:0;font-size:11px;letter-spacing:2px;color:#64748B;text-transform:uppercase">Slip Gaji</p>
      <h1 style="margin:4px 0 0;font-size:24px;color:#0F172A">{escape(BULAN_ID[gaji['bulan']-1])} {gaji['tahun']}</h1>
    </td></tr>
    <tr><td style="padding:24px">
      <p style="margin:0 0 8px;color:#0F172A">Halo <strong>{escape(emp.get('nama',''))}</strong>,</p>
      <p style="margin:0 0 20px;color:#334155;line-height:1.6">Berikut rincian slip gaji Anda untuk periode <strong>{escape(BULAN_ID[gaji['bulan']-1])} {gaji['tahun']}</strong>:</p>
      <p style="margin:16px 0 6px;font-size:11px;letter-spacing:2px;color:#047857;text-transform:uppercase;border-bottom:1px solid #047857;padding-bottom:4px">Pendapatan</p>
      <table role="presentation" width="100%" style="border-collapse:collapse">{rows_pendapatan}
        <tr><td style="padding:10px 0;border-top:1px solid #0F172A;font-weight:700">Total Pendapatan</td><td style="padding:10px 0;border-top:1px solid #0F172A;text-align:right;font-weight:700">{_rupiah(gaji['total_pendapatan'])}</td></tr>
      </table>
      <p style="margin:20px 0 6px;font-size:11px;letter-spacing:2px;color:#DC2626;text-transform:uppercase;border-bottom:1px solid #DC2626;padding-bottom:4px">Potongan</p>
      <table role="presentation" width="100%" style="border-collapse:collapse">{rows_potongan}
        <tr><td style="padding:10px 0;border-top:1px solid #0F172A;font-weight:700">Total Potongan</td><td style="padding:10px 0;border-top:1px solid #0F172A;text-align:right;font-weight:700;color:#DC2626">− {_rupiah(gaji['total_potongan'])}</td></tr>
      </table>
      <table role="presentation" width="100%" style="background:#047857;color:#fff;margin-top:24px">
        <tr><td style="padding:20px">
          <p style="margin:0;font-size:11px;letter-spacing:2px;opacity:0.75;text-transform:uppercase">Gaji Bersih Diterima</p>
          <p style="margin:4px 0 0;font-size:28px;font-weight:800">{_rupiah(gaji['gaji_bersih'])}</p>
        </td></tr>
      </table>
      <p style="margin:24px 0 0;color:#64748B;font-size:13px;line-height:1.6">Buka akun Anda pada aplikasi {escape(EMAIL_FROM_NAME)} untuk melihat rincian lengkap.</p>
    </td></tr>
    <tr><td style="padding:16px 24px;border-top:1px solid #E4E4E7;font-size:12px;color:#94A3B8">
      Email otomatis dari {escape(EMAIL_FROM_NAME)}. Kami tidak pernah meminta password atau data kartu melalui email.
    </td></tr>
  </table>
</td></tr></table>'''
    await send_email(to=emp["email"], subject=subject, html=html)


@api_router.post("/gaji/{gaji_id}/approve")
async def approve_gaji(gaji_id: str, background: BackgroundTasks, user: UserOut = Depends(require_gaji_approver)):
    g = await db.gaji.find_one({"id": gaji_id}, {"_id": 0})
    if not g:
        raise HTTPException(status_code=404, detail="Slip tidak ditemukan")
    if g.get("status") == "approved":
        raise HTTPException(status_code=400, detail="Slip sudah disetujui")
    now = datetime.now(timezone.utc).isoformat()
    await db.gaji.update_one({"id": gaji_id},
        {"$set": {"status": "approved", "approved_by": user.user_id, "approved_at": now}})
    await _log_audit(gaji_id, "approved", user)
    # After approval, auto-send email
    emp = await db.employees.find_one({"id": g["pegawai_id"]}, {"_id": 0})
    if emp and emp.get("email") and EMAIL_KEY:
        _normalize_gaji(g)
        background.add_task(_send_slip_email, emp, g)
    return {"ok": True, "status": "approved", "email_queued": bool(emp and emp.get("email") and EMAIL_KEY)}


@api_router.post("/gaji/{gaji_id}/unapprove")
async def unapprove_gaji(gaji_id: str, user: UserOut = Depends(require_gaji_approver)):
    res = await db.gaji.update_one({"id": gaji_id},
        {"$set": {"status": "draft", "approved_by": "", "approved_at": ""}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Slip tidak ditemukan")
    await _log_audit(gaji_id, "unapproved", user)
    return {"ok": True, "status": "draft"}


# ---------- Employee Salary Template ----------
@api_router.get("/employees/{emp_id}/template")
async def get_template(emp_id: str, user: UserOut = Depends(require_finance)):
    emp = await db.employees.find_one({"id": emp_id}, {"_id": 0, "gaji_template": 1})
    if not emp:
        raise HTTPException(status_code=404, detail="Pegawai tidak ditemukan")
    return emp.get("gaji_template") or {"gaji_pokok": 0, "tunjangan_tetap": 0, "transport_harian": 0, "tarif_jam": 0, "pendapatan_lain": [], "potongan": []}


@api_router.get("/gaji-prefill")
async def gaji_prefill(pegawai_id: str, bulan: int, tahun: int, user: UserOut = Depends(require_finance)):
    emp = await db.employees.find_one({"id": pegawai_id}, {"_id": 0})
    if not emp:
        raise HTTPException(status_code=404, detail="Pegawai tidak ditemukan")
    return {"status_kepegawaian": emp.get("status_kepegawaian", ""), "label_pokok": _label_pokok(emp.get("status_kepegawaian")),
            "template": emp.get("gaji_template") or {}, **(await _kehadiran(pegawai_id, bulan, tahun))}


def _parse_bulan(bulan: str):
    if not re.match(r"^\d{4}-(0[1-9]|1[0-2])$", bulan or ""):
        raise HTTPException(status_code=400, detail="Format bulan harus YYYY-MM")
    return int(bulan[:4]), int(bulan[5:7])


@api_router.get("/kehadiran-bulanan")
async def list_kehadiran_bulanan(bulan: str, user: UserOut = Depends(current_user)):
    if user.role not in GAJI_ROLES and user.role not in HR_ROLES:
        raise HTTPException(status_code=403, detail="Tidak berhak")
    tahun, bl = _parse_bulan(bulan)
    out = []
    for e in await db.employees.find({}, {"_id": 0, "id": 1, "nama": 1, "nip": 1, "unit": 1, "status_kepegawaian": 1}).sort("nama", 1).to_list(5000):
        out.append({**e, "label_pokok": _label_pokok(e.get("status_kepegawaian")), **(await _kehadiran(e["id"], bl, tahun))})
    return out


@api_router.put("/kehadiran-bulanan")
async def put_kehadiran_bulanan(body: dict, user: UserOut = Depends(require_approver)):
    tahun, bl = _parse_bulan(body.get("bulan"))
    emp = await db.employees.find_one({"id": body.get("pegawai_id")}, {"_id": 0})
    if not emp:
        raise HTTPException(status_code=404, detail="Pegawai tidak ditemukan")
    try:
        hari = None if body.get("hari_hadir") in (None, "") else float(body["hari_hadir"])
        jam = float(body.get("jam_mengajar") or 0)
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="Nilai harus angka")
    if (hari is not None and not 0 <= hari <= 31) or jam < 0:
        raise HTTPException(status_code=400, detail="Hari hadir harus 0-31 dan jam mengajar tidak boleh negatif")
    key = {"pegawai_id": emp["id"], "bulan": bl, "tahun": tahun}
    await db.gaji_input.update_one(key, {"$set": {"hari_hadir": hari, "jam_mengajar": jam, "updated_by": user.user_id,
                                                  "updated_at": datetime.now(timezone.utc).isoformat()}}, upsert=True)
    g = await db.gaji.find_one({**key, "status": "draft"}, {"_id": 0})
    if g:
        await _apply_struktur(g, emp)
        _compute_totals(g)
        await db.gaji.update_one({"id": g["id"]}, {"$set": g})
    return await _kehadiran(emp["id"], bl, tahun)


@api_router.put("/employees/{emp_id}/template")
async def put_template(emp_id: str, body: dict, user: UserOut = Depends(require_finance)):
    emp = await db.employees.find_one({"id": emp_id}, {"_id": 0})
    if not emp:
        raise HTTPException(status_code=404, detail="Pegawai tidak ditemukan")
    tpl = {
        "gaji_pokok": float(body.get("gaji_pokok", 0) or 0),
        "tunjangan_tetap": float(body.get("tunjangan_tetap", 0) or 0),
        "transport_harian": float(body.get("transport_harian", 0) or 0),
        "tarif_jam": float(body.get("tarif_jam", 0) or 0),
        "pendapatan_lain": [{"nama": k.get("nama", ""), "jumlah": float(k.get("jumlah", 0) or 0)}
                             for k in (body.get("pendapatan_lain") or []) if k.get("nama")],
        "potongan": [{"nama": k.get("nama", ""), "jumlah": float(k.get("jumlah", 0) or 0)}
                     for k in (body.get("potongan") or []) if k.get("nama")],
    }
    await db.employees.update_one({"id": emp_id}, {"$set": {"gaji_template": tpl}})
    return tpl


# ---------- Employee Gaji Trend ----------
@api_router.get("/employees/{emp_id}/gaji-trend")
async def gaji_trend(emp_id: str, tahun: Optional[int] = None, user: UserOut = Depends(current_user)):
    if user.role not in GAJI_ROLES and user.employee_id != emp_id:
        raise HTTPException(status_code=403, detail="Tidak berhak")
    tahun = tahun or datetime.now(timezone.utc).year
    q = {"pegawai_id": emp_id, "tahun": tahun}
    if user.role not in GAJI_ROLES:
        q["status"] = "approved"
    docs = await db.gaji.find(q, {"_id": 0}).sort("bulan", 1).to_list(200)
    by_bulan = {d["bulan"]: d for d in docs}
    return {
        "tahun": tahun,
        "data": [{
            "bulan": i,
            "nama_bulan": BULAN_ID[i-1][:3],
            "gaji_pokok": (by_bulan.get(i, {}).get("gaji_pokok", 0) or 0),
            "total_pendapatan": (by_bulan.get(i, {}).get("total_pendapatan", 0) or 0),
            "total_potongan": (by_bulan.get(i, {}).get("total_potongan", 0) or 0),
            "gaji_bersih": (by_bulan.get(i, {}).get("gaji_bersih", 0) or 0),
        } for i in range(1, 13)]
    }


@api_router.post("/gaji/{gaji_id}/send-email")
async def send_gaji_email(gaji_id: str, background: BackgroundTasks, user: UserOut = Depends(require_finance)):
    g = await db.gaji.find_one({"id": gaji_id}, {"_id": 0})
    if not g:
        raise HTTPException(status_code=404, detail="Slip tidak ditemukan")
    emp = await db.employees.find_one({"id": g["pegawai_id"]}, {"_id": 0})
    if not emp or not emp.get("email"):
        raise HTTPException(status_code=400, detail="Pegawai tidak memiliki email")
    if not EMAIL_KEY:
        raise HTTPException(status_code=503, detail="Email belum dikonfigurasi (EMERGENT_EMAIL_KEY)")
    background.add_task(_send_slip_email, emp, g)
    return {"queued": True, "to": emp["email"]}


@api_router.post("/gaji/bulk")
async def bulk_gaji(body: dict, background: BackgroundTasks, user: UserOut = Depends(require_finance)):
    """Generate slips for all employees for a given period.
    body: { bulan, tahun, template: { gaji_pokok?, tunjangan_jabatan?, tunjangan_lainnya?,
                                       potongan_bpjs?, potongan_lainnya? },
             auto_pph21: bool, use_jabatan_defaults: bool, send_email: bool }
    """
    bulan = int(body.get("bulan", 0))
    tahun = int(body.get("tahun", 0))
    if not (1 <= bulan <= 12) or tahun < 2000:
        raise HTTPException(status_code=400, detail="Bulan/Tahun tidak valid")
    template = body.get("template") or {}
    auto_pph21 = bool(body.get("auto_pph21", True))
    use_defaults = bool(body.get("use_jabatan_defaults", False))
    do_email = bool(body.get("send_email", False))

    emps = await db.employees.find({}, {"_id": 0}).to_list(5000)
    created, skipped = 0, 0
    for emp in emps:
        if emp.get("status_aktif") == "resign":
            skipped += 1
            continue
        exists = await db.gaji.find_one({"pegawai_id": emp["id"], "bulan": bulan, "tahun": tahun})
        if exists:
            skipped += 1
            continue
        # Priority 1: Per-employee template
        tpl = emp.get("gaji_template") or {}
        th = float(tpl.get("transport_harian", 0) or 0)
        tj = float(tpl.get("tarif_jam", 0) or 0)
        kh = await _kehadiran(emp["id"], bulan, tahun)
        if tpl and (tpl.get("gaji_pokok") or tj):
            pokok = kh["jam_mengajar"] * tj if _label_pokok(emp.get("status_kepegawaian")) == TATAP_MUKA else float(tpl.get("gaji_pokok", 0) or 0)
            tetap = float(tpl.get("tunjangan_tetap", 0))
            pendapatan_lain = [dict(k) for k in (tpl.get("pendapatan_lain") or [])]
            potongan_arr = [dict(k) for k in (tpl.get("potongan") or [])]
            gross = pokok + tetap + kh["hari_hadir"] * th + sum(float(k.get("jumlah", 0) or 0) for k in pendapatan_lain)
            if auto_pph21:
                pph = compute_pph21_monthly(gross)
                # Replace/add PPh21 in potongan
                idx = next((i for i, k in enumerate(potongan_arr) if (k.get("nama", "") or "").lower() == "pph21"), -1)
                if idx >= 0:
                    potongan_arr[idx]["jumlah"] = pph
                elif pph:
                    potongan_arr.append({"nama": "PPh21", "jumlah": pph})
        # Priority 2: Default by jabatan
        elif use_defaults:
            j = (emp.get("jabatan") or "").lower()
            if "kepala sekolah" in j and "wakil" not in j:
                pokok = 8_000_000
            elif "wakil" in j:
                pokok = 6_500_000
            elif "guru" in j:
                pokok = 5_000_000
            elif "pustakawan" in j or "staf" in j or "tata usaha" in j:
                pokok = 3_500_000
            else:
                pokok = 4_000_000
            tetap = round(pokok * 0.20)
            trans = 0 if th else 500_000
            bpjs = round(pokok * 0.04)
            pendapatan_lain = [{"nama": "Tunjangan Transport", "jumlah": trans}] if trans else []
            gross = pokok + tetap + trans
            pph = compute_pph21_monthly(gross) if auto_pph21 else 0
            potongan_arr = []
            if bpjs: potongan_arr.append({"nama": "BPJS", "jumlah": bpjs})
            if pph: potongan_arr.append({"nama": "PPh21", "jumlah": pph})
        # Priority 3: Manual template from request body
        else:
            pokok = float(template.get("gaji_pokok", 0))
            tetap = float(template.get("tunjangan_tetap", 0))
            trans = 0 if th else float(template.get("tunjangan_transport", 0))
            bpjs = float(template.get("potongan_bpjs", 0))
            pot_lain = float(template.get("potongan_lainnya", 0))
            gross = pokok + tetap + trans
            pph = compute_pph21_monthly(gross) if auto_pph21 else float(template.get("potongan_pajak", 0))
            pendapatan_lain = [{"nama": "Tunjangan Transport", "jumlah": trans}] if trans else []
            potongan_arr = []
            if bpjs: potongan_arr.append({"nama": "BPJS", "jumlah": bpjs})
            if pph: potongan_arr.append({"nama": "PPh21", "jumlah": pph})
            if pot_lain: potongan_arr.append({"nama": "Potongan Lainnya", "jumlah": pot_lain})
        doc = {
            "id": str(uuid.uuid4()),
            "pegawai_id": emp["id"],
            "bulan": bulan, "tahun": tahun,
            "gaji_pokok": pokok, "tunjangan_tetap": tetap,
            "transport_harian": th, "tarif_jam": tj,
            "pendapatan_lain": pendapatan_lain,
            "potongan": potongan_arr,
            "catatan": template.get("catatan", ""),
            "status": "draft",
            "created_at": datetime.now(timezone.utc).isoformat(),
            "created_by": user.user_id,
        }
        await _apply_struktur(doc, emp)
        _compute_totals(doc)
        await db.gaji.insert_one(doc)
        created += 1
    return {"created": created, "skipped": skipped, "total_pegawai": len(emps),
            "email_queued": False, "note": "Slip berstatus DRAFT. Perlu approval oleh Kabid SDM sebelum email dikirim.",
            "kabid_notified": await _notify_kabid_pending_batch(bulan, tahun, created, background)}


async def _notify_kabid_pending_batch(bulan: int, tahun: int, created: int, background: BackgroundTasks) -> bool:
    """Send email to all Kabid SDM users when a new batch of drafts is created."""
    if not EMAIL_KEY or created == 0:
        return False
    kabids = await db.users.find({"role": {"$in": ["kabid_keuangan", "admin"]}}, {"_id": 0}).to_list(200)
    if not kabids:
        return False
    subject = f"[{EMAIL_FROM_NAME}] {created} Slip Gaji {BULAN_ID[bulan-1]} {tahun} Menunggu Persetujuan Anda"
    html = f'''<table role="presentation" width="100%" style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#F4F4F5">
<tr><td style="padding:24px">
  <table role="presentation" width="100%" style="background:#fff;border:1px solid #E4E4E7">
    <tr><td style="padding:24px;border-bottom:2px solid #047857">
      <p style="margin:0;font-size:11px;letter-spacing:2px;color:#64748B;text-transform:uppercase">Notifikasi Approval</p>
      <h1 style="margin:4px 0 0;font-size:22px;color:#0F172A">Slip Gaji Menunggu Persetujuan</h1>
    </td></tr>
    <tr><td style="padding:24px">
      <p style="margin:0 0 12px;color:#0F172A">Halo Kabid Keuangan,</p>
      <p style="margin:0 0 16px;color:#334155;line-height:1.6">Bagian Keuangan telah men-generate <strong>{created} slip gaji</strong> untuk periode <strong>{escape(BULAN_ID[bulan-1])} {tahun}</strong>. Silakan login ke aplikasi {escape(EMAIL_FROM_NAME)} untuk memeriksa dan menyetujui.</p>
      <table role="presentation" width="100%" style="background:#047857;color:#fff">
        <tr><td style="padding:16px">
          <p style="margin:0;font-size:11px;letter-spacing:2px;opacity:0.75;text-transform:uppercase">Slip Menunggu</p>
          <p style="margin:4px 0 0;font-size:24px;font-weight:800">{created}</p>
        </td></tr>
      </table>
      <p style="margin:20px 0 0;color:#64748B;font-size:13px;line-height:1.6">Setelah disetujui, email slip gaji akan otomatis dikirim ke masing-masing pegawai.</p>
    </td></tr>
    <tr><td style="padding:16px 24px;border-top:1px solid #E4E4E7;font-size:12px;color:#94A3B8">
      Email otomatis dari {escape(EMAIL_FROM_NAME)}.
    </td></tr>
  </table>
</td></tr></table>'''
    sent = 0
    for k in kabids:
        if k.get("email"):
            background.add_task(send_email, to=k["email"], subject=subject, html=html)
            sent += 1
    return sent > 0


# ---------- Import CSV Pegawai ----------
@api_router.post("/employees/import")
async def import_employees(file: UploadFile = File(...), user: UserOut = Depends(require_admin)):
    """Import employees from CSV. Required columns: nip, nama, gender, jabatan, unit.
    Optional: tempat_lahir, tanggal_lahir, agama, alamat, no_hp, email,
              status_pernikahan, status_kepegawaian, tanggal_masuk"""
    raw = (await file.read()).decode("utf-8-sig", errors="ignore")
    reader = csv.DictReader(io.StringIO(raw))
    imported, skipped, errors = 0, 0, []
    for i, row in enumerate(reader, start=2):  # header is row 1
        nip = (row.get("nip") or "").strip()
        nama = (row.get("nama") or "").strip()
        gender = (row.get("gender") or "L").strip().upper()[:1]
        jabatan = (row.get("jabatan") or "").strip()
        unit = (row.get("unit") or "").strip()
        if not (nip and nama and jabatan and unit):
            errors.append(f"Baris {i}: NIP/nama/jabatan/unit kosong")
            continue
        if gender not in ("L", "P"):
            gender = "L"
        exists = await db.employees.find_one({"nip": nip})
        if exists:
            skipped += 1
            continue
        emp = Employee(
            nip=nip, nama=nama, gender=gender, jabatan=jabatan, unit=unit,
            tempat_lahir=(row.get("tempat_lahir") or "").strip(),
            tanggal_lahir=(row.get("tanggal_lahir") or "").strip(),
            agama=(row.get("agama") or "").strip(),
            alamat=(row.get("alamat") or "").strip(),
            no_hp=(row.get("no_hp") or "").strip(),
            email=(row.get("email") or "").strip(),
            status_pernikahan=(row.get("status_pernikahan") or "").strip(),
            status_kepegawaian=(row.get("status_kepegawaian") or "").strip(),
            tanggal_masuk=(row.get("tanggal_masuk") or "").strip(),
        )
        await db.employees.insert_one(emp.model_dump())
        imported += 1
    return {"imported": imported, "skipped": skipped, "errors": errors[:20]}


@api_router.get("/employees-csv-template")
async def import_template(user: UserOut = Depends(require_admin)):
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["nip", "nama", "gender", "tempat_lahir", "tanggal_lahir", "agama",
                 "alamat", "no_hp", "email", "status_pernikahan",
                 "jabatan", "unit", "status_kepegawaian", "tanggal_masuk"])
    w.writerow(["199001010001", "Contoh Guru", "L", "Jakarta", "1990-01-01", "Islam",
                 "Jl. Contoh No. 1", "081200000000", "contoh@sekolah.id", "Menikah",
                 "Guru Matematika", "MIPA", "PNS", "2015-07-01"])
    out.seek(0)
    return StreamingResponse(iter([out.getvalue()]), media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=template_pegawai.csv"})


# ---------- PPh21 helper endpoint ----------
@api_router.post("/gaji/compute-pph21")
async def api_compute_pph21(body: dict, user: UserOut = Depends(require_finance)):
    gross = float(body.get("gaji_pokok", 0)) + float(body.get("tunjangan_tetap", body.get("tunjangan_jabatan", 0))) + float(body.get("tunjangan_lainnya", 0))
    return {"pph21_bulanan": compute_pph21_monthly(gross), "bruto_bulanan": gross}


@api_router.put("/gaji/{gaji_id}")
async def update_gaji(gaji_id: str, body: GajiBase, user: UserOut = Depends(require_finance)):
    existing = await db.gaji.find_one({"id": gaji_id}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Tidak ditemukan")
    update = body.model_dump()
    update["pegawai_id"] = existing["pegawai_id"]
    await _apply_struktur(update, await db.employees.find_one({"id": existing["pegawai_id"]}, {"_id": 0}) or {})
    _compute_totals(update)
    await db.gaji.update_one({"id": gaji_id}, {"$set": update})
    await _log_audit(gaji_id, "edited", user, {"gaji_bersih_before": existing.get("gaji_bersih"), "gaji_bersih_after": update.get("gaji_bersih")})
    return {**existing, **update}


@api_router.delete("/gaji/{gaji_id}")
async def delete_gaji(gaji_id: str, user: UserOut = Depends(require_finance)):
    res = await db.gaji.delete_one({"id": gaji_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Tidak ditemukan")
    await _log_audit(gaji_id, "deleted", user)
    return {"ok": True}


# ---------- Seed ----------
SEED_EMPLOYEES = [
    {"nip": "198501012010011001", "nama": "Budi Santoso", "gender": "L", "tempat_lahir": "Jakarta",
     "tanggal_lahir": "1985-01-01", "agama": "Islam", "alamat": "Jl. Melati No. 12, Jakarta",
     "no_hp": "081234567801", "email": "budi.santoso@sekolah.id", "status_pernikahan": "Menikah",
     "jabatan": "Kepala Sekolah", "unit": "Manajemen", "status_kepegawaian": "PNS",
     "tanggal_masuk": "2010-01-15"},
    {"nip": "198703152011012002", "nama": "Siti Nurhaliza", "gender": "P", "tempat_lahir": "Bandung",
     "tanggal_lahir": "1987-03-15", "agama": "Islam", "alamat": "Jl. Anggrek No. 7, Bandung",
     "no_hp": "081234567802", "email": "siti.n@sekolah.id", "status_pernikahan": "Menikah",
     "jabatan": "Wakil Kepala Sekolah", "unit": "Kurikulum", "status_kepegawaian": "PNS",
     "tanggal_masuk": "2011-08-01"},
    {"nip": "199005202013021003", "nama": "Ahmad Fauzi", "gender": "L", "tempat_lahir": "Surabaya",
     "tanggal_lahir": "1990-05-20", "agama": "Islam", "alamat": "Jl. Kenanga No. 3, Surabaya",
     "no_hp": "081234567803", "email": "ahmad.f@sekolah.id", "status_pernikahan": "Belum Menikah",
     "jabatan": "Guru Matematika", "unit": "MIPA", "status_kepegawaian": "PPPK",
     "tanggal_masuk": "2013-07-10"},
    {"nip": "198809102012032004", "nama": "Dewi Lestari", "gender": "P", "tempat_lahir": "Yogyakarta",
     "tanggal_lahir": "1988-09-10", "agama": "Kristen", "alamat": "Jl. Mawar No. 21, Yogya",
     "no_hp": "081234567804", "email": "dewi.l@sekolah.id", "status_pernikahan": "Menikah",
     "jabatan": "Guru Bahasa Indonesia", "unit": "Bahasa", "status_kepegawaian": "PNS",
     "tanggal_masuk": "2012-09-01"},
    {"nip": "199112052014021005", "nama": "Rizky Pratama", "gender": "L", "tempat_lahir": "Medan",
     "tanggal_lahir": "1991-12-05", "agama": "Islam", "alamat": "Jl. Dahlia No. 5, Medan",
     "no_hp": "081234567805", "email": "rizky.p@sekolah.id", "status_pernikahan": "Menikah",
     "jabatan": "Guru Fisika", "unit": "MIPA", "status_kepegawaian": "PPPK",
     "tanggal_masuk": "2014-02-20"},
    {"nip": "198606182009012006", "nama": "Ratna Sari", "gender": "P", "tempat_lahir": "Semarang",
     "tanggal_lahir": "1986-06-18", "agama": "Islam", "alamat": "Jl. Cempaka No. 9, Semarang",
     "no_hp": "081234567806", "email": "ratna.s@sekolah.id", "status_pernikahan": "Menikah",
     "jabatan": "Guru Biologi", "unit": "MIPA", "status_kepegawaian": "PNS",
     "tanggal_masuk": "2009-06-01"},
    {"nip": "199408222015031007", "nama": "Doni Kurniawan", "gender": "L", "tempat_lahir": "Malang",
     "tanggal_lahir": "1994-08-22", "agama": "Katolik", "alamat": "Jl. Flamboyan No. 14, Malang",
     "no_hp": "081234567807", "email": "doni.k@sekolah.id", "status_pernikahan": "Belum Menikah",
     "jabatan": "Guru Bahasa Inggris", "unit": "Bahasa", "status_kepegawaian": "Honorer",
     "tanggal_masuk": "2015-11-05"},
    {"nip": "198711132011022008", "nama": "Ani Wijayanti", "gender": "P", "tempat_lahir": "Solo",
     "tanggal_lahir": "1987-11-13", "agama": "Islam", "alamat": "Jl. Sedap Malam No. 8, Solo",
     "no_hp": "081234567808", "email": "ani.w@sekolah.id", "status_pernikahan": "Menikah",
     "jabatan": "Guru IPS", "unit": "IPS", "status_kepegawaian": "PNS",
     "tanggal_masuk": "2011-04-12"},
    {"nip": "199210302016011009", "nama": "Fajar Nugroho", "gender": "L", "tempat_lahir": "Denpasar",
     "tanggal_lahir": "1992-10-30", "agama": "Hindu", "alamat": "Jl. Kamboja No. 2, Denpasar",
     "no_hp": "081234567809", "email": "fajar.n@sekolah.id", "status_pernikahan": "Menikah",
     "jabatan": "Staf Tata Usaha", "unit": "Tata Usaha", "status_kepegawaian": "Tetap",
     "tanggal_masuk": "2016-03-01"},
    {"nip": "199501152017022010", "nama": "Maya Anggraini", "gender": "P", "tempat_lahir": "Palembang",
     "tanggal_lahir": "1995-01-15", "agama": "Islam", "alamat": "Jl. Teratai No. 11, Palembang",
     "no_hp": "081234567810", "email": "maya.a@sekolah.id", "status_pernikahan": "Belum Menikah",
     "jabatan": "Pustakawan", "unit": "Perpustakaan", "status_kepegawaian": "Honorer",
     "tanggal_masuk": "2017-08-15"},
]


@api_router.post("/seed")
async def seed_data(user: UserOut = Depends(require_superadmin)):
    count = await db.employees.count_documents({})
    if count > 0:
        return {"seeded": False, "reason": "Data sudah ada", "count": count}
    for e in SEED_EMPLOYEES:
        emp = Employee(**e,
            keluarga=[FamilyMember(hubungan="Istri" if e["gender"] == "L" else "Suami",
                                    nama="Pasangan " + e["nama"].split()[0], pekerjaan="Wiraswasta")]
            if e["status_pernikahan"] == "Menikah" else [],
            pendidikan=[Education(jenjang="S1", nama_institusi="Universitas Negeri",
                                    jurusan="Pendidikan", tahun_masuk="2005", tahun_lulus="2009")],
            karir=[Career(jabatan=e["jabatan"], instansi="Sekolah Kita",
                            tahun_mulai=e["tanggal_masuk"][:4], tahun_selesai="Sekarang")],
            pelatihan=[Training(nama_pelatihan="Pelatihan Kurikulum Merdeka",
                                penyelenggara="Kemendikbud", tahun="2022", durasi="40 jam")],
        )
        await db.employees.insert_one(emp.model_dump())
    return {"seeded": True, "count": len(SEED_EMPLOYEES)}


@api_router.get("/")
async def root():
    return {"message": "HRMS Guru & Pegawai API"}


cors_origins_env = os.environ.get('CORS_ORIGINS', '').strip()
cors_origins = [o.strip() for o in cors_origins_env.split(',') if o.strip()] if cors_origins_env else []

if cors_origins and cors_origins != ['*']:
    app.add_middleware(
        CORSMiddleware,
        allow_credentials=True,
        allow_origins=cors_origins,
        allow_methods=["*"],
        allow_headers=["*"],
    )
else:
    app.add_middleware(
        CORSMiddleware,
        allow_credentials=True,
        allow_origin_regex=r"^https?://.*$",
        allow_methods=["*"],
        allow_headers=["*"],
    )


@app.on_event("startup")
async def startup():
    try:
        init_storage()
        logger.info(f"Storage initialized (mode: {STORAGE_MODE})")
    except Exception as e:
        logger.warning(f"Storage init failed: {e}")
    await db.login_attempts.create_index("identifier")
    await seed_initial_admin()
    await seed_demo_accounts()
    app_st = await db.settings.find_one({"_id": "app"})
    if not app_st:
        await db.settings.insert_one({
            "_id": "app",
            "institution_name": DEFAULT_INSTITUTION_NAME,
            "institution_subtitle": "Guru & Pegawai",
            "brand_color": DEFAULT_BRAND_COLOR,
            "logo_path": "",
            "login_bg_path": "",
            "custom_employee_fields": [],
            "aspek_penilaian": DEFAULT_ASPEK,
            "jam_masuk_jabatan": {},
            "qris_path": "",
        })
    elif app_st.get("institution_name") == "HRMS Institusi" or app_st.get("brand_color") == "#002FA7":
        await db.settings.update_one({"_id": "app"}, {"$set": {
            "institution_name": DEFAULT_INSTITUTION_NAME,
            "brand_color": DEFAULT_BRAND_COLOR,
        }})
    await db.fingerspot_logs.create_index([("pin", 1), ("attlog", 1), ("cloud_id", 1)], unique=True)
    await db.fingerspot_logs.create_index([("tanggal", -1)])
    if FINGERSPOT_API_KEY and not (app_st or {}).get("fingerspot_api_key"):
        try:
            info = await _fingerspot_check_apikey(FINGERSPOT_API_KEY)
            await db.settings.update_one({"_id": "app"}, {"$set": {
                "fingerspot_api_key": FINGERSPOT_API_KEY,
                "fingerspot_enabled": True,
                "fingerspot_auto_ack": True,
                "fingerspot_sync_interval": 60,
                "fingerspot_device_port": info["device_port"],
                "fingerspot_company_id": info["company_id"],
                "fingerspot_company_name": info["company_name"],
                "fingerspot_due_date": info["due_date"],
            }}, upsert=True)
        except Exception as ex:
            logger.warning(f"Fingerspot API Key init failed: {ex}")
    global _fingerspot_bg_task
    _fingerspot_bg_task = asyncio.create_task(_fingerspot_sync_loop())


@app.on_event("shutdown")
async def shutdown():
    if _fingerspot_bg_task and not _fingerspot_bg_task.done():
        _fingerspot_bg_task.cancel()
    client.close()


# ==================== ANNOUNCEMENTS ====================
@api_router.get("/announcements")
async def list_announcements(active_only: bool = False, user: UserOut = Depends(current_user)):
    q = {}
    if active_only:
        now = datetime.now(timezone.utc).isoformat()
        q = {"$or": [{"expires_at": {"$gt": now}}, {"expires_at": ""}]}
    docs = await db.announcements.find(q, {"_id": 0}).sort("created_at", -1).to_list(200)
    if user.role == "pegawai":
        dismissed = set((await db.users.find_one({"user_id": user.user_id}, {"_id": 0, "dismissed_ann": 1}) or {}).get("dismissed_ann", []))
        docs = [d for d in docs if d["id"] not in dismissed]
    return docs


@api_router.post("/announcements")
async def create_announcement(body: dict, background: BackgroundTasks, user: UserOut = Depends(require_superadmin)):
    title = (body.get("title") or "").strip()
    message = (body.get("message") or "").strip()
    if not title or not message:
        raise HTTPException(status_code=400, detail="Judul & pesan wajib diisi")
    doc = {
        "id": str(uuid.uuid4()),
        "title": title, "message": message,
        "level": body.get("level", "info"),  # info / warning / success
        "send_email": bool(body.get("send_email", False)),
        "expires_at": body.get("expires_at", ""),
        "created_at": datetime.now(timezone.utc).isoformat(),
        "created_by": user.user_id,
        "author_name": user.name,
    }
    await db.announcements.insert_one(doc)
    doc.pop("_id", None)
    if doc["send_email"] and EMAIL_KEY:
        emps = await db.employees.find({"email": {"$ne": ""}}, {"_id": 0, "nama": 1, "email": 1}).to_list(2000)
        html = f'''<table role="presentation" width="100%" style="font-family:Arial,sans-serif;max-width:640px;margin:0 auto;background:#F4F4F5"><tr><td style="padding:24px"><table role="presentation" width="100%" style="background:#fff;border:1px solid #E4E4E7"><tr><td style="padding:24px;border-bottom:2px solid #047857"><p style="margin:0;font-size:11px;letter-spacing:2px;color:#64748B;text-transform:uppercase">Pengumuman {escape(EMAIL_FROM_NAME)}</p><h1 style="margin:8px 0 0;font-size:22px;color:#0F172A">{escape(title)}</h1></td></tr><tr><td style="padding:24px;color:#334155;line-height:1.7;white-space:pre-wrap">{escape(message)}</td></tr><tr><td style="padding:16px 24px;border-top:1px solid #E4E4E7;font-size:12px;color:#94A3B8">Dari {escape(user.name)}. Login ke aplikasi untuk detail.</td></tr></table></td></tr></table>'''
        for emp in emps:
            background.add_task(send_email, to=emp["email"], subject=f"[Pengumuman] {title}", html=html)
    return doc


@api_router.delete("/announcements/{ann_id}")
async def delete_announcement(ann_id: str, user: UserOut = Depends(require_superadmin)):
    res = await db.announcements.delete_one({"id": ann_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Tidak ditemukan")
    return {"ok": True}


@api_router.post("/announcements/{ann_id}/dismiss")
async def dismiss_ann(ann_id: str, user: UserOut = Depends(current_user)):
    await db.users.update_one({"user_id": user.user_id}, {"$addToSet": {"dismissed_ann": ann_id}})
    return {"ok": True}


# ==================== CUTI / IZIN ====================
CUTI_JENIS = ["Cuti Tahunan", "Cuti Sakit", "Izin Sakit", "Izin Keperluan Pribadi", "Izin Lainnya"]


@api_router.get("/cuti")
async def list_cuti(pegawai_id: Optional[str] = None, status: Optional[str] = None,
                     user: UserOut = Depends(current_user)):
    q: dict = {}
    if user.role == "pegawai":
        q["pegawai_id"] = user.employee_id
    elif user.role in HR_ROLES:
        if pegawai_id: q["pegawai_id"] = pegawai_id
    else:
        subs = [e["id"] for e in await db.employees.find({"atasan_langsung": user.employee_id or "-"}, {"_id": 0, "id": 1}).to_list(1000)]
        q["pegawai_id"] = {"$in": [user.employee_id or "-"] + subs}
    if status: q["status"] = status
    docs = await db.cuti.find(q, {"_id": 0}).sort("created_at", -1).to_list(500)
    emp_ids = list({d["pegawai_id"] for d in docs})
    emps = {e["id"]: e for e in await db.employees.find({"id": {"$in": emp_ids}}, {"_id": 0}).to_list(2000)}
    for d in docs:
        d["pegawai"] = emps.get(d["pegawai_id"])
    return docs


@api_router.post("/cuti")
async def create_cuti(body: dict, background: BackgroundTasks, user: UserOut = Depends(current_user)):
    pegawai_id = body.get("pegawai_id") if user.role in ("admin", "kabid_sdm") and body.get("pegawai_id") else user.employee_id
    if not pegawai_id:
        raise HTTPException(status_code=400, detail="Pegawai tidak ditemukan")
    emp = await db.employees.find_one({"id": pegawai_id}, {"_id": 0})
    if not emp:
        raise HTTPException(status_code=404, detail="Pegawai tidak ditemukan")
    jenis = body.get("jenis")
    if jenis not in CUTI_JENIS:
        raise HTTPException(status_code=400, detail="Jenis cuti tidak valid")
    try:
        d1 = datetime.fromisoformat(body.get("tanggal_mulai", "")).date()
        d2 = datetime.fromisoformat(body.get("tanggal_selesai", "")).date()
    except ValueError:
        raise HTTPException(status_code=400, detail="Tanggal tidak valid")
    if d2 < d1:
        raise HTTPException(status_code=400, detail="Tanggal selesai harus setelah tanggal mulai")
    jumlah_hari = (d2 - d1).days + 1
    # Quota check only for "Cuti Tahunan"
    if jenis == "Cuti Tahunan":
        year = d1.year
        kuota = int(emp.get("kuota_cuti_tahunan", 12) or 12)
        used = await _cuti_used_days(pegawai_id, year, "Cuti Tahunan")
        if used + jumlah_hari > kuota:
            raise HTTPException(status_code=400,
                detail=f"Kuota cuti tahunan habis. Terpakai {used} + ajuan {jumlah_hari} > kuota {kuota} hari.")
    doc = {
        "id": str(uuid.uuid4()),
        "pegawai_id": pegawai_id,
        "jenis": jenis,
        "tanggal_mulai": body.get("tanggal_mulai", ""),
        "tanggal_selesai": body.get("tanggal_selesai", ""),
        "jumlah_hari": jumlah_hari,
        "alasan": body.get("alasan", ""),
        "lampiran_path": body.get("lampiran_path", ""),
        "status": "pending_atasan" if emp.get("atasan_langsung") else "pending_kabid",
        "atasan_approved_by": "", "atasan_approved_at": "", "atasan_note": "",
        "kabid_approved_by": "", "kabid_approved_at": "", "kabid_note": "",
        "rejected_reason": "",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.cuti.insert_one(doc)
    doc.pop("_id", None)
    background.add_task(_notify_cuti, "submitted", doc, emp)
    return doc


async def _cuti_used_days(pegawai_id: str, tahun: int, jenis: str) -> int:
    start = f"{tahun}-01-01"; end = f"{tahun}-12-31"
    docs = await db.cuti.find({
        "pegawai_id": pegawai_id, "jenis": jenis,
        "status": {"$in": ["approved", "pending_atasan", "pending_kabid"]},
        "tanggal_mulai": {"$gte": start, "$lte": end},
    }, {"_id": 0}).to_list(500)
    return sum(int(d.get("jumlah_hari", 0) or 0) for d in docs)


@api_router.get("/employees/{emp_id}/kuota-cuti")
async def get_kuota_cuti(emp_id: str, tahun: Optional[int] = None, user: UserOut = Depends(current_user)):
    if user.role == "pegawai" and user.employee_id != emp_id:
        raise HTTPException(status_code=403, detail="Tidak berhak")
    emp = await db.employees.find_one({"id": emp_id}, {"_id": 0})
    if not emp: raise HTTPException(status_code=404, detail="Tidak ditemukan")
    tahun = tahun or datetime.now(timezone.utc).year
    kuota = int(emp.get("kuota_cuti_tahunan", 12) or 12)
    used = await _cuti_used_days(emp_id, tahun, "Cuti Tahunan")
    return {"tahun": tahun, "kuota": kuota, "terpakai": used, "sisa": max(0, kuota - used)}


# ---------- Cuti Email Notifications ----------
async def _notify_cuti(action: str, cuti: dict, emp: dict):
    if not EMAIL_KEY: return
    # Resolve recipients
    recipients = []
    if action == "submitted":
        # Email to atasan (if any)
        if emp.get("atasan_langsung"):
            boss = await db.employees.find_one({"id": emp["atasan_langsung"]}, {"_id": 0})
            if boss and boss.get("email"): recipients.append((boss["email"], boss["nama"], "atasan"))
        else:
            kabids = await db.users.find({"role": {"$in": ["kabid_sdm", "admin"]}}, {"_id": 0}).to_list(50)
            for k in kabids:
                if k.get("email"): recipients.append((k["email"], k.get("name", ""), "kabid"))
    elif action in ("atasan_approved", "atasan_rejected"):
        # Email to pegawai + kabids if approved
        if emp.get("email"): recipients.append((emp["email"], emp["nama"], "pegawai"))
        if action == "atasan_approved":
            kabids = await db.users.find({"role": {"$in": ["kabid_sdm", "admin"]}}, {"_id": 0}).to_list(50)
            for k in kabids:
                if k.get("email"): recipients.append((k["email"], k.get("name", ""), "kabid"))
    elif action in ("kabid_approved", "kabid_rejected"):
        if emp.get("email"): recipients.append((emp["email"], emp["nama"], "pegawai"))
    titles = {
        "submitted": f"Pengajuan {cuti['jenis']} dari {emp.get('nama')} menunggu persetujuan",
        "atasan_approved": f"{cuti['jenis']} Anda disetujui atasan langsung — menunggu Kabid SDM",
        "atasan_rejected": f"{cuti['jenis']} Anda ditolak atasan langsung",
        "kabid_approved": f"{cuti['jenis']} Anda telah DISETUJUI",
        "kabid_rejected": f"{cuti['jenis']} Anda ditolak Kabid SDM",
    }
    subject = titles.get(action, "Update Cuti")
    import asyncio as _a
    for (to_email, to_name, role) in recipients:
        html = f'''<table role="presentation" width="100%" style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#F4F4F5"><tr><td style="padding:24px"><table role="presentation" width="100%" style="background:#fff;border:1px solid #E4E4E7"><tr><td style="padding:24px;border-bottom:2px solid #047857"><p style="margin:0;font-size:11px;letter-spacing:2px;color:#64748B;text-transform:uppercase">Update Cuti</p><h1 style="margin:4px 0 0;font-size:20px;color:#0F172A">{escape(subject)}</h1></td></tr><tr><td style="padding:24px;color:#334155;line-height:1.7"><p style="margin:0 0 12px">Halo <strong>{escape(to_name)}</strong>,</p><table role="presentation" width="100%" style="border-collapse:collapse"><tr><td style="padding:6px 0;color:#64748B">Pegawai</td><td style="padding:6px 0">{escape(emp.get('nama',''))}</td></tr><tr><td style="padding:6px 0;color:#64748B">Jenis</td><td style="padding:6px 0">{escape(cuti['jenis'])}</td></tr><tr><td style="padding:6px 0;color:#64748B">Periode</td><td style="padding:6px 0">{escape(cuti['tanggal_mulai'])} s/d {escape(cuti['tanggal_selesai'])} ({cuti['jumlah_hari']} hari)</td></tr><tr><td style="padding:6px 0;color:#64748B;vertical-align:top">Alasan</td><td style="padding:6px 0">{escape(cuti.get('alasan',''))}</td></tr></table><p style="margin:16px 0 0;color:#64748B;font-size:13px">Login ke aplikasi untuk {role=="pegawai" and "melihat status" or "memproses"} pengajuan ini.</p></td></tr><tr><td style="padding:16px 24px;border-top:1px solid #E4E4E7;font-size:12px;color:#94A3B8">Email otomatis dari {escape(EMAIL_FROM_NAME)}.</td></tr></table></td></tr></table>'''
        try: await send_email(to=to_email, subject=subject, html=html)
        except Exception as e: logger.warning(f"notify failed: {e}")


@api_router.post("/cuti/{cuti_id}/approve-atasan")
async def approve_atasan(cuti_id: str, body: dict, background: BackgroundTasks, user: UserOut = Depends(current_user)):
    c = await db.cuti.find_one({"id": cuti_id}, {"_id": 0})
    if not c: raise HTTPException(status_code=404, detail="Tidak ditemukan")
    emp = await db.employees.find_one({"id": c["pegawai_id"]}, {"_id": 0})
    if not emp or emp.get("atasan_langsung") != user.employee_id:
        if user.role not in ("admin",):
            raise HTTPException(status_code=403, detail="Bukan atasan langsung")
    if c["status"] != "pending_atasan":
        raise HTTPException(status_code=400, detail="Pengajuan tidak menunggu persetujuan atasan")
    now = datetime.now(timezone.utc).isoformat()
    approved = body.get("approved", True)
    if approved:
        await db.cuti.update_one({"id": cuti_id},
            {"$set": {"status": "pending_kabid", "atasan_approved_by": user.user_id,
                      "atasan_approved_at": now, "atasan_note": body.get("note", "")}})
        c["status"] = "pending_kabid"
        background.add_task(_notify_cuti, "atasan_approved", c, emp)
    else:
        await db.cuti.update_one({"id": cuti_id},
            {"$set": {"status": "rejected", "rejected_reason": body.get("note", "Ditolak atasan"),
                      "atasan_approved_by": user.user_id, "atasan_approved_at": now}})
        c["status"] = "rejected"
        c["rejected_reason"] = body.get("note", "Ditolak atasan")
        background.add_task(_notify_cuti, "atasan_rejected", c, emp)
    return {"ok": True}


@api_router.post("/cuti/{cuti_id}/approve-kabid")
async def approve_kabid(cuti_id: str, body: dict, background: BackgroundTasks, user: UserOut = Depends(require_approver)):
    c = await db.cuti.find_one({"id": cuti_id}, {"_id": 0})
    if not c: raise HTTPException(status_code=404, detail="Tidak ditemukan")
    if c["status"] != "pending_kabid":
        raise HTTPException(status_code=400, detail="Cuti harus disetujui atasan langsung terlebih dahulu")
    emp = await db.employees.find_one({"id": c["pegawai_id"]}, {"_id": 0}) or {}
    now = datetime.now(timezone.utc).isoformat()
    approved = body.get("approved", True)
    if approved:
        await db.cuti.update_one({"id": cuti_id},
            {"$set": {"status": "approved", "kabid_approved_by": user.user_id,
                      "kabid_approved_at": now, "kabid_note": body.get("note", "")}})
        c["status"] = "approved"
        background.add_task(_notify_cuti, "kabid_approved", c, emp)
    else:
        await db.cuti.update_one({"id": cuti_id},
            {"$set": {"status": "rejected", "rejected_reason": body.get("note", "Ditolak Kabid SDM"),
                      "kabid_approved_by": user.user_id, "kabid_approved_at": now}})
        c["status"] = "rejected"
        c["rejected_reason"] = body.get("note", "Ditolak Kabid SDM")
        background.add_task(_notify_cuti, "kabid_rejected", c, emp)
    return {"ok": True}


# ---------- Kehadiran Rekap ----------
@api_router.get("/employees/{emp_id}/kehadiran")
async def get_kehadiran(emp_id: str, tahun: Optional[int] = None, user: UserOut = Depends(current_user)):
    if user.role == "pegawai" and user.employee_id != emp_id:
        raise HTTPException(status_code=403, detail="Tidak berhak")
    tahun = tahun or datetime.now(timezone.utc).year
    docs = await db.cuti.find({"pegawai_id": emp_id, "status": "approved",
                                "tanggal_mulai": {"$gte": f"{tahun}-01-01", "$lte": f"{tahun}-12-31"}}, {"_id": 0}).to_list(500)
    by_bulan = {i: {"bulan": i, "cuti_tahunan": 0, "sakit": 0, "izin": 0, "total": 0} for i in range(1, 13)}
    for d in docs:
        try: m = int((d.get("tanggal_mulai") or "0000-00")[5:7])
        except Exception: continue
        if m not in by_bulan: continue
        hari = int(d.get("jumlah_hari", 0))
        by_bulan[m]["total"] += hari
        j = (d.get("jenis") or "").lower()
        if "cuti tahunan" in j: by_bulan[m]["cuti_tahunan"] += hari
        elif "sakit" in j: by_bulan[m]["sakit"] += hari
        else: by_bulan[m]["izin"] += hari
    return {"tahun": tahun, "per_bulan": list(by_bulan.values())}


@api_router.get("/reports/kehadiran/export")
async def export_kehadiran(tahun: Optional[int] = None, user: UserOut = Depends(require_approver)):
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill
    tahun = tahun or datetime.now(timezone.utc).year
    emps = await db.employees.find({}, {"_id": 0}).sort("nama", 1).to_list(5000)
    docs = await db.cuti.find({"status": "approved",
                               "tanggal_mulai": {"$gte": f"{tahun}-01-01", "$lte": f"{tahun}-12-31"}}, {"_id": 0}).to_list(20000)
    agg: dict = {}
    for d in docs:
        row = agg.setdefault(d["pegawai_id"], {})
        row[d["jenis"]] = row.get(d["jenis"], 0) + int(d.get("jumlah_hari", 0) or 0)
    hadir: dict = {}
    async for p in db.presensi.find({"tanggal": {"$regex": f"^{tahun}-"}}, {"_id": 0, "pegawai_id": 1, "terlambat": 1}):
        h = hadir.setdefault(p["pegawai_id"], [0, 0])
        h[0] += 1
        h[1] += 1 if p.get("terlambat") else 0
    wb = Workbook()
    ws = wb.active
    ws.title = f"Rekap Kehadiran {tahun}"
    ws.append([f"Rekap Kehadiran (Presensi & Cuti/Izin Disetujui) Tahun {tahun}"])
    ws["A1"].font = Font(bold=True, size=13)
    headers = ["No", "NIP", "Nama", "Unit", "Jabatan", "Hari Hadir", "Terlambat (kali)", *CUTI_JENIS, "Total Hari Cuti/Izin", "Kuota Cuti Tahunan", "Sisa Kuota"]
    ws.append(headers)
    for c in ws[2]:
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor="047857")
    for i, e in enumerate(emps, 1):
        row = agg.get(e["id"], {})
        kuota = int(e.get("kuota_cuti_tahunan", 12) or 12)
        per_jenis = [row.get(j, 0) for j in CUTI_JENIS]
        h = hadir.get(e["id"], [0, 0])
        ws.append([i, e.get("nip"), e.get("nama"), e.get("unit"), e.get("jabatan"), h[0], h[1], *per_jenis,
                   sum(per_jenis), kuota, max(0, kuota - row.get("Cuti Tahunan", 0))])
    for col, w in zip("ABCDEFGHIJKLMNO", [5, 22, 26, 16, 24, 11, 15, 13, 11, 11, 20, 12, 18, 18, 11]):
        ws.column_dimensions[col].width = w
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                             headers={"Content-Disposition": f"attachment; filename=rekap_kehadiran_{tahun}.xlsx"})


@api_router.get("/cuti/pending-count")
async def cuti_pending_count(user: UserOut = Depends(current_user)):
    atasan = 0
    subs = []
    if user.employee_id:
        subs = await db.employees.find({"atasan_langsung": user.employee_id}, {"_id": 0, "id": 1}).to_list(1000)
        if subs:
            atasan = await db.cuti.count_documents({"pegawai_id": {"$in": [s["id"] for s in subs]}, "status": "pending_atasan"})
    hr = await db.cuti.count_documents({"status": "pending_kabid"}) if user.role in ("admin", "kabid_sdm") else 0
    return {"count": atasan + hr, "atasan": atasan, "hr": hr, "is_atasan": bool(subs)}


@api_router.get("/employees/{emp_id}/struktur")
async def employee_struktur(emp_id: str, user: UserOut = Depends(current_user)):
    _only_self(user, emp_id)
    emp = await db.employees.find_one({"id": emp_id}, {"_id": 0})
    if not emp: raise HTTPException(status_code=404, detail="Tidak ditemukan")
    proj = {"_id": 0, "id": 1, "nama": 1, "jabatan": 1, "unit": 1, "atasan_langsung": 1}
    atasan = await db.employees.find_one({"id": emp.get("atasan_langsung")}, proj) if emp.get("atasan_langsung") else None
    atl_id = (emp.get("penilai_tier2") or "").strip() or (atasan.get("atasan_langsung") if atasan else None)
    atl = await db.employees.find_one({"id": atl_id}, proj) if atl_id else None
    bawahan = await db.employees.find({"atasan_langsung": emp_id}, proj).sort("nama", 1).to_list(500)
    direct_ids = {b["id"] for b in bawahan}
    bawahan_tl = await db.employees.find(
        {"penilai_tier2": emp_id, "id": {"$nin": list(direct_ids)}}, proj
    ).sort("nama", 1).to_list(500)
    return {
        "atasan_langsung": atasan,
        "atasan_tidak_langsung": atl,
        "bawahan": bawahan,
        "bawahan_tidak_langsung": bawahan_tl,
    }


async def _indirect_boss_id(emp: dict) -> str:
    if not emp.get("atasan_langsung"):
        return ""
    boss = await db.employees.find_one({"id": emp["atasan_langsung"]}, {"_id": 0, "atasan_langsung": 1})
    return (boss or {}).get("atasan_langsung") or ""


# ---------- Radar Penilaian ----------
@api_router.get("/employees/{emp_id}/penilaian/radar")
async def penilaian_radar(emp_id: str, periode: Optional[str] = None, user: UserOut = Depends(current_user)):
    if user.role == "pegawai" and user.employee_id != emp_id:
        raise HTTPException(status_code=403, detail="Tidak berhak")
    q = {"pegawai_id": emp_id}
    if periode: q["periode"] = periode
    p = await db.penilaian.find(q, {"_id": 0}).sort("created_at", -1).limit(1).to_list(1)
    if not p:
        return {"available": False, "aspek": []}
    pen = p[0]
    merged: dict = {}
    for a in pen.get("aspek_atasan", []):
        merged.setdefault(a["nama"], {"nama": a["nama"], "atasan": 0, "atasan_tidak_langsung": 0, "kabid_disiplin": 0})
        merged[a["nama"]]["atasan"] = float(a.get("nilai", 0) or 0)
    for a in pen.get("aspek_atasan_tidak_langsung", []):
        merged.setdefault(a["nama"], {"nama": a["nama"], "atasan": 0, "atasan_tidak_langsung": 0, "kabid_disiplin": 0})
        merged[a["nama"]]["atasan_tidak_langsung"] = float(a.get("nilai", 0) or 0)
    dk = float(pen.get("nilai_disiplin_kabid") or 0)
    if dk > 0:
        for nama, row in merged.items():
            if _is_disiplin(nama):
                row["kabid_disiplin"] = dk
    target = 7
    rows = list(merged.values())
    for r in rows:
        r["target"] = target
    below = [r["nama"] for r in rows
             if (r["atasan"] and r["atasan"] < target)
             or (r["atasan_tidak_langsung"] and r["atasan_tidak_langsung"] < target)
             or (r.get("kabid_disiplin") and r["kabid_disiplin"] < target)]
    return {"available": True, "periode": pen.get("periode"), "rata_akhir": pen.get("rata_akhir"),
             "aspek": rows, "target_min": target, "di_bawah_target": below}


@api_router.get("/cuti/pending-atasan")
async def pending_atasan(user: UserOut = Depends(current_user)):
    if not user.employee_id and user.role != "admin":
        return []
    subs = await db.employees.find({"atasan_langsung": user.employee_id}, {"_id": 0, "id": 1}).to_list(1000)
    ids = [s["id"] for s in subs]
    docs = await db.cuti.find({"pegawai_id": {"$in": ids}, "status": "pending_atasan"}, {"_id": 0}).to_list(500)
    emps = {e["id"]: e for e in await db.employees.find({"id": {"$in": ids}}, {"_id": 0, "id": 1, "nama": 1, "jabatan": 1}).to_list(1000)}
    for d in docs:
        d["pegawai"] = emps.get(d["pegawai_id"])
    return docs


# ==================== PENILAIAN PEGAWAI ====================
@api_router.get("/penilaian")
async def list_penilaian(pegawai_id: Optional[str] = None, user: UserOut = Depends(current_user)):
    q = {}
    if user.role not in HR_ROLES:
        visible = {user.employee_id} if user.employee_id else set()
        if user.employee_id:
            direct = [e["id"] for e in await db.employees.find({"atasan_langsung": user.employee_id}, {"_id": 0, "id": 1}).to_list(1000)]
            indirect = [e["id"] for e in await db.employees.find({"atasan_langsung": {"$in": direct}}, {"_id": 0, "id": 1}).to_list(1000)] if direct else []
            assigned = [e["id"] for e in await db.employees.find({"penilai_tier2": user.employee_id}, {"_id": 0, "id": 1}).to_list(1000)]
            visible |= set(direct) | set(indirect) | set(assigned)
        q["pegawai_id"] = {"$in": list(visible)}
    elif pegawai_id:
        q["pegawai_id"] = pegawai_id
    docs = await db.penilaian.find(q, {"_id": 0}).sort("created_at", -1).to_list(500)
    emp_ids = list({d["pegawai_id"] for d in docs})
    emps = {e["id"]: e for e in await db.employees.find({"id": {"$in": emp_ids}}, {"_id": 0}).to_list(2000)}
    boss_of = {e["id"]: e.get("atasan_langsung") for e in await db.employees.find({}, {"_id": 0, "id": 1, "atasan_langsung": 1}).to_list(5000)}
    # Preload presensi summary per (emp_id, year) for Kabid SDM / evaluators
    years = {str(d.get("periode") or "")[:4] for d in docs if str(d.get("periode") or "")[:4].isdigit()}
    if not years:
        years = {str(datetime.now(timezone.utc).year)}
    pres_map: dict = {}
    if emp_ids:
        async for pr in db.presensi.find({"pegawai_id": {"$in": emp_ids}}, {"_id": 0, "pegawai_id": 1, "tanggal": 1, "terlambat": 1, "jam_masuk": 1, "batas_masuk": 1}):
            yr = str(pr.get("tanggal") or "")[:4]
            if yr in years:
                stat = pres_map.setdefault((pr["pegawai_id"], yr), {"hadir": 0, "terlambat": 0, "menit_terlambat": 0})
                stat["hadir"] += 1
                if pr.get("terlambat"):
                    stat["terlambat"] += 1
                    stat["menit_terlambat"] += _menit_telat(pr.get("jam_masuk", ""), pr.get("batas_masuk", ""))
    for d in docs:
        d["pegawai"] = emps.get(d["pegawai_id"])
        indirect = boss_of.get(boss_of.get(d["pegawai_id"]) or "") or ""
        assigned = (emps.get(d["pegawai_id"]) or {}).get("penilai_tier2") or ""
        tier2_target = assigned or indirect
        d["can_tier2"] = d.get("status") != "selesai" and (
            user.role in ("admin", "kabid_sdm") or (bool(user.employee_id) and tier2_target == user.employee_id))
        d["can_disiplin_kabid"] = user.role == "kabid_sdm"
        d["can_delete"] = user.role in ("admin", "kabid_sdm") or (
            d.get("atasan_by") == user.user_id and d.get("status") != "selesai")
        yr = str(d.get("periode") or "")[:4]
        if not yr.isdigit():
            yr = str(datetime.now(timezone.utc).year)
        d["presensi_ringkas"] = pres_map.get((d["pegawai_id"], yr), {"hadir": 0, "terlambat": 0, "menit_terlambat": 0})
    return docs


@api_router.delete("/penilaian/{pid}")
async def delete_penilaian(pid: str, user: UserOut = Depends(current_user)):
    p = await db.penilaian.find_one({"id": pid}, {"_id": 0})
    if not p: raise HTTPException(status_code=404, detail="Tidak ditemukan")
    if user.role not in ("admin", "kabid_sdm") and not (p.get("atasan_by") == user.user_id and p.get("status") != "selesai"):
        raise HTTPException(status_code=403, detail="Tidak berhak menghapus penilaian ini")
    await db.penilaian.delete_one({"id": pid})
    return {"ok": True}


@api_router.delete("/cuti/{cuti_id}")
async def delete_cuti(cuti_id: str, user: UserOut = Depends(current_user)):
    c = await db.cuti.find_one({"id": cuti_id}, {"_id": 0})
    if not c: raise HTTPException(status_code=404, detail="Tidak ditemukan")
    own_pending = c["pegawai_id"] == user.employee_id and c["status"] in ("pending_atasan", "pending_kabid")
    if user.role not in ("admin", "kabid_sdm") and not own_pending:
        raise HTTPException(status_code=403, detail="Hanya pengajuan yang belum disetujui yang bisa dibatalkan")
    await db.cuti.delete_one({"id": cuti_id})
    return {"ok": True}


# ==================== PRESENSI (Fingerspot CSV) ====================
_DT_FORMATS = ["%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%d-%m-%Y %H:%M:%S", "%d-%m-%Y %H:%M",
               "%d/%m/%Y %H:%M:%S", "%d/%m/%Y %H:%M", "%Y/%m/%d %H:%M:%S", "%Y/%m/%d %H:%M"]
_D_FORMATS = ["%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%Y/%m/%d"]


def _parse_dt(s: str, fmts: list):
    s = (s or "").strip()
    for f in fmts:
        try: return datetime.strptime(s, f)
        except ValueError: continue
    return None


def _pick(row: dict, keys: list) -> str:
    for k in keys:
        if row.get(k): return row[k].strip()
    return ""


def _xlsx_rows(data: bytes) -> list:
    import zipfile
    import openpyxl
    src = zipfile.ZipFile(io.BytesIO(data))
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as dst:
        for it in src.infolist():
            b = src.read(it.filename)
            if it.filename.startswith("xl/worksheets/") and it.filename.endswith(".xml"):
                b = re.sub(rb"<pageMargins[^>]*/>", b"", b)
            dst.writestr(it.filename, b)
    buf.seek(0)
    rows = list(openpyxl.load_workbook(buf, read_only=True, data_only=True).active.iter_rows(values_only=True))
    if not rows:
        return []
    head = [str(h or "") for h in rows[0]]
    return [dict(zip(head, ["" if v is None else str(v) for v in r])) for r in rows[1:]]


async def _batas_fn(default: str):
    st = await db.settings.find_one({"_id": "app"}) or {}
    m = st.get("jam_masuk_jabatan") or {}
    return lambda jabatan: m.get((jabatan or "").strip()) or default


def _jam(v: str) -> str:
    m = re.match(r"^(\d{1,2}):(\d{2})", (v or "").strip())
    return f"{int(m.group(1)):02d}:{m.group(2)}" if m and int(m.group(1)) < 24 and int(m.group(2)) < 60 else ""


async def _apply_presensi_groups(groups: dict, batas, jabatan_of: dict, sumber: str = "fingerspot", extra_of: Optional[dict] = None) -> int:
    """Merge grouped scan logs into db.presensi while preserving earliest Masuk and latest Pulang."""
    now = datetime.now(timezone.utc).isoformat()
    for (emp_id, tgl), g in groups.items():
        old = await db.presensi.find_one({"pegawai_id": emp_id, "tanggal": tgl}, {"_id": 0}) or {}
        if old.get("jam_masuk"): g["in"].append(old["jam_masuk"])
        if old.get("jam_pulang"): g["out"].append(old["jam_pulang"])
        masuk = min(g["in"]) if g["in"] else (min(g["any"]) if g["any"] else "")
        outs = g["out"] or [t for t in g["any"] if t != masuk]
        pulang = max(outs) if outs else ""
        b = batas(jabatan_of.get(emp_id))
        update_doc = {
            "jam_masuk": masuk,
            "jam_pulang": pulang,
            "terlambat": bool(masuk) and masuk > b,
            "batas_masuk": b,
            "sumber": sumber,
            "imported_at": now,
        }
        if extra_of and (emp_id, tgl) in extra_of:
            for k, v in extra_of[(emp_id, tgl)].items():
                if v:
                    update_doc[k] = v
        await db.presensi.update_one(
            {"pegawai_id": emp_id, "tanggal": tgl},
            {"$set": update_doc, "$setOnInsert": {"id": str(uuid.uuid4())}},
            upsert=True,
        )
    return len(groups)


@api_router.post("/presensi/import")
async def import_presensi(file: UploadFile = File(...), jam_masuk: str = Query("07:30"),
                          user: UserOut = Depends(require_approver)):
    jam_masuk = _jam(jam_masuk)
    if not jam_masuk:
        raise HTTPException(status_code=400, detail="Format batas jam masuk harus HH:MM")
    data = await file.read()
    if data[:2] == b"PK":
        try:
            reader = _xlsx_rows(data)
        except Exception:
            raise HTTPException(status_code=400, detail="File Excel tidak dapat dibaca")
    else:
        raw = data.decode("utf-8-sig", errors="ignore")
        first = raw.splitlines()[0] if raw else ""
        delim = ";" if first.count(";") > first.count(",") else ("\t" if "\t" in first else ",")
        reader = csv.DictReader(io.StringIO(raw), delimiter=delim)
    emps = await db.employees.find({}, {"_id": 0, "id": 1, "nip": 1, "nama": 1, "pin_presensi": 1, "status_kepegawaian": 1, "jabatan": 1}).to_list(5000)
    by_pin = {str(e["pin_presensi"]).strip(): e["id"] for e in emps if e.get("pin_presensi")}
    by_nip = {str(e["nip"]).strip(): e["id"] for e in emps if e.get("nip")}
    by_nama = {e["nama"].strip().lower(): e["id"] for e in emps if e.get("nama")}
    jabatan_of = {e["id"]: e.get("jabatan") for e in emps}
    batas = await _batas_fn(jam_masuk)
    groups: dict = {}
    unmatched, errors = set(), []
    for i, r in enumerate(reader, start=2):
        row = {re.sub(r"[^a-z0-9]+", "_", (k or "").strip().lower()).strip("_"): (v or "") for k, v in r.items()}
        pin = _pick(row, ["pin", "emp_pin", "no_pin", "id_karyawan", "user_id", "id", "nip"])
        nama = _pick(row, ["nama", "name", "emp_name", "nama_karyawan"])
        emp_id = by_pin.get(pin) or by_nip.get(pin) or by_nama.get(nama.lower())
        if not emp_id:
            unmatched.add(f"{pin} {nama}".strip() or f"baris {i}")
            continue
        tipe = _pick(row, ["tipe_absensi", "tipe"]).lower()
        kind = "in" if "masuk" in tipe else ("out" if ("pulang" in tipe or "keluar" in tipe) else "any")
        found = {"in": [], "out": [], "any": []}
        scan = _parse_dt(_pick(row, ["scan_date", "scan", "tanggal_scan", "waktu_scan", "datetime", "waktu"]), _DT_FORMATS)
        if scan:
            tgl = scan.date().isoformat(); found[kind].append(scan.strftime("%H:%M"))
        else:
            d = _parse_dt(_pick(row, ["tanggal_absensi", "tanggal", "tgl", "date"])[:10], _D_FORMATS)
            if not d:
                errors.append(f"Baris {i}: tanggal tidak terbaca"); continue
            tgl = d.date().isoformat()
            for kk, keys in ((kind, ["jam_absensi", "jam"]), ("in", ["jam_masuk", "masuk", "scan_masuk", "check_in"]),
                             ("out", ["jam_pulang", "pulang", "scan_pulang", "check_out"])):
                v = _jam(_pick(row, keys))
                if v: found[kk].append(v)
        g = groups.setdefault((emp_id, tgl), {"in": [], "out": [], "any": []})
        for kk in found: g[kk] += found[kk]
    imported = await _apply_presensi_groups(groups, batas, jabatan_of, sumber="fingerspot")
    return {"imported": imported, "unmatched": sorted(unmatched)[:50], "unmatched_count": len(unmatched), "errors": errors[:50]}


# ==================== PIN PRESENSI MANAGEMENT (FINGERSPOT) ====================
@api_router.get("/employees-pins")
async def list_employee_pins(user: UserOut = Depends(require_admin)):
    """List all employees with current PIN Presensi (Fingerspot) for inline editing."""
    emps = await db.employees.find({}, {
        "_id": 0, "id": 1, "nip": 1, "nama": 1, "jabatan": 1, "unit": 1, "status_kepegawaian": 1, "pin_presensi": 1
    }).sort("nama", 1).to_list(5000)
    for e in emps:
        if "pin_presensi" not in e or e["pin_presensi"] is None:
            e["pin_presensi"] = ""
    return emps


@api_router.patch("/employees/{emp_id}/pin")
async def update_employee_pin(emp_id: str, body: dict, user: UserOut = Depends(require_admin)):
    """Update single employee PIN Presensi (Admin & Kabid SDM)."""
    pin = str(body.get("pin_presensi", "")).strip()
    res = await db.employees.update_one(
        {"id": emp_id},
        {"$set": {"pin_presensi": pin, "updated_at": datetime.now(timezone.utc).isoformat()}}
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Pegawai tidak ditemukan")
    reproc = await _reprocess_fingerspot_logs()
    return {"ok": True, "id": emp_id, "pin_presensi": pin, "processed_days": reproc["processed_days"]}


@api_router.post("/employees/bulk-pin")
async def bulk_update_pins(body: dict, user: UserOut = Depends(require_admin)):
    """Update PIN Presensi for multiple employees at once.
    Accepts:
      {"items": [{"id": "...", "pin_presensi": "..."}, ...]}
      OR
      {"updates": {"emp_id_1": "101", "emp_id_2": "102"}}
    """
    items = body.get("items")
    if items is None and "updates" in body and isinstance(body["updates"], dict):
        items = [{"id": k, "pin_presensi": v} for k, v in body["updates"].items()]
    if not items or not isinstance(items, list):
        raise HTTPException(status_code=400, detail="Data pembaruan PIN tidak valid")

    now = datetime.now(timezone.utc).isoformat()
    updated = 0
    for it in items:
        emp_id = it.get("id")
        pin = str(it.get("pin_presensi", "")).strip()
        if not emp_id:
            continue
        res = await db.employees.update_one(
            {"id": emp_id},
            {"$set": {"pin_presensi": pin, "updated_at": now}}
        )
        if res.modified_count > 0:
            updated += 1
    reproc = await _reprocess_fingerspot_logs()
    return {"ok": True, "updated": updated, "processed_days": reproc["processed_days"]}


@api_router.get("/employees/pin-template")
async def download_pin_template(user: UserOut = Depends(require_admin)):
    """Download Excel template (.xlsx) with employee names and NIPs to map Fingerspot PINs."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Mapping PIN Presensi"
    headers = ["ID Pegawai", "NIP", "Nama Pegawai", "Jabatan", "Unit", "PIN Presensi"]
    ws.append(headers)

    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill(start_color="047857", end_color="047857", fill_type="solid")

    emps = await db.employees.find({}, {
        "_id": 0, "id": 1, "nip": 1, "nama": 1, "jabatan": 1, "unit": 1, "pin_presensi": 1
    }).sort("nama", 1).to_list(5000)

    for e in emps:
        ws.append([
            e.get("id", ""),
            str(e.get("nip", "")),
            e.get("nama", ""),
            e.get("jabatan", ""),
            e.get("unit", ""),
            str(e.get("pin_presensi") or "")
        ])

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=template_mapping_pin_presensi.xlsx"}
    )


@api_router.post("/employees/import-pin")
async def import_pin_file(file: UploadFile = File(...), user: UserOut = Depends(require_admin)):
    """Import employee PIN Presensi mapping from Excel (.xlsx) or CSV file."""
    data = await file.read()
    if data[:2] == b"PK":
        try:
            reader = _xlsx_rows(data)
        except Exception:
            raise HTTPException(status_code=400, detail="File Excel tidak dapat dibaca")
    else:
        raw = data.decode("utf-8-sig", errors="ignore")
        first = raw.splitlines()[0] if raw else ""
        delim = ";" if first.count(";") > first.count(",") else ("\t" if "\t" in first else ",")
        reader = list(csv.DictReader(io.StringIO(raw), delimiter=delim))

    emps = await db.employees.find({}, {"_id": 0, "id": 1, "nip": 1, "nama": 1}).to_list(5000)
    by_id = {e["id"]: e["id"] for e in emps}
    by_nip = {str(e.get("nip", "")).strip(): e["id"] for e in emps if e.get("nip")}
    by_nama = {e["nama"].strip().lower(): e["id"] for e in emps if e.get("nama")}

    now = datetime.now(timezone.utc).isoformat()
    updated = 0
    unmatched = []

    for i, r in enumerate(reader, start=2):
        row = {re.sub(r"[^a-z0-9]+", "_", (k or "").strip().lower()).strip("_"): (v or "") for k, v in r.items()}
        pin = _pick(row, ["pin_presensi", "pin", "no_pin", "id_mesin", "user_id", "pin_baru", "id_karyawan"])
        if not pin and "pin" in row:
            pin = row["pin"]

        emp_key = _pick(row, ["id_pegawai", "employee_id", "id"])
        nip_val = _pick(row, ["nip", "nik"])
        nama_val = _pick(row, ["nama_pegawai", "nama", "name", "emp_name"])

        matched_id = by_id.get(emp_key) or by_nip.get(str(nip_val).strip()) or by_nama.get(nama_val.strip().lower())

        if not matched_id:
            lbl = f"{nip_val} {nama_val}".strip() or f"Baris {i}"
            unmatched.append(lbl)
            continue

        if not pin:
            continue

        clean_pin = str(pin).strip()
        if clean_pin.endswith(".0"):
            clean_pin = clean_pin[:-2]

        res = await db.employees.update_one(
            {"id": matched_id},
            {"$set": {"pin_presensi": clean_pin, "updated_at": now}}
        )
        if res.modified_count > 0:
            updated += 1

    reproc = await _reprocess_fingerspot_logs()
    return {
        "ok": True,
        "updated": updated,
        "processed_days": reproc["processed_days"],
        "unmatched": sorted(set(unmatched))[:50],
        "unmatched_count": len(unmatched)
    }


@api_router.post("/presensi")
async def save_presensi_manual(body: dict, user: UserOut = Depends(require_approver)):
    emp = await db.employees.find_one({"id": body.get("pegawai_id")}, {"_id": 0})
    if not emp:
        raise HTTPException(status_code=404, detail="Pegawai tidak ditemukan")
    tgl = _parse_dt(str(body.get("tanggal") or ""), ["%Y-%m-%d"])
    masuk, pulang = _jam(str(body.get("jam_masuk") or "")), _jam(str(body.get("jam_pulang") or ""))
    if not tgl or not (masuk or pulang):
        raise HTTPException(status_code=400, detail="Tanggal dan minimal satu jam (HH:MM) wajib diisi")
    b = (await _batas_fn("07:30"))(emp.get("jabatan"))
    key = {"pegawai_id": emp["id"], "tanggal": tgl.date().isoformat()}
    await db.presensi.update_one(key, {
        "$set": {"jam_masuk": masuk, "jam_pulang": pulang, "terlambat": bool(masuk) and masuk > b, "batas_masuk": b,
                 "sumber": "manual", "edited_by": user.user_id, "edited_at": datetime.now(timezone.utc).isoformat()},
        "$setOnInsert": {"id": str(uuid.uuid4())}}, upsert=True)
    return await db.presensi.find_one(key, {"_id": 0})


@api_router.put("/presensi/{pid}")
async def edit_presensi(pid: str, body: dict, user: UserOut = Depends(require_approver)):
    old = await db.presensi.find_one({"id": pid}, {"_id": 0})
    if not old:
        raise HTTPException(status_code=404, detail="Tidak ditemukan")
    masuk, pulang = _jam(str(body.get("jam_masuk") or "")), _jam(str(body.get("jam_pulang") or ""))
    if not (masuk or pulang):
        raise HTTPException(status_code=400, detail="Minimal satu jam (HH:MM) wajib diisi")
    b = old.get("batas_masuk") or "07:30"
    await db.presensi.update_one({"id": pid}, {"$set": {
        "jam_masuk": masuk, "jam_pulang": pulang, "terlambat": bool(masuk) and masuk > b,
        "edited_by": user.user_id, "edited_at": datetime.now(timezone.utc).isoformat()}})
    return await db.presensi.find_one({"id": pid}, {"_id": 0})


@api_router.get("/presensi")
async def list_presensi(bulan: Optional[str] = None, pegawai_id: Optional[str] = None,
                        user: UserOut = Depends(current_user)):
    q: dict = {}
    if user.role not in ("admin", "kabid_sdm"):
        q["pegawai_id"] = user.employee_id or "-"
    elif pegawai_id:
        q["pegawai_id"] = pegawai_id
    if bulan:
        q["tanggal"] = {"$regex": f"^{re.escape(bulan)}"}
    docs = await db.presensi.find(q, {"_id": 0}).sort("tanggal", -1).to_list(5000)
    emps = {e["id"]: e for e in await db.employees.find({}, {"_id": 0, "id": 1, "nama": 1, "unit": 1}).to_list(5000)}
    for d in docs:
        d["pegawai"] = emps.get(d["pegawai_id"])
        d["menit_terlambat"] = _menit_telat(d.get("jam_masuk", ""), d.get("batas_masuk", "")) if d.get("terlambat") else 0
    return docs


def _menit_telat(masuk: str, batas: str) -> int:
    if not masuk or not batas or masuk <= batas:
        return 0
    h1, m1 = map(int, masuk.split(":")); h2, m2 = map(int, batas.split(":"))
    return (h1 * 60 + m1) - (h2 * 60 + m2)


@api_router.get("/employees/{emp_id}/presensi-summary")
async def presensi_summary(emp_id: str, tahun: Optional[int] = None, user: UserOut = Depends(current_user)):
    if user.role not in ("admin", "kabid_sdm") and user.employee_id != emp_id:
        raise HTTPException(status_code=403, detail="Tidak berhak")
    tahun = tahun or datetime.now(timezone.utc).year
    rows = {m: {"bulan": m, "hadir": 0, "terlambat": 0, "menit_terlambat": 0} for m in range(1, 13)}
    async for p in db.presensi.find({"pegawai_id": emp_id, "tanggal": {"$regex": f"^{tahun}-"}}, {"_id": 0}):
        r = rows[int(p["tanggal"][5:7])]
        r["hadir"] += 1
        if p.get("terlambat"):
            r["terlambat"] += 1
            r["menit_terlambat"] += _menit_telat(p.get("jam_masuk", ""), p.get("batas_masuk", ""))
    per_bulan = list(rows.values())
    return {"tahun": tahun, "per_bulan": per_bulan,
            "total_hadir": sum(r["hadir"] for r in per_bulan),
            "total_terlambat": sum(r["terlambat"] for r in per_bulan),
            "total_menit_terlambat": sum(r["menit_terlambat"] for r in per_bulan)}


@api_router.delete("/presensi/{pid}")
async def delete_presensi(pid: str, user: UserOut = Depends(require_approver)):
    res = await db.presensi.delete_one({"id": pid})
    if not res.deleted_count:
        raise HTTPException(status_code=404, detail="Tidak ditemukan")
    return {"ok": True}


# ==================== FINGERSPOT.IO PUSH SERVER (HEADLESS) ====================
_fingerspot_sync_lock = asyncio.Lock()
_fingerspot_bg_task: Optional[asyncio.Task] = None
_FPS_HEADERS = {"User-Agent": "Mozilla/5.0", "Content-Type": "application/json"}
_FPS_VERIFY_LABELS = {1: "Sidik Jari", 2: "Password", 3: "Kartu", 4: "Wajah", 5: "App / GPS"}
_FPS_SCAN_LABELS = {0: "Masuk", 1: "Pulang", 2: "Istirahat Keluar", 3: "Istirahat Masuk", 4: "Lembur Masuk", 5: "Lembur Pulang"}


async def _fingerspot_check_apikey(apikey: str) -> dict:
    clean_key = (apikey or "").strip()
    if not clean_key:
        raise HTTPException(status_code=400, detail="API Key Fingerspot.io wajib diisi")
    url = f"https://fingerspot.io/customer/check_apikey_fps?apikey={clean_key}"
    try:
        async with httpx.AsyncClient(timeout=15.0, follow_redirects=True) as hc:
            r = await hc.get(url, headers=_FPS_HEADERS)
        data = r.json()
    except Exception as ex:
        raise HTTPException(status_code=502, detail=f"Gagal menghubungi server Fingerspot.io: {ex}")
    if not data.get("success"):
        raise HTTPException(status_code=400, detail=data.get("message") or "API Key Fingerspot.io tidak valid")
    info = data.get("data") or {}
    return {
        "company_id": info.get("company_id"),
        "company_name": info.get("company_name") or "",
        "device_port": int(info.get("device_port") or 8010),
        "due_date": info.get("due_date") or "",
        "limit_push_server": int(info.get("limit_push_server") or 0),
        "limit_push_server_gps": int(info.get("limit_push_server_gps") or 0),
    }


async def _fingerspot_ack(apikey: str, device_port: int, quee_id) -> bool:
    if not quee_id:
        return False
    for port in dict.fromkeys([int(device_port or 8010), 8015]):
        url = f"http://fdevice.com:{port}/cronjob/fps_response?apikey={apikey}&quee_id={quee_id}"
        try:
            async with httpx.AsyncClient(timeout=8.0, follow_redirects=True) as hc:
                r = await hc.get(url, headers=_FPS_HEADERS)
            if r.status_code == 200:
                return True
        except Exception:
            continue
    return False


async def _reprocess_fingerspot_logs(jam_masuk_default: Optional[str] = None) -> dict:
    """Match all fingerspot_logs against employee PIN/NIP and upsert into db.presensi."""
    st = await db.settings.find_one({"_id": "app"}) or {}
    jam_default = _jam(jam_masuk_default or st.get("fingerspot_jam_masuk_default") or "07:30") or "07:30"
    emps = await db.employees.find(
        {}, {"_id": 0, "id": 1, "nip": 1, "nama": 1, "pin_presensi": 1, "jabatan": 1}
    ).to_list(5000)
    by_pin = {str(e["pin_presensi"]).strip(): e["id"] for e in emps if e.get("pin_presensi")}
    by_nip = {str(e["nip"]).strip(): e["id"] for e in emps if e.get("nip")}
    jabatan_of = {e["id"]: e.get("jabatan") for e in emps}
    batas = await _batas_fn(jam_default)

    logs = await db.fingerspot_logs.find({}, {"_id": 0}).sort("attlog", 1).to_list(20000)
    groups: dict = {}
    extra_of: dict = {}
    unmatched_pins = set()
    matched_count = 0

    for lg in logs:
        pin = str(lg.get("pin") or "").strip()
        emp_id = by_pin.get(pin) or by_nip.get(pin)
        if not emp_id:
            if lg.get("matched") is not False:
                await db.fingerspot_logs.update_one(
                    {"pin": lg.get("pin"), "attlog": lg.get("attlog"), "cloud_id": lg.get("cloud_id")},
                    {"$set": {"matched": False, "pegawai_id": ""}}
                )
            if pin:
                unmatched_pins.add(pin)
            continue

        matched_count += 1
        if lg.get("pegawai_id") != emp_id or not lg.get("matched"):
            await db.fingerspot_logs.update_one(
                {"pin": lg.get("pin"), "attlog": lg.get("attlog"), "cloud_id": lg.get("cloud_id")},
                {"$set": {"matched": True, "pegawai_id": emp_id}}
            )

        tgl = lg.get("tanggal")
        jam = lg.get("jam")
        if not tgl or not jam:
            continue

        try:
            sc = int(lg.get("status_scan")) if lg.get("status_scan") is not None else -1
        except (TypeError, ValueError):
            sc = -1
        kind = "in" if sc in (0, 3, 4) else ("out" if sc in (1, 2, 5) else "any")

        g = groups.setdefault((emp_id, tgl), {"in": [], "out": [], "any": []})
        g[kind].append(jam)

        ex = extra_of.setdefault((emp_id, tgl), {})
        if lg.get("cloud_id"):
            ex["device_id"] = lg["cloud_id"]
        if lg.get("address"):
            ex["lokasi"] = lg["address"]

    processed_days = await _apply_presensi_groups(groups, batas, jabatan_of, sumber="fingerspot_push", extra_of=extra_of)
    return {
        "total_logs": len(logs),
        "matched_logs": matched_count,
        "processed_days": processed_days,
        "unmatched_pins": sorted(unmatched_pins)[:50],
        "unmatched_count": len(unmatched_pins),
    }


async def _fingerspot_sync_once() -> dict:
    """Pull queued scan logs from Fingerspot Push Server HTTP endpoint, store safely, ack, and process."""
    async with _fingerspot_sync_lock:
        st = await db.settings.find_one({"_id": "app"}) or {}
        apikey = (st.get("fingerspot_api_key") or FINGERSPOT_API_KEY or "").strip()
        if not apikey:
            return {"ok": False, "message": "API Key Fingerspot.io belum dikonfigurasi"}

        device_port = int(st.get("fingerspot_device_port") or 0)
        if not device_port:
            info = await _fingerspot_check_apikey(apikey)
            device_port = info["device_port"]
            await db.settings.update_one({"_id": "app"}, {"$set": {
                "fingerspot_device_port": device_port,
                "fingerspot_company_id": info["company_id"],
                "fingerspot_company_name": info["company_name"],
            }}, upsert=True)

        url = f"http://fdevice.com:{device_port}/cronjob/fps?apikey={apikey}"
        now_iso = datetime.now(timezone.utc).isoformat()
        try:
            async with httpx.AsyncClient(timeout=20.0, follow_redirects=True) as hc:
                r = await hc.get(url, headers=_FPS_HEADERS)
            payload = r.json()
        except Exception as ex:
            msg = f"Gagal tarik data dari fdevice.com:{device_port} — {ex}"
            await db.settings.update_one({"_id": "app"}, {"$set": {
                "fingerspot_last_sync_at": now_iso,
                "fingerspot_last_sync_status": "error",
                "fingerspot_last_sync_message": msg,
            }}, upsert=True)
            return {"ok": False, "message": msg}

        if not payload.get("success"):
            msg = payload.get("message") or "Respon Fingerspot.io gagal"
            await db.settings.update_one({"_id": "app"}, {"$set": {
                "fingerspot_last_sync_at": now_iso,
                "fingerspot_last_sync_status": "error",
                "fingerspot_last_sync_message": msg,
            }}, upsert=True)
            return {"ok": False, "message": msg}

        attlog = payload.get("attlog") or []
        raw_qids = payload.get("quee_id")
        if isinstance(raw_qids, list):
            qids = raw_qids
        elif raw_qids is not None:
            qids = [raw_qids] * len(attlog)
        else:
            qids = [None] * len(attlog)

        auto_ack = st.get("fingerspot_auto_ack", True)
        fetched = 0
        acked = 0

        for idx, item in enumerate(attlog):
            pin = str(item.get("pin") or "").strip()
            attlog_str = str(item.get("attlog") or "").strip()
            cloud_id = str(item.get("cloud_id") or "").strip()
            dt = _parse_dt(attlog_str, _DT_FORMATS)
            if not pin or not dt:
                continue

            doc_key = {"pin": pin, "attlog": attlog_str, "cloud_id": cloud_id}
            qid = qids[idx] if idx < len(qids) else None
            await db.fingerspot_logs.update_one(
                doc_key,
                {
                    "$set": {
                        "tanggal": dt.date().isoformat(),
                        "jam": dt.strftime("%H:%M"),
                        "verify": item.get("verify"),
                        "status_scan": item.get("status_scan"),
                        "latitude": str(item.get("latitude") or ""),
                        "longitude": str(item.get("longitude") or ""),
                        "address": str(item.get("address") or ""),
                        "quee_id": qid,
                        "synced_at": now_iso,
                    },
                    "$setOnInsert": {"id": str(uuid.uuid4()), "matched": False, "pegawai_id": ""},
                },
                upsert=True,
            )
            fetched += 1
            if auto_ack and qid:
                if await _fingerspot_ack(apikey, device_port, qid):
                    acked += 1

        reproc = await _reprocess_fingerspot_logs(st.get("fingerspot_jam_masuk_default") or "07:30")
        msg = f"Tarik {fetched} log baru (ack {acked}), {reproc['processed_days']} hari presensi diproses"
        await db.settings.update_one({"_id": "app"}, {"$set": {
            "fingerspot_last_sync_at": now_iso,
            "fingerspot_last_sync_status": "ok",
            "fingerspot_last_sync_message": msg,
        }}, upsert=True)
        return {"ok": True, "fetched": fetched, "acked": acked, "message": msg, **reproc}


async def _fingerspot_sync_loop():
    """Background loop to keep attendance synced in near real-time from Fingerspot Push Server."""
    await asyncio.sleep(5)
    while True:
        interval = 60
        try:
            st = await db.settings.find_one({"_id": "app"}) or {}
            interval = max(15, int(st.get("fingerspot_sync_interval") or 60))
            apikey = (st.get("fingerspot_api_key") or FINGERSPOT_API_KEY or "").strip()
            enabled = st.get("fingerspot_enabled", bool(apikey))
            if enabled and apikey:
                await _fingerspot_sync_once()
        except asyncio.CancelledError:
            break
        except Exception as ex:
            logger.warning(f"Fingerspot background sync error: {ex}")
        await asyncio.sleep(interval)


@api_router.get("/presensi/fingerspot/config")
async def get_fingerspot_config(user: UserOut = Depends(require_admin)):
    st = await db.settings.find_one({"_id": "app"}) or {}
    apikey = (st.get("fingerspot_api_key") or FINGERSPOT_API_KEY or "").strip()
    total_logs = await db.fingerspot_logs.count_documents({})
    unmatched_logs = await db.fingerspot_logs.count_documents({"matched": False})
    unmatched_pins = await db.fingerspot_logs.distinct("pin", {"matched": False})
    return {
        "api_key": apikey,
        "enabled": st.get("fingerspot_enabled", bool(apikey)),
        "auto_ack": st.get("fingerspot_auto_ack", True),
        "sync_interval": int(st.get("fingerspot_sync_interval") or 60),
        "jam_masuk_default": st.get("fingerspot_jam_masuk_default") or "07:30",
        "device_port": int(st.get("fingerspot_device_port") or 8010),
        "company_id": st.get("fingerspot_company_id") or "",
        "company_name": st.get("fingerspot_company_name") or "",
        "due_date": st.get("fingerspot_due_date") or "",
        "last_sync_at": st.get("fingerspot_last_sync_at") or "",
        "last_sync_status": st.get("fingerspot_last_sync_status") or "",
        "last_sync_message": st.get("fingerspot_last_sync_message") or "",
        "total_logs": total_logs,
        "unmatched_logs": unmatched_logs,
        "unmatched_pins": sorted([p for p in unmatched_pins if p])[:50],
    }


@api_router.put("/presensi/fingerspot/config")
async def put_fingerspot_config(body: dict, user: UserOut = Depends(require_admin)):
    apikey = (body.get("api_key") or "").strip()
    enabled = bool(body.get("enabled", True))
    auto_ack = bool(body.get("auto_ack", True))
    interval = max(15, min(3600, int(body.get("sync_interval") or 60)))
    jam_default = _jam(str(body.get("jam_masuk_default") or "07:30")) or "07:30"

    update = {
        "fingerspot_api_key": apikey,
        "fingerspot_enabled": enabled,
        "fingerspot_auto_ack": auto_ack,
        "fingerspot_sync_interval": interval,
        "fingerspot_jam_masuk_default": jam_default,
    }
    if apikey:
        info = await _fingerspot_check_apikey(apikey)
        update.update({
            "fingerspot_company_id": info["company_id"],
            "fingerspot_company_name": info["company_name"],
            "fingerspot_device_port": info["device_port"],
            "fingerspot_due_date": info["due_date"],
        })
    else:
        update["fingerspot_enabled"] = False

    await db.settings.update_one({"_id": "app"}, {"$set": update}, upsert=True)
    return await get_fingerspot_config(user)


@api_router.post("/presensi/fingerspot/sync")
async def trigger_fingerspot_sync(user: UserOut = Depends(require_admin)):
    res = await _fingerspot_sync_once()
    if not res.get("ok"):
        raise HTTPException(status_code=400, detail=res.get("message") or "Gagal sinkronisasi Fingerspot")
    return res


@api_router.post("/presensi/fingerspot/reprocess")
async def reprocess_fingerspot(user: UserOut = Depends(require_admin)):
    return await _reprocess_fingerspot_logs()


@api_router.get("/presensi/fingerspot/logs")
async def list_fingerspot_logs(limit: int = Query(100, ge=1, le=500), user: UserOut = Depends(require_admin)):
    logs = await db.fingerspot_logs.find({}, {"_id": 0}).sort("attlog", -1).limit(limit).to_list(limit)
    emps = {e["id"]: e for e in await db.employees.find({}, {"_id": 0, "id": 1, "nama": 1, "nip": 1, "unit": 1}).to_list(5000)}
    for lg in logs:
        emp = emps.get(lg.get("pegawai_id"))
        lg["pegawai_nama"] = emp.get("nama") if emp else ""
        lg["pegawai_unit"] = emp.get("unit") if emp else ""
        try:
            lg["verify_label"] = _FPS_VERIFY_LABELS.get(int(lg.get("verify")), str(lg.get("verify") or "-"))
        except (TypeError, ValueError):
            lg["verify_label"] = str(lg.get("verify") or "-")
        try:
            lg["status_label"] = _FPS_SCAN_LABELS.get(int(lg.get("status_scan")), f"Scan ({lg.get('status_scan')})")
        except (TypeError, ValueError):
            lg["status_label"] = "-"
    return logs


@api_router.get("/reports/lateness-monthly")
async def lateness_monthly(bulan: str, user: UserOut = Depends(require_approver)):
    """Monthly lateness ranking per unit (and top late employees) to spot attendance issues."""
    tahun, bl = _parse_bulan(bulan)
    emps = {e["id"]: e for e in await db.employees.find(
        {}, {"_id": 0, "id": 1, "nama": 1, "unit": 1, "nip": 1}).to_list(5000)}
    by_unit: dict = {}
    by_emp: dict = {}
    async for p in db.presensi.find({"tanggal": {"$regex": f"^{tahun}-{bl:02d}"}}, {"_id": 0}):
        emp = emps.get(p["pegawai_id"])
        if not emp:
            continue
        unit = emp.get("unit") or "-"
        late = bool(p.get("terlambat"))
        menit = _menit_telat(p.get("jam_masuk", ""), p.get("batas_masuk", "")) if late else 0
        u = by_unit.setdefault(unit, {"unit": unit, "hadir": 0, "terlambat": 0, "menit_terlambat": 0, "_peg": set()})
        u["hadir"] += 1
        u["_peg"].add(p["pegawai_id"])
        er = by_emp.setdefault(p["pegawai_id"], {"pegawai_id": p["pegawai_id"], "nama": emp.get("nama"),
                                                  "nip": emp.get("nip"), "unit": unit,
                                                  "hadir": 0, "terlambat": 0, "menit_terlambat": 0})
        er["hadir"] += 1
        if late:
            u["terlambat"] += 1
            u["menit_terlambat"] += menit
            er["terlambat"] += 1
            er["menit_terlambat"] += menit
    per_unit = []
    for u in by_unit.values():
        u["jumlah_pegawai"] = len(u.pop("_peg"))
        u["persen_terlambat"] = round(100 * u["terlambat"] / u["hadir"], 1) if u["hadir"] else 0
        per_unit.append(u)
    per_unit.sort(key=lambda x: (-x["terlambat"], -x["menit_terlambat"], x["unit"]))
    per_emp = sorted(by_emp.values(), key=lambda x: (-x["terlambat"], -x["menit_terlambat"]))
    return {
        "bulan": bulan,
        "per_unit": per_unit,
        "per_pegawai": [e for e in per_emp if e["terlambat"] > 0][:20],
        "total_terlambat": sum(u["terlambat"] for u in per_unit),
        "total_hadir": sum(u["hadir"] for u in per_unit),
    }


@api_router.get("/reports/lateness-monthly/export")
async def lateness_export(bulan: str, user: UserOut = Depends(require_approver)):
    rec = await lateness_monthly(bulan, user)
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill
    wb = Workbook()
    ws = wb.active
    ws.title = "Rekap Terlambat"
    ws.append([f"REKAP KETERLAMBATAN BULANAN — {bulan}"])
    ws["A1"].font = Font(bold=True, size=13)
    ws.append([])
    ws.append(["Ranking Unit (terbanyak terlambat)"])
    ws.append(["#", "Unit", "Hadir", "Terlambat", "% Telat", "Total Menit", "Jumlah Pegawai"])
    for c in ws[4]:
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor="047857")
    for i, u in enumerate(rec["per_unit"], 1):
        ws.append([i, u["unit"], u["hadir"], u["terlambat"], u["persen_terlambat"], u["menit_terlambat"], u["jumlah_pegawai"]])
    ws.append([])
    ws.append(["Pegawai Paling Sering Terlambat"])
    ws.append(["#", "Nama", "NIP", "Unit", "Terlambat", "Total Menit"])
    for i, e in enumerate(rec["per_pegawai"], 1):
        ws.append([i, e["nama"], e["nip"], e["unit"], e["terlambat"], e["menit_terlambat"]])
    for col, w in zip("ABCDEFG", [5, 28, 10, 12, 10, 14, 16]):
        ws.column_dimensions[col].width = w
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                             headers={"Content-Disposition": f"attachment; filename=rekap_terlambat_{bulan}.xlsx"})


def _is_disiplin(nama: str) -> bool:
    s = (nama or "").lower()
    return any(k in s for k in ("disiplin", "kehadiran", "keterlambatan"))


async def _aspek_nilai(given: Optional[list], allow_skip_disiplin: bool = False) -> list:
    st = await db.settings.find_one({"_id": "app"}) or {}
    nilai = {a.get("nama"): a.get("nilai") for a in (given or []) if isinstance(a, dict)}
    try:
        aspek = [{"nama": n, "nilai": float(nilai.get(n) or 0)} for n in (st.get("aspek_penilaian") or DEFAULT_ASPEK)]
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="Nilai aspek harus angka")
    for a in aspek:
        if allow_skip_disiplin and _is_disiplin(a["nama"]) and a["nilai"] == 0:
            continue
        if not 1 <= a["nilai"] <= 10:
            raise HTTPException(status_code=400, detail=f"Aspek '{a['nama']}' wajib dinilai dengan skala 1-10")
    return aspek


def _compute_penilaian_scores(doc: dict) -> dict:
    v1_map = {a["nama"]: float(a.get("nilai", 0) or 0) for a in (doc.get("aspek_atasan") or [])}
    v2_map = {a["nama"]: float(a.get("nilai", 0) or 0) for a in (doc.get("aspek_atasan_tidak_langsung") or [])}
    dk = float(doc.get("nilai_disiplin_kabid") or 0)

    v1_vals = [v for v in v1_map.values() if v > 0]
    v2_vals = [v for v in v2_map.values() if v > 0]
    rata_atasan = round(sum(v1_vals) / len(v1_vals), 2) if v1_vals else 0
    rata_2 = round(sum(v2_vals) / len(v2_vals), 2) if v2_vals else 0

    all_names = list(dict.fromkeys(list(v1_map.keys()) + list(v2_map.keys())))
    per_aspek = []
    for n in all_names:
        vals = [v for v in (v1_map.get(n, 0), v2_map.get(n, 0)) if v > 0]
        if _is_disiplin(n) and dk > 0:
            vals.append(dk)
        if vals:
            per_aspek.append(sum(vals) / len(vals))
    rata_akhir = round(sum(per_aspek) / len(per_aspek), 2) if per_aspek else 0
    return {"rata_atasan": rata_atasan, "rata_atasan_tidak_langsung": rata_2, "rata_akhir": rata_akhir}


@api_router.post("/penilaian")
async def create_penilaian(body: dict, background: BackgroundTasks, user: UserOut = Depends(current_user)):
    pegawai_id = body.get("pegawai_id")
    if not pegawai_id: raise HTTPException(status_code=400, detail="Pegawai wajib diisi")
    emp = await db.employees.find_one({"id": pegawai_id}, {"_id": 0})
    if not emp: raise HTTPException(status_code=404, detail="Pegawai tidak ditemukan")
    if user.role not in ("admin", "kabid_sdm") and (not user.employee_id or emp.get("atasan_langsung") != user.employee_id):
        raise HTTPException(status_code=403, detail="Bukan atasan langsung pegawai ini")
    is_kabid = user.role == "kabid_sdm"
    aspek = await _aspek_nilai(body.get("aspek"), allow_skip_disiplin=not is_kabid)
    disiplin_val = next((float(a["nilai"]) for a in aspek if _is_disiplin(a["nama"]) and float(a["nilai"]) > 0), 0) if is_kabid else 0
    doc = {
        "id": str(uuid.uuid4()),
        "pegawai_id": pegawai_id,
        "periode": body.get("periode", str(datetime.now(timezone.utc).year)),
        "aspek_atasan": aspek,
        "rata_atasan": 0,
        "catatan_atasan": body.get("catatan", ""),
        "atasan_by": user.user_id, "atasan_name": user.name,
        "atasan_at": datetime.now(timezone.utc).isoformat(),
        "aspek_atasan_tidak_langsung": [],
        "rata_atasan_tidak_langsung": 0,
        "catatan_atasan_tidak_langsung": "",
        "nilai_disiplin_kabid": disiplin_val,
        "catatan_disiplin_kabid": body.get("catatan_disiplin", "") if is_kabid else "",
        "disiplin_by": user.user_id if disiplin_val > 0 else "",
        "disiplin_name": user.name if disiplin_val > 0 else "",
        "disiplin_at": datetime.now(timezone.utc).isoformat() if disiplin_val > 0 else "",
        "rata_akhir": 0,
        "status": "penilaian_1_selesai",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    doc.update(_compute_penilaian_scores(doc))
    await db.penilaian.insert_one(doc)
    doc.pop("_id", None)
    background.add_task(_notify_tier2, emp, doc)
    return doc


async def _notify_tier2(emp: dict, pen: dict):
    """Email the assigned Tier-2 evaluator (or indirect boss) that a penilaian awaits them."""
    if not EMAIL_KEY:
        return
    target_id = (emp.get("penilai_tier2") or "") or await _indirect_boss_id(emp)
    if not target_id:
        return
    t = await db.employees.find_one({"id": target_id}, {"_id": 0})
    if not t or not t.get("email"):
        return
    subject = f"Penilaian Tier 2 menunggu giliran Anda — {EMAIL_FROM_NAME}"
    html = f'''<table role="presentation" width="100%" style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#F4F4F5"><tr><td style="padding:24px">
<table role="presentation" width="100%" style="background:#fff;border:1px solid #E4E4E7">
<tr><td style="padding:24px;border-bottom:2px solid #0EA5E9"><p style="margin:0;font-size:11px;letter-spacing:2px;color:#64748B;text-transform:uppercase">Penilaian Kinerja</p><h1 style="margin:4px 0 0;font-size:20px;color:#0F172A">Penilaian Tier 2 Menunggu</h1></td></tr>
<tr><td style="padding:24px;color:#334155;line-height:1.7"><p style="margin:0 0 12px">Halo <strong>{escape(t.get('nama',''))}</strong>,</p>
<p style="margin:0 0 12px">Penilaian tahap pertama untuk <strong>{escape(emp.get('nama',''))}</strong> (periode {escape(str(pen.get('periode','')))}) telah selesai dan menunggu penilaian Tier 2 dari Anda.</p>
<p style="margin:16px 0 0;color:#64748B;font-size:13px">Login ke aplikasi {escape(EMAIL_FROM_NAME)}, buka menu Penilaian, lalu klik "Penilaian Tier 2".</p></td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid #E4E4E7;font-size:12px;color:#94A3B8">Email otomatis dari {escape(EMAIL_FROM_NAME)}.</td></tr>
</table></td></tr></table>'''
    await send_email(to=t["email"], subject=subject, html=html)


@api_router.get("/reports/penilaian-recap")
async def penilaian_recap(periode: Optional[str] = None, user: UserOut = Depends(current_user)):
    """Rekap penilaian: Kabid SDM melihat seluruh pegawai; atasan langsung hanya pegawai di unitnya."""
    proj = {"_id": 0, "id": 1, "nama": 1, "nip": 1, "unit": 1, "jabatan": 1}
    if user.role == "kabid_sdm":
        emps = await db.employees.find({}, proj).sort("nama", 1).to_list(5000)
        scope = "all"
    elif user.employee_id:
        subs = await db.employees.find({"atasan_langsung": user.employee_id}, {"_id": 0, "id": 1}).to_list(5000)
        assigned = await db.employees.find({"penilai_tier2": user.employee_id}, {"_id": 0, "id": 1}).to_list(5000)
        if not subs and not assigned:
            return {"scope": "none", "data": []}  # hanya atasan langsung / tier 2 yang boleh melihat rekap
        me = await db.employees.find_one({"id": user.employee_id}, {"_id": 0, "unit": 1}) or {}
        direct_ids = [s["id"] for s in subs]
        assigned_ids = [a["id"] for a in assigned]
        indirect_ids = [e["id"] for e in await db.employees.find({"atasan_langsung": {"$in": direct_ids}}, {"_id": 0, "id": 1}).to_list(5000)] if direct_ids else []
        emps = await db.employees.find(
            {"$or": [{"unit": me.get("unit")}, {"id": {"$in": direct_ids + indirect_ids + assigned_ids}}]}, proj).sort("nama", 1).to_list(5000)
        scope = "unit"
    else:
        return {"scope": "none", "data": []}
    ids = [e["id"] for e in emps]
    q = {"pegawai_id": {"$in": ids}}
    if periode:
        q["periode"] = periode
    pens = await db.penilaian.find(q, {"_id": 0}).sort("created_at", -1).to_list(20000)
    latest: dict = {}
    for p in pens:
        latest.setdefault(p["pegawai_id"], p)
    data = []
    for e in emps:
        p = latest.get(e["id"])
        data.append({**e,
                     "periode": p.get("periode") if p else None,
                     "rata_atasan": p.get("rata_atasan") if p else None,
                     "rata_atasan_tidak_langsung": p.get("rata_atasan_tidak_langsung") if p else None,
                     "nilai_disiplin_kabid": p.get("nilai_disiplin_kabid") if p else None,
                     "rata_akhir": p.get("rata_akhir") if p else None,
                     "status": p.get("status") if p else None})
    data.sort(key=lambda x: (x["rata_akhir"] is None, -(x["rata_akhir"] or 0)))
    return {"scope": scope, "data": data}


@api_router.put("/penilaian/{pid}/atasan-tidak-langsung")
async def update_penilaian_2(pid: str, body: dict, user: UserOut = Depends(current_user)):
    p = await db.penilaian.find_one({"id": pid}, {"_id": 0})
    if not p: raise HTTPException(status_code=404, detail="Tidak ditemukan")
    emp = await db.employees.find_one({"id": p["pegawai_id"]}, {"_id": 0}) or {}
    indirect = await _indirect_boss_id(emp)
    tier2_target = (emp.get("penilai_tier2") or "") or indirect
    if user.role not in ("admin", "kabid_sdm") and not (user.employee_id and tier2_target == user.employee_id):
        raise HTTPException(status_code=403, detail="Hanya penilai Tier 2 yang ditunjuk/atasan tidak langsung/Kabid SDM")
    is_kabid = user.role == "kabid_sdm"
    aspek = await _aspek_nilai(body.get("aspek"), allow_skip_disiplin=not is_kabid)
    merged_doc = {
        **p,
        "aspek_atasan_tidak_langsung": aspek,
        "catatan_atasan_tidak_langsung": body.get("catatan", ""),
        "atasan_tidak_langsung_by": user.user_id,
        "atasan_tidak_langsung_name": user.name,
        "atasan_tidak_langsung_at": datetime.now(timezone.utc).isoformat(),
        "status": "selesai",
    }
    if is_kabid:
        disiplin_val = next((float(a["nilai"]) for a in aspek if _is_disiplin(a["nama"]) and float(a["nilai"]) > 0), 0)
        if disiplin_val > 0 and not p.get("nilai_disiplin_kabid"):
            merged_doc["nilai_disiplin_kabid"] = disiplin_val
            merged_doc["disiplin_by"] = user.user_id
            merged_doc["disiplin_name"] = user.name
            merged_doc["disiplin_at"] = datetime.now(timezone.utc).isoformat()
    scores = _compute_penilaian_scores(merged_doc)
    merged_doc.update(scores)
    await db.penilaian.update_one({"id": pid}, {"$set": {
        "aspek_atasan_tidak_langsung": merged_doc["aspek_atasan_tidak_langsung"],
        "rata_atasan_tidak_langsung": merged_doc["rata_atasan_tidak_langsung"],
        "catatan_atasan_tidak_langsung": merged_doc["catatan_atasan_tidak_langsung"],
        "atasan_tidak_langsung_by": merged_doc["atasan_tidak_langsung_by"],
        "atasan_tidak_langsung_name": merged_doc["atasan_tidak_langsung_name"],
        "atasan_tidak_langsung_at": merged_doc["atasan_tidak_langsung_at"],
        "nilai_disiplin_kabid": merged_doc.get("nilai_disiplin_kabid", 0),
        "disiplin_by": merged_doc.get("disiplin_by", ""),
        "disiplin_name": merged_doc.get("disiplin_name", ""),
        "disiplin_at": merged_doc.get("disiplin_at", ""),
        "rata_akhir": merged_doc["rata_akhir"],
        "status": "selesai",
    }})
    return {"ok": True, "rata_akhir": merged_doc["rata_akhir"]}


@api_router.put("/penilaian/{pid}/disiplin-kabid")
async def update_penilaian_disiplin_kabid(pid: str, body: dict, user: UserOut = Depends(require_superadmin)):
    """Kabid SDM scores discipline & attendance/lateness aspect on an employee's appraisal."""
    p = await db.penilaian.find_one({"id": pid}, {"_id": 0})
    if not p:
        raise HTTPException(status_code=404, detail="Penilaian tidak ditemukan")
    try:
        nilai = float(body.get("nilai_disiplin") or 0)
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="Nilai kedisiplinan harus angka")
    if not 1 <= nilai <= 10:
        raise HTTPException(status_code=400, detail="Nilai kedisiplinan wajib dalam skala 1-10")

    merged_doc = {
        **p,
        "nilai_disiplin_kabid": nilai,
        "catatan_disiplin_kabid": (body.get("catatan") or "").strip(),
        "disiplin_by": user.user_id,
        "disiplin_name": user.name,
        "disiplin_at": datetime.now(timezone.utc).isoformat(),
    }
    scores = _compute_penilaian_scores(merged_doc)
    await db.penilaian.update_one({"id": pid}, {"$set": {
        "nilai_disiplin_kabid": nilai,
        "catatan_disiplin_kabid": merged_doc["catatan_disiplin_kabid"],
        "disiplin_by": merged_doc["disiplin_by"],
        "disiplin_name": merged_doc["disiplin_name"],
        "disiplin_at": merged_doc["disiplin_at"],
        "rata_akhir": scores["rata_akhir"],
    }})
    return {"ok": True, "nilai_disiplin_kabid": nilai, "rata_akhir": scores["rata_akhir"]}


# ==================== ANALYTICS SDM ====================
@api_router.get("/analytics/hr")
async def analytics_hr(user: UserOut = Depends(current_user)):
    if user.role not in ("admin", "kabid_sdm"):
        raise HTTPException(status_code=403, detail="Tidak berhak")
    now = datetime.now(timezone.utc)
    emps = await db.employees.find({}, {"_id": 0}).to_list(5000)
    # Growth per year (hires)
    hires_per_year: dict = {}
    for e in emps:
        tm = e.get("tanggal_masuk") or ""
        if tm and len(tm) >= 4:
            try:
                y = int(tm[:4])
                hires_per_year[y] = hires_per_year.get(y, 0) + 1
            except Exception: pass
    years_sorted = sorted(hires_per_year.keys())
    cumulative = 0
    growth = []
    for y in years_sorted:
        cumulative += hires_per_year[y]
        growth.append({"tahun": y, "hires": hires_per_year[y], "total": cumulative})
    # Masa kerja distribution (0-1, 1-3, 3-5, 5-10, 10+)
    buckets = {"0-1 thn": 0, "1-3 thn": 0, "3-5 thn": 0, "5-10 thn": 0, "10+ thn": 0}
    for e in emps:
        tm = e.get("tanggal_masuk") or ""
        try:
            d = datetime.fromisoformat(tm[:10])
            yrs = (now.replace(tzinfo=None) - d).days / 365.25
            if yrs < 1: buckets["0-1 thn"] += 1
            elif yrs < 3: buckets["1-3 thn"] += 1
            elif yrs < 5: buckets["3-5 thn"] += 1
            elif yrs < 10: buckets["5-10 thn"] += 1
            else: buckets["10+ thn"] += 1
        except Exception: pass
    return {
        "total_pegawai": len(emps),
        "growth_per_year": growth,
        "masa_kerja_distribution": [{"bucket": k, "count": v} for k, v in buckets.items()],
        "by_status_kepegawaian": [{"name": k, "value": v} for k, v in
                                    {s: sum(1 for e in emps if (e.get("status_kepegawaian") or "-") == s)
                                     for s in {(e.get("status_kepegawaian") or "-") for e in emps}}.items()],
    }


# ==================== PDF EXPORT (reportlab) ====================
def _draw_pdf_image(c, path, x, y, w, h):
    if not path or str(path).lower().endswith(".svg"):
        return
    try:
        from reportlab.lib.utils import ImageReader
        data, _ = get_object(path)
        c.drawImage(ImageReader(io.BytesIO(data)), x, y, w, h, preserveAspectRatio=True, mask="auto")
    except Exception:
        pass


def _pdf_slip(gaji: dict, emp: dict, inst: dict, approver: dict = None) -> bytes:
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.units import mm
    from reportlab.lib import colors
    from reportlab.pdfgen import canvas
    from reportlab.platypus import Table, TableStyle
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    W, H = A4
    c.setFillColor(colors.HexColor("#047857"))
    c.rect(0, H - 15*mm, W, 15*mm, fill=1, stroke=0)
    c.setFillColor(colors.white)
    c.setFont("Helvetica-Bold", 16)
    c.drawString(20*mm, H - 10*mm, (inst.get("institution_name") or "HRMS") + " — Slip Gaji")
    _draw_pdf_image(c, inst.get("logo_path"), W - 33*mm, H - 28*mm, 13*mm, 13*mm)
    y = H - 25*mm
    c.setFillColor(colors.black)
    c.setFont("Helvetica-Bold", 14)
    c.drawString(20*mm, y, f"{BULAN_ID[gaji['bulan']-1]} {gaji['tahun']}")
    c.setFont("Helvetica", 9)
    y -= 5*mm; c.setFillColor(colors.HexColor("#64748B"))
    c.drawString(20*mm, y, f"No. Slip: {gaji['id'][:8].upper()} | Status: {gaji.get('status','draft').upper()}")
    y -= 12*mm; c.setFillColor(colors.black)
    c.setFont("Helvetica-Bold", 10); c.drawString(20*mm, y, "Informasi Pegawai")
    c.setFont("Helvetica", 9); y -= 6*mm
    for label, val in [("Nama", emp.get("nama", "-")), ("NIP", emp.get("nip", "-")),
                        ("Jabatan", emp.get("jabatan", "-")), ("Unit", emp.get("unit", "-"))]:
        c.drawString(20*mm, y, f"{label}: {val}"); y -= 5*mm
    y -= 4*mm
    _normalize_gaji(gaji)
    # Pendapatan table
    rows = [["Pendapatan", "Jumlah"], [gaji.get("label_pokok") or "Gaji Pokok", f"Rp {int(gaji.get('gaji_pokok',0)):,}".replace(",", ".")]]
    if gaji.get("tunjangan_tetap"):
        rows.append(["Tunjangan Tetap", f"Rp {int(gaji['tunjangan_tetap']):,}".replace(",", ".")])
    for k in (gaji.get("pendapatan_lain") or []):
        rows.append([k.get("nama", ""), f"Rp {int(k.get('jumlah',0)):,}".replace(",", ".")])
    rows.append(["TOTAL PENDAPATAN", f"Rp {int(gaji['total_pendapatan']):,}".replace(",", ".")])
    t = Table(rows, colWidths=[110*mm, 60*mm])
    t.setStyle(TableStyle([
        ("BACKGROUND", (0,0),(-1,0), colors.HexColor("#047857")),
        ("TEXTCOLOR", (0,0),(-1,0), colors.white),
        ("FONTNAME", (0,0),(-1,0), "Helvetica-Bold"),
        ("FONTNAME", (0,-1),(-1,-1), "Helvetica-Bold"),
        ("BACKGROUND", (0,-1),(-1,-1), colors.HexColor("#F4F4F5")),
        ("GRID", (0,0),(-1,-1), 0.3, colors.HexColor("#E4E4E7")),
        ("ALIGN", (1,0),(1,-1), "RIGHT"),
        ("FONTSIZE", (0,0),(-1,-1), 9), ("BOTTOMPADDING",(0,0),(-1,-1),5),
    ]))
    t.wrapOn(c, W, H); t.drawOn(c, 20*mm, y - (len(rows)+1)*6*mm)
    y = y - (len(rows)+1)*6*mm - 8*mm
    # Potongan table
    rows2 = [["Potongan", "Jumlah"]]
    for k in (gaji.get("potongan") or []):
        rows2.append([k.get("nama", ""), f"Rp {int(k.get('jumlah',0)):,}".replace(",", ".")])
    if len(rows2) == 1:
        rows2.append(["(tidak ada potongan)", "-"])
    rows2.append(["TOTAL POTONGAN", f"Rp {int(gaji['total_potongan']):,}".replace(",", ".")])
    t2 = Table(rows2, colWidths=[110*mm, 60*mm])
    t2.setStyle(TableStyle([
        ("BACKGROUND", (0,0),(-1,0), colors.HexColor("#DC2626")),
        ("TEXTCOLOR", (0,0),(-1,0), colors.white),
        ("FONTNAME", (0,0),(-1,0), "Helvetica-Bold"),
        ("FONTNAME", (0,-1),(-1,-1), "Helvetica-Bold"),
        ("BACKGROUND", (0,-1),(-1,-1), colors.HexColor("#F4F4F5")),
        ("GRID", (0,0),(-1,-1), 0.3, colors.HexColor("#E4E4E7")),
        ("ALIGN", (1,0),(1,-1), "RIGHT"),
        ("FONTSIZE", (0,0),(-1,-1), 9), ("BOTTOMPADDING",(0,0),(-1,-1),5),
    ]))
    t2.wrapOn(c, W, H); t2.drawOn(c, 20*mm, y - len(rows2)*6*mm)
    y = y - len(rows2)*6*mm - 12*mm
    # Gaji Bersih
    c.setFillColor(colors.HexColor("#047857"))
    c.rect(20*mm, y - 15*mm, 170*mm, 15*mm, fill=1, stroke=0)
    c.setFillColor(colors.white)
    c.setFont("Helvetica", 8); c.drawString(24*mm, y - 5*mm, "GAJI BERSIH DITERIMA")
    c.setFont("Helvetica-Bold", 16)
    c.drawRightString(186*mm, y - 11*mm, f"Rp {int(gaji['gaji_bersih']):,}".replace(",", "."))
    if inst.get("qris_path"):
        _draw_pdf_image(c, inst.get("qris_path"), W - 48*mm, 20*mm, 28*mm, 28*mm)
        c.setFillColor(colors.HexColor("#64748B"))
        c.setFont("Helvetica", 6)
        c.drawCentredString(W - 34*mm, 17*mm, "Pengesahan (scan QR)")
    if approver:
        sx = 20*mm
        c.setFillColor(colors.HexColor("#334155"))
        c.setFont("Helvetica", 8)
        c.drawString(sx, 46*mm, "Disetujui oleh,")
        c.setStrokeColor(colors.HexColor("#94A3B8"))
        c.line(sx, 28*mm, sx + 55*mm, 28*mm)
        c.setFont("Helvetica-Bold", 9)
        c.setFillColor(colors.black)
        c.drawString(sx, 24*mm, approver.get("nama", ""))
        c.setFont("Helvetica", 8)
        c.setFillColor(colors.HexColor("#64748B"))
        c.drawString(sx, 20*mm, approver.get("jabatan", ""))
    c.setFillColor(colors.HexColor("#64748B"))
    c.setFont("Helvetica", 7)
    c.drawString(20*mm, 15*mm, f"Dokumen dibuat otomatis oleh sistem {inst.get('institution_name','HRMS')} — {datetime.now(timezone.utc).strftime('%d %b %Y %H:%M UTC')}")
    c.showPage(); c.save(); buf.seek(0)
    return buf.getvalue()


@api_router.get("/gaji/{gaji_id}/pdf")
async def gaji_pdf(gaji_id: str, user: UserOut = Depends(current_user)):
    g = await db.gaji.find_one({"id": gaji_id}, {"_id": 0})
    if not g: raise HTTPException(status_code=404, detail="Tidak ditemukan")
    if user.role not in GAJI_ROLES and (g["pegawai_id"] != user.employee_id or g.get("status") != "approved"):
        raise HTTPException(status_code=403, detail="Tidak berhak")
    emp = await db.employees.find_one({"id": g["pegawai_id"]}, {"_id": 0}) or {}
    inst = (await db.settings.find_one({"_id": "app"})) or {}
    appr = await _approver_info(g.get("approved_by")) if g.get("status") == "approved" else None
    pdf = _pdf_slip(g, emp, inst, appr)
    return StreamingResponse(io.BytesIO(pdf), media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename=slip-{emp.get('nama','pegawai').replace(' ','-')}-{g['bulan']}-{g['tahun']}.pdf"})


# ==================== CRON: WEEKLY BACKUP ====================
CRON_SECRET = os.environ.get("WEBHOOK_CRON_SECRET", "")


@api_router.post("/cron/weekly-backup")
async def cron_weekly_backup(background: BackgroundTasks, authorization: Optional[str] = Header(None),
                              x_webhook_id: Optional[str] = Header(None)):
    # Cron endpoints must ack 2xx immediately; enqueue/background the actual work.
    if not CRON_SECRET or not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Unauthorized")
    token = authorization.split(" ", 1)[1]
    import hmac
    if not hmac.compare_digest(token, CRON_SECRET):
        raise HTTPException(status_code=401, detail="Invalid token")
    run_id = x_webhook_id or str(uuid.uuid4())
    if await db.backup_log.find_one({"run_id": run_id}):
        return {"ok": True, "duplicate": True}
    await db.backup_log.insert_one({"run_id": run_id, "started_at": datetime.now(timezone.utc).isoformat(), "status": "queued"})
    background.add_task(_do_weekly_backup, run_id)
    return {"ok": True, "run_id": run_id}


async def _do_weekly_backup(run_id: str):
    try:
        from openpyxl import Workbook
        wb = Workbook()
        # Employees
        ws = wb.active; ws.title = "Pegawai"
        ws.append(["NIP", "Nama", "Gender", "Jabatan", "Unit", "Status Kepegawaian", "Tanggal Masuk", "Email"])
        emps = await db.employees.find({}, {"_id": 0}).to_list(10000)
        for e in emps:
            ws.append([e.get("nip"), e.get("nama"), "L" if e.get("gender") == "L" else "P",
                        e.get("jabatan"), e.get("unit"), e.get("status_kepegawaian"),
                        e.get("tanggal_masuk"), e.get("email")])
        # Gaji
        ws2 = wb.create_sheet("Gaji")
        ws2.append(["Pegawai", "Bulan", "Tahun", "Pendapatan", "Potongan", "Bersih", "Status"])
        gs = await db.gaji.find({}, {"_id": 0}).to_list(50000)
        emp_by_id = {e["id"]: e for e in emps}
        for g in gs:
            e = emp_by_id.get(g["pegawai_id"], {})
            ws2.append([e.get("nama", "-"), g.get("bulan"), g.get("tahun"),
                        g.get("total_pendapatan"), g.get("total_potongan"),
                        g.get("gaji_bersih"), g.get("status", "draft")])
        buf = io.BytesIO(); wb.save(buf); buf.seek(0)
        ts = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M")
        path = f"{APP_NAME}/backups/backup-{ts}.xlsx"
        put_object(path, buf.getvalue(),
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
        await db.backup_log.update_one({"run_id": run_id},
            {"$set": {"status": "completed", "path": path,
                      "completed_at": datetime.now(timezone.utc).isoformat(),
                      "employees": len(emps), "gaji": len(gs)}})
    except Exception as e:
        logger.error(f"Backup failed: {e}")
        await db.backup_log.update_one({"run_id": run_id},
            {"$set": {"status": "failed", "error": str(e)}})


@api_router.get("/backups")
async def list_backups(user: UserOut = Depends(require_admin)):
    return await db.backup_log.find({}, {"_id": 0}).sort("started_at", -1).limit(20).to_list(20)


@api_router.post("/backups/run-now")
async def run_backup_now(background: BackgroundTasks, user: UserOut = Depends(require_admin)):
    run_id = str(uuid.uuid4())
    await db.backup_log.insert_one({"run_id": run_id, "started_at": datetime.now(timezone.utc).isoformat(),
                                      "status": "queued", "manual_by": user.user_id})
    background.add_task(_do_weekly_backup, run_id)
    return {"ok": True, "run_id": run_id}



app.include_router(api_router)
