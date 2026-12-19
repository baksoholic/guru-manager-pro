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
import hmac
import hashlib
import base64
import struct
import time
import smtplib
import socket
import ssl
import calendar
import ipaddress
import logging
import asyncio
import requests
import httpx
import mimetypes
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from email.utils import formataddr
from html import escape
from html.parser import HTMLParser
from urllib.parse import urlparse, quote
from pathlib import Path
from pydantic import BaseModel, Field
from typing import List, Optional, Literal
from datetime import datetime, date, timezone, timedelta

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

# Email (SMTP / Emergent Resend)
EMAIL_BASE_URL = "https://integrations.emergentagent.com"
EMAIL_KEY = os.environ.get("EMERGENT_EMAIL_KEY")
EMAIL_FROM_NAME = os.environ.get("EMAIL_FROM_NAME", "HRMS YPI Tunas Harapan Ilahi")
SMTP_HOST = os.environ.get("SMTP_HOST", "").strip()
SMTP_PORT = int(os.environ.get("SMTP_PORT") or 587)
SMTP_USER = os.environ.get("SMTP_USER", "").strip()
SMTP_PASS = os.environ.get("SMTP_PASS", "")
SMTP_FROM_EMAIL = os.environ.get("SMTP_FROM_EMAIL", "").strip()
SMTP_USE_TLS = os.environ.get("SMTP_USE_TLS", "true").lower() in ("1", "true", "yes")
GOOGLE_CLIENT_ID = os.environ.get("GOOGLE_CLIENT_ID", "").strip()


# ---------- 2FA / TOTP Helpers (RFC 6238) ----------
def _generate_totp_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def _totp_code(secret_b32: str, counter: int) -> str:
    pad = "=" * ((8 - len(secret_b32) % 8) % 8)
    key = base64.b32decode(secret_b32.upper() + pad, casefold=True)
    msg = struct.pack(">Q", counter)
    digest = hmac.new(key, msg, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code_int = (struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF) % 1000000
    return f"{code_int:06d}"


def _verify_totp(secret_b32: str, code: str, window: int = 1) -> bool:
    clean = re.sub(r"\s+", "", str(code or ""))
    if not re.fullmatch(r"\d{6}", clean) or not secret_b32:
        return False
    now_step = int(time.time() // 30)
    for offset in range(-window, window + 1):
        if hmac.compare_digest(_totp_code(secret_b32, now_step + offset), clean):
            return True
    return False


def _totp_uri(secret: str, email: str, issuer: str) -> str:
    return f"otpauth://totp/{quote(issuer)}:{quote(email)}?secret={secret}&issuer={quote(issuer)}&algorithm=SHA1&digits=6&period=30"


def _totp_qr_svg(uri: str) -> str:
    try:
        import qrcode
        import qrcode.image.svg
        img = qrcode.make(uri, image_factory=qrcode.image.svg.SvgPathImage, box_size=8, border=2)
        buf = io.BytesIO()
        img.save(buf)
        return buf.getvalue().decode("utf-8")
    except Exception:
        return ""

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


def _clean_smtp_pass(host: str, raw_pass: str) -> str:
    p = str(raw_pass or "").strip()
    if (host or "").strip().lower().endswith(("gmail.com", "googlemail.com")):
        # Google displays 16-char App Passwords grouped by spaces ("xxxx xxxx xxxx xxxx")
        p = re.sub(r"\s+", "", p)
    return p


async def _get_email_cfg() -> dict:
    s = await db.settings.find_one({"_id": "app"}) or {}
    host = (s.get("smtp_host") or SMTP_HOST or "").strip()
    raw_pass = s.get("smtp_pass") or SMTP_PASS or ""
    use_tls = bool(s["smtp_use_tls"]) if "smtp_use_tls" in s and s["smtp_use_tls"] is not None else SMTP_USE_TLS
    return {
        "from_name": s.get("institution_name") or EMAIL_FROM_NAME,
        "smtp_host": host,
        "smtp_port": int(s.get("smtp_port") or SMTP_PORT or 587),
        "smtp_user": (s.get("smtp_user") or SMTP_USER or "").strip(),
        "smtp_pass": _clean_smtp_pass(host, raw_pass),
        "smtp_from_email": (s.get("smtp_from_email") or SMTP_FROM_EMAIL or s.get("smtp_user") or SMTP_USER or "").strip(),
        "smtp_use_tls": use_tls,
        "email_key": EMAIL_KEY or "",
    }


def _cfg_has_email(cfg: dict) -> bool:
    return bool((cfg.get("smtp_host") and cfg.get("smtp_user") and cfg.get("smtp_pass")) or cfg.get("email_key"))


async def _email_configured() -> bool:
    return _cfg_has_email(await _get_email_cfg())


def _connect_ipv4_preferred(host: str, port: int, timeout: float, source_address=None):
    """Connect preferring IPv4 first so Docker hosts without IPv6 routing do not stall 20s+ per socket."""
    last_err = None
    try:
        infos = socket.getaddrinfo(host, port, socket.AF_INET, socket.SOCK_STREAM)
        for family, socktype, proto, _, sockaddr in infos:
            sock = None
            try:
                sock = socket.socket(family, socktype, proto)
                if timeout is not None:
                    sock.settimeout(timeout)
                if source_address:
                    sock.bind(source_address)
                sock.connect(sockaddr)
                return sock
            except OSError as exc:
                last_err = exc
                if sock is not None:
                    try:
                        sock.close()
                    except OSError:
                        pass
    except OSError as exc:
        last_err = exc
    try:
        return socket.create_connection((host, port), timeout, source_address)
    except OSError:
        if last_err is not None:
            raise last_err
        raise


class _SMTPv4(smtplib.SMTP):
    def _get_socket(self, host, port, timeout):
        if timeout is not None and not timeout:
            raise ValueError("Non-blocking socket (timeout=0) is not supported")
        return _connect_ipv4_preferred(host, port, timeout, self.source_address)


class _SMTPSSLv4(smtplib.SMTP_SSL):
    def _get_socket(self, host, port, timeout):
        if timeout is not None and not timeout:
            raise ValueError("Non-blocking socket (timeout=0) is not supported")
        sock = _connect_ipv4_preferred(host, port, timeout, self.source_address)
        return self.context.wrap_socket(sock, server_hostname=self._host)


def _send_smtp_sync(cfg: dict, to: str, subject: str, html: str, text: str = "") -> str:
    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = formataddr((cfg.get("from_name") or EMAIL_FROM_NAME, cfg["smtp_from_email"]))
    msg["To"] = to
    if text:
        msg.attach(MIMEText(text, "plain", "utf-8"))
    msg.attach(MIMEText(html, "html", "utf-8"))
    port = int(cfg.get("smtp_port") or 587)
    host = cfg["smtp_host"]
    smtp_pass = _clean_smtp_pass(host, cfg["smtp_pass"])
    if port == 465:
        ctx = ssl.create_default_context()
        with _SMTPSSLv4(host, port, timeout=12, context=ctx) as server:
            server.ehlo()
            server.login(cfg["smtp_user"], smtp_pass)
            server.sendmail(cfg["smtp_from_email"], [to], msg.as_string())
    else:
        with _SMTPv4(host, port, timeout=12) as server:
            server.ehlo()
            if cfg.get("smtp_use_tls", True):
                server.starttls(context=ssl.create_default_context())
                server.ehlo()
            server.login(cfg["smtp_user"], smtp_pass)
            server.sendmail(cfg["smtp_from_email"], [to], msg.as_string())
    return f"smtp:{uuid.uuid4().hex[:10]}"


async def send_email(*, to: str, subject: str, html: str, text: str = "") -> Optional[str]:
    cfg = await _get_email_cfg()
    if not _cfg_has_email(cfg):
        logger.warning("SMTP / EMERGENT_EMAIL_KEY not configured — skipping email send")
        return None
    _assert_safe_email(subject, html)
    if cfg.get("smtp_host") and cfg.get("smtp_user") and cfg.get("smtp_pass"):
        try:
            return await asyncio.to_thread(_send_smtp_sync, cfg, to, subject, html, text)
        except Exception as e:
            logger.error(f"SMTP send failed ({to}): {e}")
            if not cfg.get("email_key"):
                return None
    if cfg.get("email_key"):
        payload = {"to": [to], "subject": subject, "html": html, "from_name": cfg.get("from_name") or EMAIL_FROM_NAME}
        try:
            async with httpx.AsyncClient(timeout=30) as c:
                resp = await c.post(f"{EMAIL_BASE_URL}/api/v1/email/send",
                                     headers={"X-Email-Key": cfg["email_key"]}, json=payload)
            resp.raise_for_status()
            return resp.json().get("id")
        except Exception as e:
            logger.error(f"Email API send failed ({to}): {e}")
    return None


async def _resolve_emp_email(emp: dict) -> str:
    if not emp:
        return ""
    e = (emp.get("email") or "").strip()
    if e and "@" in e:
        return e
    u = await db.users.find_one({"employee_id": emp.get("id")}, {"_id": 0, "email": 1})
    return (u or {}).get("email", "").strip()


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


_IMAGE_MIME_FALLBACK = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".gif": "image/gif",
}


def get_object(path: str):
    if STORAGE_MODE == "local" or not EMERGENT_LLM_KEY:
        clean_path = path.lstrip("/\\")
        target_file = LOCAL_STORAGE_DIR / clean_path
        if not target_file.exists() or not target_file.is_file():
            raise FileNotFoundError(f"Object not found: {path}")
        data = target_file.read_bytes()
        guessed_type, _ = mimetypes.guess_type(target_file.name)
        mime = _IMAGE_MIME_FALLBACK.get(target_file.suffix.lower()) or guessed_type or "application/octet-stream"
        return data, mime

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
    tanggal_pengangkatan_pty: Optional[str] = ""
    foto_path: Optional[str] = ""
    atasan_langsung: Optional[str] = ""
    penilai_tier2: Optional[str] = ""  # evaluator Tier 2 (ditentukan Kabid SDM); kosong = atasan tidak langsung
    kuota_cuti_tahunan: int = 12  # jatah cuti tahunan dalam hari
    berhak_cuti_tahunan: Optional[bool] = None  # None = ikuti aturan jabatan; True/False = override per pegawai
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
    jabatan: Optional[str] = ""
    unit: Optional[str] = ""
    dashboard_scope: str = "none"  # "all" | "unit" | "none"
    can_view_analytics: bool = False
    employee_scope: str = "self"  # "all" | "unit" | "self"
    can_edit_employees: bool = False
    email_verified: bool = False
    totp_enabled: bool = False
    must_change_password: bool = False
    must_verify_email: bool = False
    is_pengelola_upa: bool = False
    is_upa_pembina: bool = False
    is_upa_anggota: bool = False


class RincianMengajar(BaseModel):
    unit: str
    jam_mengajar: float = 0
    tarif_jam: float = 0
    jumlah: float = 0
    hari_hadir: float = 0
    transport_harian: float = 0
    jumlah_transport: float = 0


class GajiTemplate(BaseModel):
    gaji_pokok: float = 0
    tunjangan_tetap: float = 0
    tunjangan_jabatan: float = 0
    tunjangan_kesehatan: float = 0
    tunjangan_keluarga: float = 0
    tkj: float = 0
    tky: float = 0
    transport_harian: float = 0
    tarif_jam: float = 0
    jam_mengajar: float = 0
    rincian_mengajar: List[RincianMengajar] = []
    pendapatan_lain: List["KomponenGaji"] = []
    potongan: List["KomponenGaji"] = []


class KomponenGaji(BaseModel):
    nama: str
    jumlah: float = 0
    qty: Optional[float] = None
    tarif: Optional[float] = None


class GajiBase(BaseModel):
    pegawai_id: str
    bulan: int  # 1-12
    tahun: int
    jenis: Literal["bulanan", "thr", "bonus"] = "bulanan"
    judul_khusus: Optional[str] = ""
    periode_awal: Optional[str] = ""
    periode_akhir: Optional[str] = ""
    gaji_pokok: float = 0
    tunjangan_tetap: float = 0  # Total tunjangan tetap (penjumlahan komponen tetap atau legacy)
    tunjangan_jabatan: float = 0
    tunjangan_kesehatan: float = 0
    tunjangan_keluarga: float = 0
    tkj: float = 0  # Tunjangan Kelebihan Jam
    tky: float = 0  # Tunjangan Kebijakan Yayasan
    transport_harian: float = 0
    tarif_jam: float = 0
    hari_hadir: Optional[float] = None
    jam_mengajar: Optional[float] = None
    rincian_mengajar: List[RincianMengajar] = []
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


def _compute_user_access(role: str, jabatan: str, unit: str) -> tuple[str, str, bool, str, bool]:
    """Return (dashboard_scope, scoped_unit, can_view_analytics, employee_scope, can_edit_employees).
    - Semua Kabid (role kabid_sdm/kabid_keuangan atau jabatan mengandung Kabid/Kepala Bidang): dashboard & analytics semua unit.
    - Kepala Sekolah (jabatan mengandung Kepala Sekolah dan bukan Wakil): dashboard & analytics unitnya + hanya lihat data pegawai unitnya.
    - Staff TU Unit (jabatan mengandung Staff/Staf TU / Tata Usaha Unit): akses dan edit data pegawai hanya di unit dia bertugas.
    - Admin/Kabid SDM: akses & edit semua data pegawai.
    """
    jab_low = (jabatan or "").strip().lower()
    clean_unit = (unit or "").strip()
    is_kabid = role in ("kabid_sdm", "kabid_keuangan") or ("kabid" in jab_low) or ("kepala bidang" in jab_low)
    is_kepsek = ("kepala sekolah" in jab_low) and ("wakil" not in jab_low)
    is_staff_tu = ("staff tu" in jab_low) or ("staf tu" in jab_low) or ("tata usaha unit" in jab_low)

    if is_kabid:
        d_scope, d_unit, d_ana = "all", "", True
    elif is_kepsek:
        d_scope, d_unit, d_ana = "unit", clean_unit, True
    elif role == "admin":
        d_scope, d_unit, d_ana = "all", "", True
    elif role == "viewer":
        d_scope, d_unit, d_ana = "all", "", True
    elif role == "keuangan":
        d_scope, d_unit, d_ana = "all", "", False
    else:
        d_scope, d_unit, d_ana = "none", "", False

    if role == "kabid_sdm":
        e_scope, e_edit = "all", True
    elif is_staff_tu:
        e_scope, e_edit = "unit", True
    elif role == "admin":
        e_scope, e_edit = "all", True
    elif is_kepsek and role not in ("kabid_sdm", "kabid_keuangan", "keuangan"):
        e_scope, e_edit = "unit", False
    elif role in ("keuangan", "kabid_keuangan", "viewer"):
        e_scope, e_edit = "all", False
    else:
        e_scope, e_edit = "self", False

    return d_scope, d_unit, d_ana, e_scope, e_edit


async def _enrich_user_dict(user_doc: dict) -> dict:
    res = dict(user_doc or {})
    emp_id = res.get("employee_id") or ""
    emp = await db.employees.find_one({"id": emp_id}, {"_id": 0, "jabatan": 1, "unit": 1}) if emp_id else None
    jab = ((emp or {}).get("jabatan") or "").strip()
    unit = ((emp or {}).get("unit") or "").strip()
    d_scope, _, can_analytics, e_scope, can_edit_emp = _compute_user_access(res.get("role", "viewer"), jab, unit)
    res["jabatan"] = jab
    res["unit"] = unit
    res["dashboard_scope"] = d_scope
    res["can_view_analytics"] = can_analytics
    res["employee_scope"] = e_scope
    res["can_edit_employees"] = can_edit_emp
    res["is_pengelola_upa"] = bool(user_doc.get("is_pengelola_upa", False))
    if emp_id:
        is_p = bool(await db.upa_groups.find_one({"pembina_ids": emp_id, "aktif": {"$ne": False}}, {"_id": 1}))
        is_a = bool(await db.upa_groups.find_one({"anggota_ids": emp_id, "aktif": {"$ne": False}}, {"_id": 1}))
    else:
        is_p, is_a = False, False
    res["is_upa_pembina"] = is_p
    res["is_upa_anggota"] = is_a
    return res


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
    return UserOut(**(await _enrich_user_dict(user_doc)))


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


def _is_upa_manager(user: UserOut) -> bool:
    return user.role == "kabid_sdm" or bool(user.is_pengelola_upa)


async def require_upa_manager(user: UserOut = Depends(current_user)) -> UserOut:
    if not _is_upa_manager(user):
        raise HTTPException(status_code=403, detail="Akses pengelolaan UPA khusus Kabid SDM atau Pengelola UPA yang ditunjuk")
    return user


async def require_admin_or_viewer(user: UserOut = Depends(current_user)) -> UserOut:
    if user.role not in ("admin", "kabid_sdm", "viewer"):
        raise HTTPException(status_code=403, detail="Admin/Viewer access required")
    return user


async def require_superadmin_or_viewer(user: UserOut = Depends(current_user)) -> UserOut:
    if user.role not in ("kabid_sdm", "viewer"):
        raise HTTPException(status_code=403, detail="Super Admin/Viewer access required")
    return user


HR_ROLES = ("admin", "kabid_sdm")
# Admin removed: Admin SDM cannot see other employees' salary (only own slip)
GAJI_ROLES = ("keuangan", "kabid_keuangan", "kabid_sdm")
GAJI_VIEW_ROLES = ("keuangan", "kabid_keuangan", "kabid_sdm", "viewer")
GAJI_APPROVER_ROLES = ("kabid_sdm",)


async def require_gaji_approver(user: UserOut = Depends(current_user)) -> UserOut:
    if user.role not in GAJI_APPROVER_ROLES:
        raise HTTPException(status_code=403, detail="Hanya Kabid SDM yang dapat menyetujui dan mengesahkan gaji")
    return user


async def require_superadmin(user: UserOut = Depends(current_user)) -> UserOut:
    # Super Admin only (Kabid SDM): kelola Pengguna & Data Master. Admin SDM tidak boleh.
    if user.role != "kabid_sdm":
        raise HTTPException(status_code=403, detail="Hanya Kabid SDM (Super Admin) yang berhak")
    return user


async def require_employee_editor(user: UserOut = Depends(current_user)) -> UserOut:
    """Allow Admin, Kabid SDM, or Staff TU Unit (scoped to their unit)."""
    if not user.can_edit_employees:
        raise HTTPException(status_code=403, detail="Akses edit data pegawai diperlukan")
    if user.employee_scope == "unit" and not (user.unit or "").strip():
        raise HTTPException(status_code=403, detail="Unit kerja akun Anda belum diatur pada data pegawai")
    return user


def _assert_unit_editable(user: UserOut, target_unit: Optional[str]):
    if user.employee_scope == "unit":
        my_u = (user.unit or "").strip()
        if not my_u or (target_unit or "").strip() != my_u:
            raise HTTPException(status_code=403, detail=f"Staff TU Unit hanya dapat mengelola data pegawai unit {my_u or '-'}")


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
    email = (data.get("email") or "").strip().lower()
    if not email:
        raise HTTPException(status_code=401, detail="Email Google tidak ditemukan")

    existing = await db.users.find_one({"email": {"$regex": f"^{re.escape(email)}$", "$options": "i"}}, {"_id": 0})
    if not existing:
        logger.warning(f"Blocked unregistered Google OAuth login attempt: {email}")
        raise HTTPException(
            status_code=403,
            detail=f"Akun Google ({email}) belum terdaftar di sistem. Hubungi Kabid SDM / Admin untuk mendaftarkan akun Anda.",
        )

    user_id = existing["user_id"]
    await db.users.update_one(
        {"user_id": user_id},
        {"$set": {
            "name": existing.get("name") or data.get("name", ""),
            "picture": data.get("picture", "") or existing.get("picture", ""),
            "email_verified": True,
        }}
    )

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
    if user_doc:
        await _record_activity_log(
            user_doc=user_doc,
            category="auth",
            method="POST",
            path="/api/auth/session",
            summary="Login via Google OAuth",
            status_code=200,
            ip=_client_ip(request),
        )
    return await _enrich_user_dict(_sanitize_user(user_doc))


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


def _sanitize_user(u: dict) -> dict:
    res = dict(u or {})
    for k in ("_id", "password_hash", "totp_secret", "totp_pending_secret", "totp_backup_codes", "email_verification_code", "email_verification_expires", "reset_password_code", "reset_password_expires", "reset_password_attempts", "_challenge_remember_me"):
        res.pop(k, None)
    res.setdefault("email_verified", False)
    res.setdefault("totp_enabled", False)
    res.setdefault("must_change_password", False)
    res.setdefault("must_verify_email", False)
    return res


async def _issue_login_session(u: dict, request: Request, response: Response, remember_me: bool = False) -> dict:
    now = datetime.now(timezone.utc)
    token = secrets.token_urlsafe(32)
    ttl_days = 30 if remember_me else 7
    await db.user_sessions.insert_one({
        "user_id": u["user_id"], "session_token": token,
        "expires_at": (now + timedelta(days=ttl_days)).isoformat(), "created_at": now.isoformat(),
    })
    response.set_cookie(key="session_token", value=token, max_age=ttl_days * 24 * 3600,
                        httponly=True, secure=is_request_secure(request), samesite="lax", path="/")
    await _record_activity_log(
        user_doc=u,
        category="auth",
        method="POST",
        path="/api/auth/login",
        summary=f"Login ke aplikasi ({u.get('email', '')})",
        status_code=200,
        ip=_client_ip(request),
    )
    return await _enrich_user_dict(_sanitize_user(u))


async def _send_verification_otp(user_doc: dict) -> str:
    code = f"{secrets.randbelow(900000) + 100000:06d}"
    expires = (datetime.now(timezone.utc) + timedelta(minutes=15)).isoformat()
    await db.users.update_one(
        {"user_id": user_doc["user_id"]},
        {"$set": {"email_verification_code": code, "email_verification_expires": expires}}
    )
    inst = await db.settings.find_one({"_id": "app"}) or {}
    inst_name = inst.get("institution_name") or EMAIL_FROM_NAME
    html = f'''<table role="presentation" width="100%" style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;background:#F4F4F5">
<tr><td style="padding:24px"><table role="presentation" width="100%" style="background:#fff;border:1px solid #E4E4E7">
<tr><td style="padding:24px;border-bottom:2px solid #047857"><p style="margin:0;font-size:11px;letter-spacing:2px;color:#64748B;text-transform:uppercase">Verifikasi Email</p><h1 style="margin:4px 0 0;font-size:20px;color:#0F172A">{escape(inst_name)}</h1></td></tr>
<tr><td style="padding:24px;color:#334155;line-height:1.7">
  <p style="margin:0 0 12px">Halo <strong>{escape(user_doc.get("name") or user_doc["email"])}</strong>,</p>
  <p style="margin:0 0 16px">Gunakan kode OTP berikut pada layar verifikasi aplikasi HRMS Anda (berlaku 15 menit):</p>
  <div style="background:#ECFDF5;border:1px solid #A7F3D0;padding:16px;text-align:center;font-size:28px;font-weight:800;letter-spacing:6px;color:#047857;font-family:monospace">{code}</div>
</td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid #E4E4E7;font-size:12px;color:#94A3B8">Email otomatis dari {escape(inst_name)}.</td></tr>
</table></td></tr></table>'''
    sent_res = await send_email(to=user_doc["email"], subject=f"Kode Verifikasi Email — {inst_name}", html=html)
    if sent_res is None:
        raise HTTPException(status_code=400, detail="Gagal mengirim kode OTP verifikasi ke email. Periksa pengaturan SMTP terlebih dahulu.")
    return code


async def _create_auth_challenge(user_id: str, kind: str, remember_me: bool = False) -> str:
    ctok = secrets.token_urlsafe(32)
    await db.auth_challenges.insert_one({
        "token": ctok,
        "user_id": user_id,
        "kind": kind,
        "remember_me": bool(remember_me),
        "expires_at": (datetime.now(timezone.utc) + timedelta(minutes=10)).isoformat(),
        "created_at": datetime.now(timezone.utc).isoformat(),
    })
    return ctok


async def _pop_valid_challenge(ctok: str, expected_kind: str) -> dict:
    ch = await db.auth_challenges.find_one({"token": ctok, "kind": expected_kind}, {"_id": 0})
    if not ch:
        raise HTTPException(status_code=401, detail="Sesi tantangan login tidak valid atau kedaluwarsa")
    exp = datetime.fromisoformat(ch["expires_at"])
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp < datetime.now(timezone.utc):
        await db.auth_challenges.delete_one({"token": ctok})
        raise HTTPException(status_code=401, detail="Waktu verifikasi habis, silakan login ulang")
    u = await db.users.find_one({"user_id": ch["user_id"]}, {"_id": 0})
    if not u:
        raise HTTPException(status_code=401, detail="Pengguna tidak ditemukan")
    u["_challenge_remember_me"] = bool(ch.get("remember_me"))
    return u


async def _verify_google_id_token(id_token_str: str, expected_client_id: str) -> dict:
    try:
        from google.oauth2 import id_token as g_id_token
        from google.auth.transport import requests as g_requests
        return await asyncio.to_thread(g_id_token.verify_oauth2_token, id_token_str, g_requests.Request(), expected_client_id)
    except ImportError:
        async with httpx.AsyncClient(timeout=15) as c:
            r = await c.get("https://oauth2.googleapis.com/tokeninfo", params={"id_token": id_token_str})
        if r.status_code != 200:
            raise HTTPException(status_code=401, detail="Token Google tidak valid")
        info = r.json()
        if info.get("aud") != expected_client_id:
            raise HTTPException(status_code=401, detail="Google Client ID tidak cocok")
        return info
    except Exception as ex:
        raise HTTPException(status_code=401, detail=f"Verifikasi Google gagal: {ex}")


@api_router.post("/auth/google")
async def google_login(body: dict, request: Request, response: Response):
    cred = (body.get("credential") or "").strip()
    if not cred:
        raise HTTPException(status_code=400, detail="Credential Google wajib disertakan")
    st = await db.settings.find_one({"_id": "app"}) or {}
    client_id = (st.get("google_client_id") or GOOGLE_CLIENT_ID or "").strip()
    if not client_id:
        raise HTTPException(status_code=400, detail="Google Client ID belum dikonfigurasi oleh Super Admin di Data Master")

    info = await _verify_google_id_token(cred, client_id)
    email = (info.get("email") or "").strip().lower()
    if not email or not info.get("email_verified"):
        raise HTTPException(status_code=401, detail="Email Google belum terverifikasi")

    existing = await db.users.find_one({"email": {"$regex": f"^{re.escape(email)}$", "$options": "i"}}, {"_id": 0})
    if not existing:
        logger.warning(f"Blocked unregistered Google login attempt: {email}")
        raise HTTPException(
            status_code=403,
            detail=f"Akun Google ({email}) belum terdaftar di sistem. Hubungi Kabid SDM / Admin untuk mendaftarkan akun Anda.",
        )

    user_id = existing["user_id"]
    updates = {"email_verified": True}
    if info.get("picture"):
        updates["picture"] = info["picture"]
    if info.get("name") and not existing.get("name"):
        updates["name"] = info["name"]
    await db.users.update_one({"user_id": user_id}, {"$set": updates})
    u = await db.users.find_one({"user_id": user_id}, {"_id": 0})

    if u.get("totp_enabled") and u.get("totp_secret"):
        ctok = await _create_auth_challenge(u["user_id"], "2fa")
        return {"challenge": "2fa", "requires_2fa": True, "challenge_token": ctok, "email": u["email"]}
    return await _issue_login_session(u, request, response)


@api_router.post("/auth/login")
async def password_login(body: dict, request: Request, response: Response):
    email = (body.get("email") or "").strip().lower()
    password = body.get("password") or ""
    remember_me = bool(body.get("remember_me", False))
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

    st = await db.settings.find_one({"_id": "app"}) or {}
    req_verif = bool(st.get("require_email_verification", False))
    is_system_exempt = bool(u.get("is_demo") or u.get("is_primary_admin"))
    need_email_verif = (req_verif or bool(u.get("must_verify_email"))) and not u.get("email_verified") and not is_system_exempt
    if need_email_verif:
        if not await _email_configured():
            raise HTTPException(status_code=400, detail="Verifikasi email diperlukan pada login pertama, tetapi SMTP belum dikonfigurasi oleh Admin.")
        await _send_verification_otp(u)
        ctok = await _create_auth_challenge(u["user_id"], "verify_email", remember_me=remember_me)
        return {
            "challenge": "email_verification",
            "requires_email_verification": True,
            "challenge_token": ctok,
            "email": u["email"],
            "message": f"Langkah 1: masukkan kode OTP 6 digit yang dikirim ke {u['email']}.",
        }

    if u.get("must_change_password"):
        ctok = await _create_auth_challenge(u["user_id"], "change_password", remember_me=remember_me)
        return {
            "challenge": "change_password",
            "requires_password_change": True,
            "challenge_token": ctok,
            "email": u["email"],
            "message": "Login pertama: demi keamanan, Anda wajib mengganti kata sandi standar terlebih dahulu.",
        }

    if u.get("totp_enabled") and u.get("totp_secret"):
        ctok = await _create_auth_challenge(u["user_id"], "2fa", remember_me=remember_me)
        return {"challenge": "2fa", "requires_2fa": True, "challenge_token": ctok, "email": u["email"]}

    return await _issue_login_session(u, request, response, remember_me=remember_me)


@api_router.post("/auth/forgot-password")
async def forgot_password(body: dict, request: Request):
    email = (body.get("email") or "").strip().lower()
    if not email or "@" not in email:
        raise HTTPException(status_code=400, detail="Masukkan alamat email yang valid")
    if not await _email_configured():
        raise HTTPException(
            status_code=400,
            detail="Layanan email SMTP belum dikonfigurasi. Silakan hubungi Admin / Kabid SDM untuk reset kata sandi.",
        )

    ip = _client_ip(request)
    ident = f"forgot:{ip}:{email}"
    now = datetime.now(timezone.utc)
    att = await db.login_attempts.find_one({"identifier": ident}, {"_id": 0})
    if att and att.get("count", 0) >= 5 and att.get("locked_until") and datetime.fromisoformat(att["locked_until"]) > now:
        raise HTTPException(status_code=429, detail="Terlalu banyak permintaan reset kata sandi. Coba lagi 15 menit lagi.")
    await db.login_attempts.update_one(
        {"identifier": ident},
        {"$set": {
            "count": (att or {}).get("count", 0) + 1,
            "locked_until": (now + timedelta(minutes=15)).isoformat() if ((att or {}).get("count", 0) + 1) >= 5 else "",
        }},
        upsert=True,
    )

    u = await db.users.find_one({"email": email}, {"_id": 0})
    if u:
        code = f"{secrets.randbelow(900000) + 100000:06d}"
        expires = (now + timedelta(minutes=15)).isoformat()
        await db.users.update_one(
            {"user_id": u["user_id"]},
            {"$set": {
                "reset_password_code": code,
                "reset_password_expires": expires,
                "reset_password_attempts": 0,
            }},
        )
        inst = await db.settings.find_one({"_id": "app"}) or {}
        inst_name = inst.get("institution_name") or EMAIL_FROM_NAME
        html = f'''<table role="presentation" width="100%" style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;background:#F4F4F5">
<tr><td style="padding:24px"><table role="presentation" width="100%" style="background:#fff;border:1px solid #E4E4E7">
<tr><td style="padding:24px;border-bottom:2px solid #047857"><p style="margin:0;font-size:11px;letter-spacing:2px;color:#64748B;text-transform:uppercase">Reset Kata Sandi</p><h1 style="margin:4px 0 0;font-size:20px;color:#0F172A">{escape(inst_name)}</h1></td></tr>
<tr><td style="padding:24px;color:#334155;line-height:1.7">
  <p style="margin:0 0 12px">Halo <strong>{escape(u.get("name") or u["email"])}</strong>,</p>
  <p style="margin:0 0 16px">Kami menerima permintaan untuk mengatur ulang kata sandi akun HRMS Anda. Masukkan kode OTP berikut (berlaku 15 menit):</p>
  <div style="background:#ECFDF5;border:1px solid #A7F3D0;padding:16px;text-align:center;font-size:28px;font-weight:800;letter-spacing:6px;color:#047857;font-family:monospace">{code}</div>
  <p style="margin:16px 0 0;font-size:12px;color:#64748B">Abaikan email ini jika Anda tidak meminta pengaturan ulang kata sandi.</p>
</td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid #E4E4E7;font-size:12px;color:#94A3B8">Email otomatis dari {escape(inst_name)}.</td></tr>
</table></td></tr></table>'''
        await send_email(to=u["email"], subject=f"Kode Reset Kata Sandi — {inst_name}", html=html)

    return {
        "ok": True,
        "message": f"Jika email {email} terdaftar, kode OTP 6 digit untuk reset kata sandi telah dikirimkan.",
    }


@api_router.post("/auth/reset-password")
async def reset_password_with_otp(body: dict, request: Request):
    email = (body.get("email") or "").strip().lower()
    code = re.sub(r"\s+", "", str(body.get("code") or ""))
    new_pwd = (body.get("new_password") or "").strip()
    confirm_pwd = body.get("confirm_password")
    if not email or not code:
        raise HTTPException(status_code=400, detail="Email dan kode OTP wajib diisi")
    if len(new_pwd) < 6:
        raise HTTPException(status_code=400, detail="Kata sandi baru minimal 6 karakter")
    if confirm_pwd is not None and str(confirm_pwd).strip() != new_pwd:
        raise HTTPException(status_code=400, detail="Konfirmasi kata sandi tidak cocok")

    u = await db.users.find_one({"email": email}, {"_id": 0})
    if not u or not u.get("reset_password_code") or not u.get("reset_password_expires"):
        raise HTTPException(status_code=400, detail="Kode reset tidak valid atau belum diminta")
    if int(u.get("reset_password_attempts") or 0) >= 5:
        raise HTTPException(status_code=429, detail="Terlalu banyak percobaan kode salah. Minta kode OTP baru.")
    exp = datetime.fromisoformat(u["reset_password_expires"])
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp < datetime.now(timezone.utc):
        raise HTTPException(status_code=400, detail="Kode OTP reset sudah kedaluwarsa. Silakan minta kode baru.")
    if not hmac.compare_digest(str(u["reset_password_code"]), code):
        await db.users.update_one({"user_id": u["user_id"]}, {"$inc": {"reset_password_attempts": 1}})
        raise HTTPException(status_code=400, detail="Kode OTP reset kata sandi salah")

    pwd_hash = bcrypt.hashpw(new_pwd.encode(), bcrypt.gensalt()).decode()
    await db.users.update_one(
        {"user_id": u["user_id"]},
        {"$set": {
            "password_hash": pwd_hash,
            "must_change_password": False,
            "reset_password_code": "",
            "reset_password_expires": "",
            "reset_password_attempts": 0,
            "password_changed_at": datetime.now(timezone.utc).isoformat(),
        }},
    )
    await db.user_sessions.delete_many({"user_id": u["user_id"]})
    await _record_activity_log(
        user_doc=u,
        category="auth",
        method="POST",
        path="/api/auth/reset-password",
        summary=f"Reset kata sandi via Lupa Kata Sandi ({email})",
        status_code=200,
        ip=_client_ip(request),
    )
    return {"ok": True, "message": "Kata sandi berhasil diperbarui. Silakan masuk dengan kata sandi baru Anda."}


@api_router.post("/auth/login/verify-email")
async def verify_login_email(body: dict, request: Request, response: Response):
    ctok = (body.get("challenge_token") or "").strip()
    code = re.sub(r"\s+", "", str(body.get("code") or ""))
    u = await _pop_valid_challenge(ctok, "verify_email")
    exp_str = u.get("email_verification_expires") or ""
    if not u.get("email_verification_code") or not exp_str or datetime.fromisoformat(exp_str) < datetime.now(timezone.utc):
        raise HTTPException(status_code=400, detail="Kode verifikasi sudah kedaluwarsa, kirim ulang kode baru")
    if not hmac.compare_digest(str(u["email_verification_code"]), code):
        raise HTTPException(status_code=400, detail="Kode verifikasi email salah")

    await db.auth_challenges.delete_one({"token": ctok})
    await db.users.update_one(
        {"user_id": u["user_id"]},
        {"$set": {"email_verified": True, "must_verify_email": False, "email_verification_code": "", "email_verification_expires": ""}}
    )
    u["email_verified"] = True
    u["must_verify_email"] = False
    if u.get("must_change_password"):
        ctok_pwd = await _create_auth_challenge(u["user_id"], "change_password", remember_me=bool(u.get("_challenge_remember_me")))
        return {
            "challenge": "change_password",
            "requires_password_change": True,
            "challenge_token": ctok_pwd,
            "email": u["email"],
            "message": "Email terverifikasi! Sekarang buat kata sandi baru Anda (wajib).",
        }
    if u.get("totp_enabled") and u.get("totp_secret"):
        ctok2 = await _create_auth_challenge(u["user_id"], "2fa", remember_me=bool(u.get("_challenge_remember_me")))
        return {"challenge": "2fa", "requires_2fa": True, "challenge_token": ctok2, "email": u["email"]}
    return await _issue_login_session(u, request, response, remember_me=bool(u.get("_challenge_remember_me")))


@api_router.post("/auth/login/change-password")
async def forced_change_password(body: dict, request: Request, response: Response):
    ctok = (body.get("challenge_token") or "").strip()
    new_pwd = (body.get("new_password") or "").strip()
    confirm_pwd = body.get("confirm_password")
    u = await _pop_valid_challenge(ctok, "change_password")
    if len(new_pwd) < 6:
        raise HTTPException(status_code=400, detail="Kata sandi baru minimal 6 karakter")
    if confirm_pwd is not None and str(confirm_pwd).strip() != new_pwd:
        raise HTTPException(status_code=400, detail="Konfirmasi kata sandi tidak cocok")
    if u.get("password_hash") and bcrypt.checkpw(new_pwd.encode(), u["password_hash"].encode()):
        raise HTTPException(status_code=400, detail="Kata sandi baru tidak boleh sama dengan kata sandi standar sebelumnya")

    pwd_hash = bcrypt.hashpw(new_pwd.encode(), bcrypt.gensalt()).decode()
    await db.auth_challenges.delete_one({"token": ctok})
    await db.users.update_one(
        {"user_id": u["user_id"]},
        {"$set": {
            "password_hash": pwd_hash,
            "must_change_password": False,
            "password_changed_at": datetime.now(timezone.utc).isoformat(),
        }}
    )
    u["must_change_password"] = False
    if u.get("totp_enabled") and u.get("totp_secret"):
        ctok2 = await _create_auth_challenge(u["user_id"], "2fa", remember_me=bool(u.get("_challenge_remember_me")))
        return {"challenge": "2fa", "requires_2fa": True, "challenge_token": ctok2, "email": u["email"]}
    return await _issue_login_session(u, request, response, remember_me=bool(u.get("_challenge_remember_me")))


@api_router.post("/auth/change-password")
async def self_change_password(body: dict, user: UserOut = Depends(current_user)):
    new_pwd = (body.get("new_password") or "").strip()
    cur_pwd = (body.get("current_password") or "").strip()
    if len(new_pwd) < 6:
        raise HTTPException(status_code=400, detail="Kata sandi baru minimal 6 karakter")
    u = await db.users.find_one({"user_id": user.user_id}, {"_id": 0})
    if not u:
        raise HTTPException(status_code=404, detail="Pengguna tidak ditemukan")
    if u.get("password_hash"):
        if not cur_pwd or not bcrypt.checkpw(cur_pwd.encode(), u["password_hash"].encode()):
            raise HTTPException(status_code=400, detail="Kata sandi saat ini tidak sesuai")
    pwd_hash = bcrypt.hashpw(new_pwd.encode(), bcrypt.gensalt()).decode()
    await db.users.update_one(
        {"user_id": user.user_id},
        {"$set": {
            "password_hash": pwd_hash,
            "must_change_password": False,
            "password_changed_at": datetime.now(timezone.utc).isoformat(),
        }}
    )
    return {"ok": True}


@api_router.post("/auth/login/resend-verification")
async def resend_login_verification(body: dict):
    ctok = (body.get("challenge_token") or "").strip()
    u = await _pop_valid_challenge(ctok, "verify_email")
    if not await _email_configured():
        raise HTTPException(status_code=400, detail="Layanan email/SMTP belum dikonfigurasi")
    await _send_verification_otp(u)
    return {"ok": True, "message": f"Kode verifikasi baru telah dikirim ke {u['email']}"}


@api_router.post("/auth/login/2fa")
async def verify_login_2fa(body: dict, request: Request, response: Response):
    ctok = (body.get("challenge_token") or "").strip()
    code = re.sub(r"[\s-]+", "", str(body.get("code") or "")).upper()
    u = await _pop_valid_challenge(ctok, "2fa")
    secret = u.get("totp_secret") or ""
    valid = _verify_totp(secret, code)
    used_backup = None
    if not valid and u.get("totp_backup_codes"):
        for bh in u["totp_backup_codes"]:
            if bcrypt.checkpw(code.encode(), bh.encode()):
                valid = True
                used_backup = bh
                break
    if not valid:
        raise HTTPException(status_code=401, detail="Kode Authenticator (2FA) tidak valid")
    await db.auth_challenges.delete_one({"token": ctok})
    if used_backup:
        await db.users.update_one({"user_id": u["user_id"]}, {"$pull": {"totp_backup_codes": used_backup}})
    return await _issue_login_session(u, request, response, remember_me=bool(u.get("_challenge_remember_me")))


@api_router.get("/auth/security")
async def get_security_status(user: UserOut = Depends(current_user)):
    u = await db.users.find_one({"user_id": user.user_id}, {"_id": 0}) or {}
    st = await db.settings.find_one({"_id": "app"}) or {}
    email_ok = await _email_configured()
    return {
        "email": u.get("email", user.email),
        "email_verified": bool(u.get("email_verified", False)),
        "totp_enabled": bool(u.get("totp_enabled", False)),
        "has_password": bool(u.get("password_hash")),
        "backup_codes_remaining": len(u.get("totp_backup_codes") or []),
        "email_configured": email_ok,
        "smtp_configured": email_ok,
        "require_email_verification": bool(st.get("require_email_verification", False)),
    }


@api_router.post("/auth/send-verification")
async def send_self_verification(user: UserOut = Depends(current_user)):
    if not await _email_configured():
        raise HTTPException(status_code=400, detail="SMTP / layanan email belum dikonfigurasi oleh Super Admin")
    u = await db.users.find_one({"user_id": user.user_id}, {"_id": 0})
    if not u:
        raise HTTPException(status_code=404, detail="Pengguna tidak ditemukan")
    await _send_verification_otp(u)
    return {"ok": True, "email": u["email"], "email_sent": True}


@api_router.post("/auth/verify-email")
async def verify_self_email(body: dict, user: UserOut = Depends(current_user)):
    code = re.sub(r"\s+", "", str(body.get("code") or ""))
    u = await db.users.find_one({"user_id": user.user_id}, {"_id": 0}) or {}
    exp_str = u.get("email_verification_expires") or ""
    if not u.get("email_verification_code") or not exp_str or datetime.fromisoformat(exp_str) < datetime.now(timezone.utc):
        raise HTTPException(status_code=400, detail="Kode verifikasi sudah kedaluwarsa")
    if not hmac.compare_digest(str(u["email_verification_code"]), code):
        raise HTTPException(status_code=400, detail="Kode verifikasi salah")
    await db.users.update_one(
        {"user_id": user.user_id},
        {"$set": {"email_verified": True, "email_verification_code": "", "email_verification_expires": ""}}
    )
    return {"ok": True, "email_verified": True}


@api_router.post("/auth/2fa/setup")
async def setup_2fa(user: UserOut = Depends(current_user)):
    secret = _generate_totp_secret()
    await db.users.update_one({"user_id": user.user_id}, {"$set": {"totp_pending_secret": secret}})
    st = await db.settings.find_one({"_id": "app"}) or {}
    issuer = st.get("institution_name") or DEFAULT_INSTITUTION_NAME
    uri = _totp_uri(secret, user.email, issuer)
    qr_svg = _totp_qr_svg(uri)
    return {"secret": secret, "otpauth_url": uri, "qr_svg": qr_svg}


@api_router.post("/auth/2fa/enable")
async def enable_2fa(body: dict, user: UserOut = Depends(current_user)):
    code = str(body.get("code") or "").strip()
    u = await db.users.find_one({"user_id": user.user_id}, {"_id": 0}) or {}
    pending = u.get("totp_pending_secret") or ""
    if not pending:
        raise HTTPException(status_code=400, detail="Silakan klik Mulai Setup 2FA terlebih dahulu")
    if not _verify_totp(pending, code):
        raise HTTPException(status_code=400, detail="Kode Authenticator salah, pastikan jam perangkat akurat")
    plain_codes = [f"{secrets.token_hex(2).upper()}-{secrets.token_hex(2).upper()}" for _ in range(6)]
    hashed_codes = [bcrypt.hashpw(c.replace("-", "").encode(), bcrypt.gensalt()).decode() for c in plain_codes]
    await db.users.update_one(
        {"user_id": user.user_id},
        {"$set": {"totp_enabled": True, "totp_secret": pending, "totp_pending_secret": "", "totp_backup_codes": hashed_codes}}
    )
    return {"ok": True, "totp_enabled": True, "backup_codes": plain_codes}


@api_router.post("/auth/2fa/disable")
async def disable_2fa(body: dict, user: UserOut = Depends(current_user)):
    code = str(body.get("code") or "").strip()
    u = await db.users.find_one({"user_id": user.user_id}, {"_id": 0}) or {}
    if not u.get("totp_enabled"):
        return {"ok": True, "totp_enabled": False}
    if not _verify_totp(u.get("totp_secret") or "", code):
        raise HTTPException(status_code=400, detail="Kode Authenticator (6 digit) diperlukan untuk menonaktifkan 2FA")
    await db.users.update_one(
        {"user_id": user.user_id},
        {"$set": {"totp_enabled": False, "totp_secret": "", "totp_pending_secret": "", "totp_backup_codes": []}}
    )
    return {"ok": True, "totp_enabled": False}


async def seed_initial_admin():
    if not ADMIN_EMAIL or not ADMIN_PASSWORD:
        return
    clean_email = ADMIN_EMAIL.strip().lower()
    existing_by_email = await db.users.find_one({"email": clean_email})
    if existing_by_email:
        updates = {}
        if existing_by_email.get("role") != "kabid_sdm":
            updates["role"] = "kabid_sdm"
        if not existing_by_email.get("password_hash") or os.environ.get("RESET_ADMIN_PASSWORD", "").lower() in ("1", "true", "yes"):
            updates["password_hash"] = bcrypt.hashpw(ADMIN_PASSWORD.encode(), bcrypt.gensalt()).decode()
        if updates:
            await db.users.update_one({"email": clean_email}, {"$set": updates})
            logger.info(f"Super Admin synced: {clean_email}")
        return

    # If any non-demo Kabid SDM / primary admin already exists (e.g., admin email was renamed), never recreate default ADMIN_EMAIL
    has_kabid_sdm = await db.users.find_one({"$or": [{"is_primary_admin": True}, {"role": "kabid_sdm", "is_demo": {"$ne": True}}]})
    st = await db.settings.find_one({"_id": "app"}) or {}
    if has_kabid_sdm or st.get("initial_admin_renamed"):
        return

    admin_user_id = f"user_{uuid.uuid4().hex[:12]}"
    await db.users.insert_one({
        "user_id": admin_user_id,
        "email": clean_email,
        "name": ADMIN_NAME,
        "picture": "",
        "role": "kabid_sdm",  # Super Admin with full master, payroll, and employee access
        "employee_id": "",
        "is_demo": False,
        "is_primary_admin": True,
        "password_hash": bcrypt.hashpw(ADMIN_PASSWORD.encode(), bcrypt.gensalt()).decode(),
        "created_at": datetime.now(timezone.utc).isoformat(),
    })
    logger.info(f"Super Admin initialized: {clean_email}")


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
    if os.environ.get("ENABLE_DEMO_ACCOUNTS", "").strip().lower() not in ("1", "true", "yes"):
        return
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
    must_change_password: bool = False
    must_verify_email: bool = False
    is_pengelola_upa: bool = False


@api_router.get("/users")
async def list_users(user: UserOut = Depends(require_superadmin_or_viewer)):
    users = await db.users.find({}, {
        "_id": 0, "password_hash": 0, "totp_secret": 0, "totp_pending_secret": 0,
        "totp_backup_codes": 0, "email_verification_code": 0, "email_verification_expires": 0
    }).to_list(1000)
    return users


@api_router.get("/users/employees-options")
async def list_user_employee_options(user: UserOut = Depends(require_superadmin_or_viewer)):
    """Lightweight employee projection for User Management dropdowns & bulk creation."""
    return await db.employees.find(
        {},
        {"_id": 0, "id": 1, "nama": 1, "nip": 1, "email": 1, "unit": 1, "status_kepegawaian": 1, "status_aktif": 1},
    ).sort("nama", 1).to_list(5000)


@api_router.post("/users/{user_id}/reset-2fa")
async def admin_reset_2fa(user_id: str, user: UserOut = Depends(require_superadmin)):
    res = await db.users.update_one(
        {"user_id": user_id},
        {"$set": {"totp_enabled": False, "totp_secret": "", "totp_pending_secret": "", "totp_backup_codes": []}}
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Pengguna tidak ditemukan")
    return {"ok": True}


@api_router.post("/users/{user_id}/verify-email")
async def admin_verify_user_email(user_id: str, user: UserOut = Depends(require_superadmin)):
    res = await db.users.update_one(
        {"user_id": user_id},
        {"$set": {"email_verified": True, "must_verify_email": False, "email_verification_code": "", "email_verification_expires": ""}}
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Pengguna tidak ditemukan")
    return {"ok": True}


@api_router.post("/users")
async def create_user(body: UserCreate, user: UserOut = Depends(require_superadmin)):
    clean_email = body.email.strip().lower()
    if not clean_email or "@" not in clean_email or " " in clean_email:
        raise HTTPException(status_code=400, detail="Format email tidak valid atau mengandung spasi")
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
        "email_verified": False,
        "must_verify_email": bool(body.must_verify_email),
        "must_change_password": bool(body.must_change_password),
        "totp_enabled": False,
        "is_pengelola_upa": bool(body.is_pengelola_upa),
        "created_at": datetime.now(timezone.utc).isoformat()
    }
    await db.users.insert_one(new_user)
    new_user.pop("password_hash", None)
    new_user.pop("_id", None)
    emp_doc = await db.employees.find_one({"id": new_user.get("employee_id")}, {"_id": 0}) if new_user.get("employee_id") else None
    trigger_dms_webhook("user.created", build_dms_user_payload(new_user, emp_doc))
    return new_user


@api_router.post("/users/bulk-employees")
async def bulk_create_employee_users(body: dict, user: UserOut = Depends(require_superadmin)):
    """Create user accounts in bulk from employee records using their email and a standard initial password."""
    default_pwd = (body.get("default_password") or "").strip()
    if len(default_pwd) < 6:
        raise HTTPException(status_code=400, detail="Kata sandi standar minimal 6 karakter")
    role = (body.get("role") or "pegawai").strip()
    if role not in ("pegawai", "admin", "keuangan", "kabid_keuangan", "viewer"):
        raise HTTPException(status_code=400, detail="Role tidak valid untuk pembuatan massal")

    unit_filter = (body.get("unit") or "").strip()
    status_filter = (body.get("status_kepegawaian") or "").strip()
    include_resigned = bool(body.get("include_resigned", False))
    must_change = bool(body.get("must_change_password", True))
    must_verify = bool(body.get("must_verify_email", True))
    selected_ids = set(body.get("employee_ids") or [])

    emp_q: dict = {}
    if not include_resigned:
        emp_q["status_aktif"] = {"$ne": "resign"}
    if unit_filter:
        emp_q["unit"] = unit_filter
    if status_filter:
        emp_q["status_kepegawaian"] = status_filter
    if selected_ids:
        emp_q["id"] = {"$in": list(selected_ids)}

    emps = await db.employees.find(emp_q, {"_id": 0, "id": 1, "nama": 1, "nip": 1, "email": 1, "unit": 1, "jabatan": 1, "status_aktif": 1}).sort("nama", 1).to_list(5000)
    existing_users = await db.users.find({}, {"_id": 0, "email": 1, "employee_id": 1}).to_list(10000)
    used_emails = {(u.get("email") or "").strip().lower() for u in existing_users if u.get("email")}
    linked_emp_ids = {u.get("employee_id") for u in existing_users if u.get("employee_id")}

    pwd_hash = bcrypt.hashpw(default_pwd.encode(), bcrypt.gensalt()).decode()
    now_iso = datetime.now(timezone.utc).isoformat()
    created_users = []
    skipped_no_email = []
    skipped_existing = 0

    for emp in emps:
        if emp["id"] in linked_emp_ids:
            skipped_existing += 1
            continue
        raw_email = (emp.get("email") or "").strip().lower()
        if not raw_email or "@" not in raw_email or " " in raw_email:
            skipped_no_email.append({"id": emp["id"], "nama": emp.get("nama", "-"), "nip": emp.get("nip", "-")})
            continue
        if raw_email in used_emails:
            skipped_existing += 1
            continue

        new_doc = {
            "user_id": f"user_{uuid.uuid4().hex[:12]}",
            "email": raw_email,
            "name": (emp.get("nama") or raw_email.split("@")[0]).strip(),
            "picture": "",
            "role": role,
            "employee_id": emp["id"],
            "password_hash": pwd_hash,
            "email_verified": False,
            "must_verify_email": must_verify,
            "must_change_password": must_change,
            "totp_enabled": False,
            "created_at": now_iso,
        }
        await db.users.insert_one(new_doc)
        new_doc.pop("password_hash", None)
        new_doc.pop("_id", None)
        trigger_dms_webhook("user.created", build_dms_user_payload(new_doc, emp))
        used_emails.add(raw_email)
        linked_emp_ids.add(emp["id"])
        created_users.append({"user_id": new_doc["user_id"], "name": new_doc["name"], "email": raw_email})

    return {
        "created": len(created_users),
        "created_users": created_users[:100],
        "skipped_existing": skipped_existing,
        "skipped_no_email_count": len(skipped_no_email),
        "skipped_no_email": skipped_no_email[:50],
        "smtp_configured": await _email_configured(),
    }


@api_router.delete("/users/{user_id}")
async def delete_user(user_id: str, user: UserOut = Depends(require_superadmin)):
    if user.user_id == user_id:
        raise HTTPException(status_code=400, detail="Anda tidak dapat menghapus akun Anda sendiri yang sedang aktif")

    target = await db.users.find_one({"user_id": user_id})
    if not target:
        raise HTTPException(status_code=404, detail="Pengguna tidak ditemukan")

    if target.get("role") == "kabid_sdm" and not target.get("is_demo"):
        remaining = await db.users.count_documents({"role": "kabid_sdm", "is_demo": {"$ne": True}, "user_id": {"$ne": user_id}})
        if remaining == 0:
            raise HTTPException(status_code=400, detail="Minimal harus tersisa satu akun Kabid SDM aktif di sistem")

    if (target.get("email") or "").strip().lower() == ADMIN_EMAIL.strip().lower() or target.get("is_primary_admin"):
        await db.settings.update_one({"_id": "app"}, {"$set": {"initial_admin_renamed": True}}, upsert=True)

    await db.users.delete_one({"user_id": user_id})
    await db.user_sessions.delete_many({"user_id": user_id})
    trigger_dms_webhook("user.deleted", {"externalId": user_id, "email": target.get("email", "")})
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
    updates = {"password_hash": pwd_hash}
    if "must_change_password" in body:
        updates["must_change_password"] = bool(body["must_change_password"])
    await db.users.update_one({"user_id": user_id}, {"$set": updates})
    updated_u = await db.users.find_one({"user_id": user_id}, {"_id": 0, "password_hash": 0})
    if updated_u:
        emp_doc = await db.employees.find_one({"id": updated_u.get("employee_id")}, {"_id": 0}) if updated_u.get("employee_id") else None
        trigger_dms_webhook("user.updated", build_dms_user_payload(updated_u, emp_doc))
    return {"ok": True}


@api_router.patch("/users/{user_id}")
async def update_user_profile(user_id: str, body: dict, user: UserOut = Depends(require_superadmin)):
    """Update user's email (login username) and display name."""
    target = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    if not target:
        raise HTTPException(status_code=404, detail="Pengguna tidak ditemukan")

    clean_email = (body.get("email") if "email" in body else target.get("email", "")).strip().lower()
    clean_name = (body.get("name") if "name" in body else target.get("name", "")).strip()

    if not clean_email or "@" not in clean_email or " " in clean_email:
        raise HTTPException(status_code=400, detail="Format email tidak valid atau mengandung spasi")
    if not clean_name:
        raise HTTPException(status_code=400, detail="Nama lengkap pengguna wajib diisi")

    conflict = await db.users.find_one({"email": clean_email, "user_id": {"$ne": user_id}})
    if conflict:
        raise HTTPException(status_code=400, detail="Email ini sudah digunakan oleh akun pengguna lain")

    old_email = (target.get("email") or "").strip().lower()
    email_changed = clean_email != old_email
    updates = {"email": clean_email, "name": clean_name}
    if email_changed:
        updates["email_verified"] = False
        if old_email == ADMIN_EMAIL.strip().lower() or target.get("is_primary_admin"):
            updates["is_primary_admin"] = True
            await db.settings.update_one({"_id": "app"}, {"$set": {"initial_admin_renamed": True}}, upsert=True)
    await db.users.update_one(
        {"user_id": user_id},
        {"$set": updates}
    )
    updated = await db.users.find_one(
        {"user_id": user_id},
        {"_id": 0, "password_hash": 0, "totp_secret": 0, "totp_pending_secret": 0, "totp_backup_codes": 0, "email_verification_code": 0}
    )
    if updated:
        emp_doc = await db.employees.find_one({"id": updated.get("employee_id")}, {"_id": 0}) if updated.get("employee_id") else None
        trigger_dms_webhook("user.updated", build_dms_user_payload(updated, emp_doc))
    return updated


@api_router.patch("/users/{user_id}/role")
async def update_role(user_id: str, body: dict, user: UserOut = Depends(require_superadmin)):
    role = body.get("role")
    if role not in ("admin", "viewer", "keuangan", "pegawai", "kabid_sdm", "kabid_keuangan"):
        raise HTTPException(status_code=400, detail="Invalid role")
    employee_id = body.get("employee_id", "")
    updates = {"role": role, "employee_id": employee_id}
    if "is_pengelola_upa" in body:
        updates["is_pengelola_upa"] = bool(body.get("is_pengelola_upa"))
    await db.users.update_one({"user_id": user_id}, {"$set": updates})
    updated_u = await db.users.find_one({"user_id": user_id}, {"_id": 0, "password_hash": 0})
    if updated_u:
        emp_doc = await db.employees.find_one({"id": updated_u.get("employee_id")}, {"_id": 0}) if updated_u.get("employee_id") else None
        trigger_dms_webhook("user.updated", build_dms_user_payload(updated_u, emp_doc))
    return {"ok": True}


# ---------- Employees ----------
class ResignRequest(BaseModel):
    tanggal_resign: str
    alasan_resign: str
    keterangan_resign: Optional[str] = ""


def _build_employee_filter_query(
    status_aktif: Optional[str] = None,
    unit: Optional[str] = None,
    status_kepegawaian: Optional[str] = None,
    jabatan: Optional[str] = None,
    search_q: Optional[str] = None,
) -> dict:
    clauses = []
    if status_aktif == "aktif":
        clauses.append({"$or": [{"status_aktif": "aktif"}, {"status_aktif": {"$exists": False}}, {"status_aktif": ""}]})
    elif status_aktif == "resign":
        clauses.append({"status_aktif": "resign"})
    if unit and unit != "all":
        clauses.append({"unit": unit})
    if status_kepegawaian and status_kepegawaian != "all":
        clauses.append({"status_kepegawaian": status_kepegawaian})
    if jabatan and jabatan != "all":
        clauses.append({"jabatan": jabatan})
    if search_q and search_q.strip():
        rx = {"$regex": re.escape(search_q.strip()), "$options": "i"}
        clauses.append({"$or": [{"nama": rx}, {"nip": rx}, {"jabatan": rx}, {"unit": rx}, {"alasan_resign": rx}]})
    if not clauses:
        return {}
    return clauses[0] if len(clauses) == 1 else {"$and": clauses}


def _parse_date_str(val: Optional[str]) -> Optional[date]:
    s = (val or "").strip()
    if not s:
        return None
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%Y/%m/%d"):
        try:
            return datetime.strptime(s[:10], fmt).date()
        except ValueError:
            continue
    return None


async def _kegiatan_summary_by_year(years: set[int]) -> dict[int, tuple[int, dict[str, int]]]:
    """Return {tahun: (total_kegiatan, {emp_id: hadir_count})} across all requested years."""
    clean_years = sorted({int(y) for y in years if y})
    if not clean_years:
        return {}
    events = await db.kegiatan_yayasan.find(
        {"tahun": {"$in": clean_years}},
        {"_id": 0, "tahun": 1, "peserta_hadir": 1},
    ).to_list(5000)
    res: dict[int, tuple[int, dict[str, int]]] = {y: (0, {}) for y in clean_years}
    for ev in events:
        yr = int(ev.get("tahun") or 0)
        if yr not in res:
            res[yr] = (0, {})
        tot, counts = res[yr]
        tot += 1
        for eid in set(ev.get("peserta_hadir") or []):
            counts[eid] = counts.get(eid, 0) + 1
        res[yr] = (tot, counts)
    return res


def _kegiatan_emp_info(emp_id: str, yr: int, summary_map: dict[int, tuple[int, dict[str, int]]]) -> dict:
    tot, counts = summary_map.get(yr, (0, {}))
    if tot <= 0:
        return {"tahun": yr, "hadir": 0, "total": 0, "persen": None, "nilai": None}
    hadir = int(counts.get(emp_id, 0))
    rasio = hadir / tot
    return {
        "tahun": yr,
        "hadir": hadir,
        "total": tot,
        "persen": round(rasio * 100, 1),
        "nilai": round(rasio * 10, 2),
    }


def _penilaian_year_of(doc: dict) -> int:
    yr = str(doc.get("tahun") or "") if doc.get("tahun") else str(doc.get("periode") or "")[:4]
    if yr.isdigit():
        return int(yr)
    now_wib = datetime.now(timezone(timedelta(hours=7)))
    return now_wib.year


def _is_penilaian_approved(doc: Optional[dict]) -> bool:
    if not doc:
        return False
    if doc.get("approved") is True:
        return True
    return str(doc.get("status") or "").strip().lower() in ("approved", "disetujui")


async def _attach_latest_nilai_kinerja(docs: list[dict], viewer: Optional[UserOut] = None) -> None:
    emp_ids = [d.get("id") for d in docs if d.get("id")]
    if not emp_ids:
        return
    pens = await db.penilaian.find(
        {"pegawai_id": {"$in": emp_ids}},
        {"_id": 0, "pegawai_id": 1, "tahun": 1, "periode": 1, "aspek_atasan": 1, "aspek_atasan_tidak_langsung": 1, "nilai_disiplin_kabid": 1, "rata_akhir": 1, "status": 1, "approved": 1, "created_at": 1},
    ).sort("created_at", -1).to_list(20000)
    latest: dict = {}
    latest_approved: dict = {}
    for p in pens:
        latest.setdefault(p["pegawai_id"], p)
        if _is_penilaian_approved(p):
            latest_approved.setdefault(p["pegawai_id"], p)
    years = {_penilaian_year_of(p) for p in latest.values()}
    keg_map = await _kegiatan_summary_by_year(years)
    st_app = await db.settings.find_one({"_id": "app"}) or {}
    b_u, b_k = _penilaian_weights(st_app)
    b_t1, b_t2 = _penilaian_tier_weights(st_app)
    for d in docs:
        eid = d.get("id")
        is_self_restricted = bool(viewer and viewer.role != "kabid_sdm" and eid == viewer.employee_id)
        lp = latest_approved.get(eid) if is_self_restricted else latest.get(eid)
        if lp:
            yr = _penilaian_year_of(lp)
            kinfo = _kegiatan_emp_info(eid or "", yr, keg_map)
            scores = _compute_penilaian_scores(lp, kinfo["nilai"], b_u, b_k, b_t1, b_t2)
            d["nilai_kinerja"] = float(scores["rata_akhir"])
            d["nilai_kinerja_periode"] = lp.get("periode") or ""
        else:
            d["nilai_kinerja"] = None
            d["nilai_kinerja_periode"] = ""


@api_router.get("/employees")
async def list_employees(
    user: UserOut = Depends(current_user),
    status_aktif: Optional[str] = Query(None),
    unit: Optional[str] = Query(None),
    status_kepegawaian: Optional[str] = Query(None),
    jabatan: Optional[str] = Query(None),
    q_text: Optional[str] = Query(None, alias="q"),
):
    effective_unit = (user.unit or "__none__") if user.employee_scope == "unit" else unit
    q = _build_employee_filter_query(status_aktif, effective_unit, status_kepegawaian, jabatan, q_text)

    if user.employee_scope == "self":
        own = await db.employees.find({"id": user.employee_id or "-", **q}, {"_id": 0}).to_list(1)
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
    await _attach_latest_nilai_kinerja(docs, viewer=user)
    for d in docs:
        if not d.get("status_aktif"):
            d["status_aktif"] = "aktif"
        if user.role not in GAJI_VIEW_ROLES:
            d.pop("gaji_template", None)
    return docs


async def _check_emp_view_access(user: UserOut, emp_id: str, emp_doc: Optional[dict] = None):
    if user.employee_scope == "all":
        return
    if user.employee_scope == "unit":
        if not emp_id:
            return
        if emp_id == user.employee_id:
            return
        doc = emp_doc or await db.employees.find_one({"id": emp_id}, {"_id": 0, "unit": 1})
        if doc and (doc.get("unit") or "").strip() == (user.unit or "").strip() and (user.unit or "").strip():
            return
        raise HTTPException(status_code=403, detail="Anda hanya dapat melihat data pegawai di unit Anda")
    if user.employee_id != emp_id:
        raise HTTPException(status_code=403, detail="Pegawai hanya dapat melihat data dirinya sendiri")


@api_router.get("/employees/birthdays-week")
async def get_weekly_birthdays(user: UserOut = Depends(current_user)):
    """Daftar pegawai aktif yang berulang tahun dalam 7 hari ke depan (termasuk hari ini), untuk semua pegawai."""
    today = datetime.now(timezone(timedelta(hours=7))).date()
    docs = await db.employees.find(
        {"status_aktif": {"$ne": "resign"}},
        {"_id": 0, "id": 1, "nama": 1, "unit": 1, "jabatan": 1, "tanggal_lahir": 1, "foto": 1},
    ).to_list(5000)

    items = []
    for d in docs:
        dob = _parse_date_str(d.get("tanggal_lahir"))
        if not dob:
            continue
        bday_this = date(today.year, dob.month, min(dob.day, calendar.monthrange(today.year, dob.month)[1]))
        diff = (bday_this - today).days
        if diff < 0:
            next_y = today.year + 1
            bday_next = date(next_y, dob.month, min(dob.day, calendar.monthrange(next_y, dob.month)[1]))
            diff = (bday_next - today).days
            target_date = bday_next
        else:
            target_date = bday_this

        if 0 <= diff <= 6:
            items.append({
                "id": d.get("id"),
                "nama": d.get("nama") or "-",
                "unit": d.get("unit") or "-",
                "jabatan": d.get("jabatan") or "-",
                "foto": d.get("foto") or "",
                "tanggal_ultah": target_date.isoformat(),
                "hari": target_date.day,
                "bulan_nama": BULAN_ID[target_date.month - 1],
                "days_diff": diff,
            })

    items.sort(key=lambda x: (x["days_diff"], x["nama"].lower()))
    return {"today": today.isoformat(), "items": items}


@api_router.get("/employees/{emp_id}")
async def get_employee(emp_id: str, user: UserOut = Depends(current_user)):
    doc = await db.employees.find_one({"id": emp_id}, {"_id": 0})
    if not doc:
        await _check_emp_view_access(user, emp_id, None)
        raise HTTPException(status_code=404, detail="Not found")
    await _check_emp_view_access(user, emp_id, doc)
    if not doc.get("status_aktif"):
        doc["status_aktif"] = "aktif"
    if user.role not in GAJI_VIEW_ROLES:
        doc.pop("gaji_template", None)
    return doc


class SelfHistoryUpdate(BaseModel):
    keluarga: Optional[List[FamilyMember]] = None
    pendidikan: Optional[List[Education]] = None
    karir: Optional[List[Career]] = None
    pelatihan: Optional[List[Training]] = None


@api_router.put("/employees/{emp_id}/riwayat")
async def update_employee_self_history(emp_id: str, body: SelfHistoryUpdate, user: UserOut = Depends(current_user)):
    """Allow an employee (or admin/Kabid SDM) to update their own keluarga, pendidikan, karir, and pelatihan."""
    if user.employee_id != emp_id and user.role not in HR_ROLES:
        raise HTTPException(status_code=403, detail="Anda hanya dapat mengubah data milik diri sendiri")
    existing = await db.employees.find_one({"id": emp_id}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Pegawai tidak ditemukan")

    updates: dict = {}
    if body.keluarga is not None:
        cleaned = []
        for idx, k in enumerate(body.keluarga, start=1):
            if not k.hubungan.strip() or not k.nama.strip():
                raise HTTPException(status_code=400, detail=f"Baris keluarga #{idx}: Hubungan dan Nama wajib diisi")
            cleaned.append({**k.model_dump(), "hubungan": k.hubungan.strip(), "nama": k.nama.strip()})
        updates["keluarga"] = cleaned
    if body.pendidikan is not None:
        cleaned = []
        for idx, p in enumerate(body.pendidikan, start=1):
            if not p.jenjang.strip() or not p.nama_institusi.strip():
                raise HTTPException(status_code=400, detail=f"Baris pendidikan #{idx}: Jenjang dan Nama Institusi wajib diisi")
            cleaned.append({**p.model_dump(), "jenjang": p.jenjang.strip(), "nama_institusi": p.nama_institusi.strip()})
        updates["pendidikan"] = cleaned
    if body.karir is not None:
        cleaned = []
        for idx, k in enumerate(body.karir, start=1):
            if not k.jabatan.strip() or not k.instansi.strip():
                raise HTTPException(status_code=400, detail=f"Baris riwayat kerja #{idx}: Jabatan dan Instansi wajib diisi")
            cleaned.append({**k.model_dump(), "jabatan": k.jabatan.strip(), "instansi": k.instansi.strip()})
        updates["karir"] = cleaned
    if body.pelatihan is not None:
        cleaned = []
        for idx, p in enumerate(body.pelatihan, start=1):
            if not p.nama_pelatihan.strip():
                raise HTTPException(status_code=400, detail=f"Baris pelatihan #{idx}: Nama Pelatihan wajib diisi")
            cleaned.append({**p.model_dump(), "nama_pelatihan": p.nama_pelatihan.strip()})
        updates["pelatihan"] = cleaned

    if not updates:
        raise HTTPException(status_code=400, detail="Tidak ada data yang dikirim untuk diperbarui")

    updates["updated_at"] = datetime.now(timezone.utc).isoformat()
    await db.employees.update_one({"id": emp_id}, {"$set": updates})
    result = {**existing, **updates}
    if user.role not in GAJI_ROLES:
        result.pop("gaji_template", None)
    return result


async def _trigger_employee_dms_event(emp_doc: Optional[dict], event: str = "user.updated", force_without_user: bool = False):
    if not emp_doc:
        return
    emp_id = emp_doc.get("id") or ""
    email = (emp_doc.get("email") or "").strip().lower()
    or_filters = []
    if emp_id:
        or_filters.append({"employee_id": emp_id})
    if email:
        or_filters.append({"email": email})
    linked_users = []
    if or_filters:
        linked_users = await db.users.find(
            {"$or": or_filters},
            {"_id": 0, "password_hash": 0, "totp_secret": 0, "totp_pending_secret": 0, "totp_backup_codes": 0, "email_verification_code": 0},
        ).to_list(10)
    if linked_users:
        for lu in linked_users:
            trigger_dms_webhook(event, build_dms_user_payload(lu, emp_doc))
    elif force_without_user and (email or emp_id):
        fallback_user = {"user_id": emp_id, "email": email, "name": emp_doc.get("nama", ""), "role": "pegawai"}
        trigger_dms_webhook(event, build_dms_user_payload(fallback_user, emp_doc))


@api_router.post("/employees/{emp_id}/resign")
async def resign_employee(emp_id: str, body: ResignRequest, user: UserOut = Depends(require_employee_editor)):
    emp = await db.employees.find_one({"id": emp_id})
    if not emp:
        raise HTTPException(status_code=404, detail="Pegawai tidak ditemukan")
    _assert_unit_editable(user, emp.get("unit"))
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
    updated_emp = await db.employees.find_one({"id": emp_id}, {"_id": 0})
    await _trigger_employee_dms_event(updated_emp, "employee.resign", force_without_user=True)
    return {"ok": True, "id": emp_id, "status_aktif": "resign"}


@api_router.post("/employees/{emp_id}/activate")
async def activate_employee(emp_id: str, user: UserOut = Depends(require_employee_editor)):
    emp = await db.employees.find_one({"id": emp_id})
    if not emp:
        raise HTTPException(status_code=404, detail="Pegawai tidak ditemukan")
    _assert_unit_editable(user, emp.get("unit"))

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
    updated_emp = await db.employees.find_one({"id": emp_id}, {"_id": 0})
    await _trigger_employee_dms_event(updated_emp, "user.updated", force_without_user=False)
    return {"ok": True, "id": emp_id, "status_aktif": "aktif"}


@api_router.post("/employees")
async def create_employee(body: EmployeeBase, user: UserOut = Depends(require_employee_editor)):
    _assert_unit_editable(user, body.unit)
    emp = Employee(**body.model_dump())
    doc = emp.model_dump()
    await db.employees.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api_router.put("/employees/{emp_id}")
async def update_employee(emp_id: str, body: EmployeeBase, user: UserOut = Depends(require_employee_editor)):
    existing = await db.employees.find_one({"id": emp_id}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Not found")
    _assert_unit_editable(user, existing.get("unit"))
    _assert_unit_editable(user, body.unit)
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
    await _trigger_employee_dms_event(result, "user.updated", force_without_user=False)
    if user.role not in GAJI_ROLES:
        result.pop("gaji_template", None)
    return result


@api_router.delete("/employees/{emp_id}")
async def delete_employee(emp_id: str, user: UserOut = Depends(require_admin)):
    existing = await db.employees.find_one({"id": emp_id}, {"_id": 0})
    res = await db.employees.delete_one({"id": emp_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    if existing:
        await _trigger_employee_dms_event({**existing, "status_aktif": "resign"}, "employee.resign", force_without_user=True)
    return {"ok": True}


@api_router.post("/employees/bulk-status")
async def bulk_update_status(body: dict, user: UserOut = Depends(require_employee_editor)):
    """Change employment status for many employees at once (PTY/PTTY/PKWT/CAPEG/Freelance)."""
    ids = body.get("ids") or []
    status = (body.get("status_kepegawaian") or "").strip()
    if not ids:
        raise HTTPException(status_code=400, detail="Tidak ada pegawai dipilih")
    if status not in STATUS_CODES:
        raise HTTPException(status_code=400, detail="Status harus salah satu: PTY, PTTY, PKWT, CAPEG, Freelance")
    if user.employee_scope == "unit":
        foreign = await db.employees.count_documents({"id": {"$in": ids}, "unit": {"$ne": user.unit}})
        if foreign > 0:
            raise HTTPException(status_code=403, detail=f"Hanya dapat mengubah status pegawai unit {user.unit}")
    res = await db.employees.update_many(
        {"id": {"$in": ids}},
        {"$set": {"status_kepegawaian": status, "updated_at": datetime.now(timezone.utc).isoformat()}})
    return {"ok": True, "updated": res.modified_count, "status_kepegawaian": status}


# ---------- Photo upload ----------
@api_router.post("/employees/{emp_id}/photo")
async def upload_photo(emp_id: str, file: UploadFile = File(...), user: UserOut = Depends(require_employee_editor)):
    existing = await db.employees.find_one({"id": emp_id}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Employee not found")
    _assert_unit_editable(user, existing.get("unit"))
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
    # Object-level authorization: only serve objects under this app's prefix,
    # reject path traversal, and never serve sensitive backup exports here.
    safe_prefix = f"{APP_NAME}/"
    if ".." in path or path.startswith("/") or not path.startswith(safe_prefix) or path.startswith(f"{APP_NAME}/backups/"):
        raise HTTPException(status_code=403, detail="Akses file tidak diizinkan")

    # Public branding images configured in settings (logo & login background) must load on /login before auth
    st = await db.settings.find_one({"_id": "app"}, {"_id": 0, "logo_path": 1, "login_bg_path": 1}) or {}
    is_public_asset = bool(path) and path in (st.get("logo_path") or "", st.get("login_bg_path") or "")

    if not is_public_asset:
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
    try:
        data, content_type = get_object(path)
        return Response(content=data, media_type=content_type)
    except (FileNotFoundError, requests.HTTPError):
        raise HTTPException(status_code=404, detail="File tidak ditemukan")


# ---------- Statistics ----------
@api_router.get("/stats/dashboard")
async def dashboard_stats(user: UserOut = Depends(current_user)):
    if user.dashboard_scope == "none":
        raise HTTPException(status_code=403, detail="Tidak berhak")
    emp_q = {}
    if user.dashboard_scope == "unit":
        emp_q = {"unit": user.unit or "__none__"}
    docs = await db.employees.find(emp_q, {"_id": 0}).to_list(2000)
    active_docs = [d for d in docs if (d.get("status_aktif") or "aktif").strip().lower() != "resign"]
    total = len(active_docs)
    resigned_count = len(docs) - total
    by_gender = {"L": 0, "P": 0}
    by_jabatan: dict = {}
    by_unit: dict = {}
    by_status: dict = {}
    for d in active_docs:
        by_gender[d.get("gender", "L")] = by_gender.get(d.get("gender", "L"), 0) + 1
        j = d.get("jabatan") or "-"
        u = d.get("unit") or "-"
        s = d.get("status_kepegawaian") or "-"
        by_jabatan[j] = by_jabatan.get(j, 0) + 1
        by_unit[u] = by_unit.get(u, 0) + 1
        by_status[s] = by_status.get(s, 0) + 1

    today = datetime.now(timezone(timedelta(hours=7))).date()
    birthdays_this_month = []
    approaching_retirement = []
    for d in active_docs:
        dob = _parse_date_str(d.get("tanggal_lahir"))
        if not dob:
            continue
        if dob.month == today.month:
            last_day = calendar.monthrange(today.year, dob.month)[1]
            bday_day = min(dob.day, last_day)
            bday_this_year = date(today.year, dob.month, bday_day)
            days_diff = (bday_this_year - today).days
            birthdays_this_month.append({
                "id": d.get("id"),
                "nip": d.get("nip") or "",
                "nama": d.get("nama") or "",
                "jabatan": d.get("jabatan") or "",
                "unit": d.get("unit") or "",
                "tanggal_lahir": d.get("tanggal_lahir") or "",
                "tanggal_ultah": bday_this_year.isoformat(),
                "hari": bday_day,
                "usia_ke": today.year - dob.year,
                "days_diff": days_diff,
            })

        pensiun_year = dob.year + 56
        pensiun_day = min(dob.day, calendar.monthrange(pensiun_year, dob.month)[1])
        pensiun_date = date(pensiun_year, dob.month, pensiun_day)
        days_to_pensiun = (pensiun_date - today).days
        if days_to_pensiun <= 5 * 366:
            age_y = today.year - dob.year
            age_m = today.month - dob.month
            if today.day < dob.day:
                age_m -= 1
            if age_m < 0:
                age_y -= 1
                age_m += 12
            approaching_retirement.append({
                "id": d.get("id"),
                "nip": d.get("nip") or "",
                "nama": d.get("nama") or "",
                "jabatan": d.get("jabatan") or "",
                "unit": d.get("unit") or "",
                "tanggal_lahir": d.get("tanggal_lahir") or "",
                "tanggal_pensiun": pensiun_date.isoformat(),
                "usia_tahun": age_y,
                "usia_bulan": age_m,
                "days_to_pensiun": days_to_pensiun,
            })

    birthdays_this_month.sort(
        key=lambda x: (0 if x["days_diff"] >= 0 else 1, x["days_diff"] if x["days_diff"] >= 0 else -x["days_diff"], x["nama"].lower())
    )
    approaching_retirement.sort(key=lambda x: (x["days_to_pensiun"], x["nama"].lower()))

    return {
        "scope": user.dashboard_scope,
        "unit_name": user.unit if user.dashboard_scope == "unit" else "",
        "total": total,
        "total_aktif": total,
        "total_resign": resigned_count,
        "gender": [{"name": "Laki-laki", "value": by_gender.get("L", 0)},
                   {"name": "Perempuan", "value": by_gender.get("P", 0)}],
        "jabatan": [{"name": k, "value": v} for k, v in sorted(by_jabatan.items(), key=lambda x: -x[1])],
        "unit": [{"name": k, "value": v} for k, v in sorted(by_unit.items(), key=lambda x: -x[1])],
        "status_kepegawaian": [{"name": k, "value": v} for k, v in by_status.items()],
        "bulan_ini": BULAN_ID[today.month - 1],
        "ulang_tahun_bulan_ini": birthdays_this_month,
        "mendekati_pensiun": approaching_retirement,
    }


MOOD_OPTIONS = {
    "gembira": "Gembira",
    "senang": "Senang",
    "biasa": "Biasa",
    "bosan": "Bosan",
    "lapar": "Lapar",
    "sedih": "Sedih",
    "marah": "Marah",
    "lelah": "Lelah",
}


@api_router.get("/mood/today")
async def get_today_mood(user: UserOut = Depends(current_user)):
    today_wib = datetime.now(timezone(timedelta(hours=7))).date().isoformat()
    doc = await db.employee_moods.find_one(
        {"user_id": user.user_id, "tanggal": today_wib},
        {"_id": 0},
    )
    return {
        "tanggal": today_wib,
        "checked_in": bool(doc),
        "mood": doc.get("mood") if doc else None,
        "label": doc.get("label") if doc else None,
        "updated_at": doc.get("updated_at") if doc else None,
    }


@api_router.post("/mood/checkin")
async def submit_today_mood(body: dict, user: UserOut = Depends(current_user)):
    mood_key = str(body.get("mood") or "").strip().lower()
    if mood_key not in MOOD_OPTIONS:
        raise HTTPException(status_code=400, detail="Pilihan mood tidak valid")
    today_wib = datetime.now(timezone(timedelta(hours=7))).date().isoformat()
    now_iso = datetime.now(timezone.utc).isoformat()
    doc = {
        "user_id": user.user_id,
        "employee_id": user.employee_id or "",
        "nama": user.name or "",
        "unit": user.unit or "",
        "role": user.role or "",
        "mood": mood_key,
        "label": MOOD_OPTIONS[mood_key],
        "tanggal": today_wib,
        "updated_at": now_iso,
    }
    await db.employee_moods.update_one(
        {"user_id": user.user_id, "tanggal": today_wib},
        {"$set": doc, "$setOnInsert": {"id": str(uuid.uuid4()), "created_at": now_iso}},
        upsert=True,
    )
    return {"ok": True, **doc}


@api_router.get("/mood/summary")
async def get_mood_summary(user: UserOut = Depends(current_user)):
    """Rekap klik mood pegawai dalam periode 1 hari (hari ini WIB)."""
    today_wib = datetime.now(timezone(timedelta(hours=7))).date().isoformat()
    docs = await db.employee_moods.find(
        {"tanggal": today_wib},
        {"_id": 0, "user_id": 1, "mood": 1},
    ).to_list(5000)
    count_map = {k: 0 for k in MOOD_OPTIONS}
    my_mood = None
    for d in docs:
        mk = str(d.get("mood") or "").strip().lower()
        if mk in count_map:
            count_map[mk] += 1
        if d.get("user_id") == user.user_id:
            my_mood = mk or None
    counts = [
        {"mood": k, "label": lbl, "count": count_map[k]}
        for k, lbl in MOOD_OPTIONS.items()
    ]
    return {
        "tanggal": today_wib,
        "total": sum(count_map.values()),
        "my_mood": my_mood,
        "counts": counts,
    }


# ---------- Dashboard Rekap Widget (Current Month) ----------
@api_router.get("/stats/current-month-rekap")
async def current_month_rekap(user: UserOut = Depends(current_user)):
    if user.role not in (*GAJI_ROLES, "admin", "viewer") or user.dashboard_scope == "unit":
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
DEFAULT_LOGIN_HEADLINE = "Kelola data pegawai institusi Anda dengan presisi."
DEFAULT_LOGIN_DESCRIPTION = "Sistem informasi manajemen kepegawaian terintegrasi: data pribadi, presensi biometric, penilaian kinerja, dan penggajian."

@api_router.get("/settings")
async def get_settings(response: Response, user: UserOut = Depends(current_user)):
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    s = await db.settings.find_one({"_id": "app"}) or {}
    s.pop("_id", None)
    smtp_pass = s.get("smtp_pass") or ""
    return {
        "institution_name": s.get("institution_name", DEFAULT_INSTITUTION_NAME),
        "institution_subtitle": s.get("institution_subtitle", "Guru & Pegawai"),
        "login_headline": s.get("login_headline") or DEFAULT_LOGIN_HEADLINE,
        "login_description": s.get("login_description") or DEFAULT_LOGIN_DESCRIPTION,
        "logo_path": s.get("logo_path", ""),
        "brand_color": s.get("brand_color", DEFAULT_BRAND_COLOR),
        "login_bg_path": s.get("login_bg_path", ""),
        "custom_employee_fields": s.get("custom_employee_fields", []),
        "aspek_penilaian": s.get("aspek_penilaian") or DEFAULT_ASPEK,
        "aspek_khusus_jabatan": s.get("aspek_khusus_jabatan") or {},
        "bobot_umum": _penilaian_weights(s)[0],
        "bobot_khusus": _penilaian_weights(s)[1],
        "bobot_tier1": _penilaian_tier_weights(s)[0],
        "bobot_tier2": _penilaian_tier_weights(s)[1],
        "jam_masuk_jabatan": s.get("jam_masuk_jabatan") or {},
        "aturan_presensi_jabatan": s.get("aturan_presensi_jabatan") or {},
        "qris_path": s.get("qris_path", ""),
        "google_client_id": s.get("google_client_id") or GOOGLE_CLIENT_ID,
        "require_email_verification": bool(s.get("require_email_verification", False)),
        "smtp_host": s.get("smtp_host", "") or SMTP_HOST,
        "smtp_port": int(s.get("smtp_port") or SMTP_PORT or 587),
        "smtp_user": s.get("smtp_user", "") or SMTP_USER,
        "smtp_pass": "********" if smtp_pass else "",
        "smtp_pass_set": bool(smtp_pass or SMTP_PASS),
        "smtp_from_email": s.get("smtp_from_email", "") or SMTP_FROM_EMAIL,
        "smtp_use_tls": bool(s.get("smtp_use_tls", SMTP_USE_TLS)),
        "smtp_configured": _cfg_has_email(await _get_email_cfg()),
        "payroll_cutoff_start_day": int(s.get("payroll_cutoff_start_day") or 21),
        "payroll_cutoff_end_day": int(s.get("payroll_cutoff_end_day") or 20),
        "payroll_cutoff_mode": s.get("payroll_cutoff_mode") or "prev_to_curr",
        "google_calendars": s.get("google_calendars") or [],
        "google_calendar_api_key": "********" if s.get("google_calendar_api_key") else "",
        "google_calendar_api_key_set": bool(s.get("google_calendar_api_key")),
        "cuti_tahunan_policy": s.get("cuti_tahunan_policy") or "jabatan_tertentu",
        "jabatan_cuti_tahunan": s.get("jabatan_cuti_tahunan") or [],
        "cuti_tahunan_policy_configured": bool(s.get("cuti_tahunan_policy_configured", False)),
        "gaji_preset_insentif": _ensure_ekskul_insentif_preset(_normalize_gaji_presets(s.get("gaji_preset_insentif"), DEFAULT_GAJI_PRESET_INSENTIF)),
        "gaji_preset_potongan": _normalize_gaji_presets(s.get("gaji_preset_potongan"), DEFAULT_GAJI_PRESET_POTONGAN),
    }


@api_router.get("/settings/public")
async def get_public_settings():
    s = await db.settings.find_one({"_id": "app"}) or {}
    return {
        "institution_name": s.get("institution_name", DEFAULT_INSTITUTION_NAME),
        "institution_subtitle": s.get("institution_subtitle", "Guru & Pegawai"),
        "login_headline": s.get("login_headline") or DEFAULT_LOGIN_HEADLINE,
        "login_description": s.get("login_description") or DEFAULT_LOGIN_DESCRIPTION,
        "logo_path": s.get("logo_path", ""),
        "brand_color": s.get("brand_color", DEFAULT_BRAND_COLOR),
        "login_bg_path": s.get("login_bg_path", ""),
        "google_client_id": s.get("google_client_id") or GOOGLE_CLIENT_ID,
        "require_email_verification": bool(s.get("require_email_verification", False)),
        "smtp_configured": _cfg_has_email(s),
    }


DEFAULT_ASPEK = ["Disiplin & Kehadiran", "Kualitas Kerja", "Tanggung Jawab", "Kerjasama Tim", "Inisiatif & Kreativitas"]
STATUS_CODES = ["PTY", "PTTY", "PKWT", "CAPEG", "Freelance"]
TATAP_MUKA = "Tunjangan Tatap Muka"

DEFAULT_GAJI_PRESET_INSENTIF = [
    {"nama": n, "default_jumlah": 0}
    for n in [
        "Tunjangan Transport", "Tunjangan Makan", "Tunjangan Kehadiran",
        "Honor Mengajar (JP)", "Honor Piket", "Honor Wali Kelas",
        "Honor Ekskul", "Honor Ekstrakurikuler", "Honor Lembur", "Insentif Kinerja",
        "Tunjangan Hari Raya",
    ]
]
DEFAULT_GAJI_PRESET_POTONGAN = [
    {"nama": n, "default_jumlah": 0}
    for n in [
        "BPJS Kesehatan", "BPJS Ketenagakerjaan", "PPh21",
        "Pinjaman Koperasi", "Iuran Koperasi", "Kas Yayasan",
        "Potongan Absensi", "Zakat/Infak",
    ]
]


def _normalize_gaji_presets(raw_list, fallback: list[dict]) -> list[dict]:
    if raw_list is None:
        return [dict(x) for x in fallback]
    out = []
    seen = set()
    for item in raw_list:
        qty_v = None
        tarif_v = None
        if isinstance(item, str):
            nama, val = item.strip(), 0.0
        elif isinstance(item, dict):
            nama = str(item.get("nama") or "").strip()
            try:
                val = max(0.0, float(item.get("default_jumlah") or 0))
            except (TypeError, ValueError):
                val = 0.0
            if item.get("qty") is not None or item.get("tarif") is not None:
                try:
                    qty_v = max(0.0, float(item.get("qty") or 0))
                    tarif_v = max(0.0, float(item.get("tarif") or 0))
                    if qty_v > 0 or tarif_v > 0:
                        val = round(qty_v * tarif_v, 2)
                except (TypeError, ValueError):
                    qty_v, tarif_v = None, None
        else:
            continue
        if not nama or nama.lower() in seen:
            continue
        seen.add(nama.lower())
        entry = {"nama": nama, "default_jumlah": round(val, 2)}
        if qty_v is not None and tarif_v is not None:
            entry["qty"] = round(qty_v, 2)
            entry["tarif"] = round(tarif_v, 2)
        out.append(entry)
    return out


def _ensure_ekskul_insentif_preset(presets: list[dict]) -> list[dict]:
    names = {str(p.get("nama") or "").strip().lower() for p in presets}
    if "honor ekskul" not in names and "honor ekstrakurikuler" not in names:
        presets.append({"nama": "Honor Ekskul", "qty": 1, "tarif": 0, "default_jumlah": 0})
    return presets


@api_router.get("/gaji/presets")
async def get_gaji_presets(user: UserOut = Depends(current_user)):
    s = await db.settings.find_one({"_id": "app"}) or {}
    return {
        "insentif": _ensure_ekskul_insentif_preset(_normalize_gaji_presets(s.get("gaji_preset_insentif"), DEFAULT_GAJI_PRESET_INSENTIF)),
        "potongan": _normalize_gaji_presets(s.get("gaji_preset_potongan"), DEFAULT_GAJI_PRESET_POTONGAN),
    }


@api_router.put("/gaji/presets")
async def put_gaji_presets(body: dict, user: UserOut = Depends(current_user)):
    if user.role not in GAJI_ROLES:
        raise HTTPException(status_code=403, detail="Tidak berhak mengelola preset gaji")
    s = await db.settings.find_one({"_id": "app"}) or {}
    updates = {}
    if "insentif" in body:
        updates["gaji_preset_insentif"] = _normalize_gaji_presets(body.get("insentif") or [], [])
    if "potongan" in body:
        updates["gaji_preset_potongan"] = _normalize_gaji_presets(body.get("potongan") or [], [])
    if not updates:
        raise HTTPException(status_code=400, detail="Data preset tidak boleh kosong")
    await db.settings.update_one({"_id": "app"}, {"$set": updates}, upsert=True)
    merged = {**s, **updates}
    return {
        "insentif": _normalize_gaji_presets(merged.get("gaji_preset_insentif"), DEFAULT_GAJI_PRESET_INSENTIF),
        "potongan": _normalize_gaji_presets(merged.get("gaji_preset_potongan"), DEFAULT_GAJI_PRESET_POTONGAN),
    }


def _status_code(status: str) -> str:
    s = (status or "").upper()
    for c in ("PTTY", "PTY", "PKWT", "CAPEG", "FREELANCE"):
        if c in s:
            return "Freelance" if c == "FREELANCE" else c
    return ""


def _is_freelance(status: str) -> bool:
    return _status_code(status) == "Freelance"


def _label_pokok(status: str) -> str:
    c = _status_code(status)
    return TATAP_MUKA if c == "PTTY" else ("Freelance" if c == "Freelance" else ("Tunjangan Pokok" if c == "PKWT" else "Gaji/Tunjangan Pokok"))


def _normalize_aspek_map(umum_raw, khusus_raw) -> tuple[list[str], dict[str, list[str]]]:
    umum: list[str] = []
    umum_seen: set[str] = set()
    for n in (umum_raw or []):
        s = str(n).strip()
        if not s:
            continue
        low = s.lower()
        if low in umum_seen:
            raise HTTPException(status_code=400, detail=f"Aspek umum '{s}' duplikat")
        umum_seen.add(low)
        umum.append(s)
    if not umum:
        raise HTTPException(status_code=400, detail="Minimal 1 Aspek Umum wajib diisi")

    khusus_out: dict[str, list[str]] = {}
    if isinstance(khusus_raw, dict):
        for raw_jab, raw_list in khusus_raw.items():
            jab = str(raw_jab or "").strip()
            if not jab:
                continue
            items: list[str] = []
            seen_k: set[str] = set()
            for n in (raw_list or []):
                s = str(n).strip()
                if not s:
                    continue
                low = s.lower()
                if low in umum_seen:
                    raise HTTPException(status_code=400, detail=f"Aspek khusus '{s}' pada jabatan '{jab}' sudah ada di Aspek Umum")
                if low in seen_k:
                    raise HTTPException(status_code=400, detail=f"Aspek khusus '{s}' pada jabatan '{jab}' duplikat")
                seen_k.add(low)
                items.append(s)
            if items:
                khusus_out[jab] = items
    return umum, khusus_out


def _aspek_for_jabatan(st: dict, jabatan: Optional[str]) -> tuple[list[str], list[str]]:
    umum = [str(n).strip() for n in (st.get("aspek_penilaian") or DEFAULT_ASPEK) if str(n).strip()]
    umum_low = {u.lower() for u in umum}
    khusus_map = st.get("aspek_khusus_jabatan") or {}
    target = str(jabatan or "").strip()
    raw_k = []
    if target and isinstance(khusus_map, dict):
        if target in khusus_map:
            raw_k = khusus_map.get(target) or []
        else:
            t_low = target.lower()
            for k, v in khusus_map.items():
                if str(k or "").strip().lower() == t_low:
                    raw_k = v or []
                    break
    khusus: list[str] = []
    seen_k: set[str] = set()
    for n in raw_k:
        s = str(n).strip()
        if not s:
            continue
        low = s.lower()
        if low in umum_low or low in seen_k:
            continue
        seen_k.add(low)
        khusus.append(s)
    return umum, khusus


def _penilaian_weights(st: Optional[dict]) -> tuple[float, float]:
    s = st or {}
    try:
        b_u = float(s["penilaian_bobot_umum"]) if s.get("penilaian_bobot_umum") is not None else 60.0
        b_k = float(s["penilaian_bobot_khusus"]) if s.get("penilaian_bobot_khusus") is not None else 40.0
    except (TypeError, ValueError):
        return 60.0, 40.0
    if b_u < 0 or b_k < 0 or abs((b_u + b_k) - 100.0) > 0.05:
        return 60.0, 40.0
    return round(b_u, 2), round(b_k, 2)


def _penilaian_tier_weights(st: Optional[dict]) -> tuple[float, float]:
    s = st or {}
    try:
        b_1 = float(s["penilaian_bobot_tier1"]) if s.get("penilaian_bobot_tier1") is not None else 70.0
        b_2 = float(s["penilaian_bobot_tier2"]) if s.get("penilaian_bobot_tier2") is not None else 30.0
    except (TypeError, ValueError):
        return 70.0, 30.0
    if b_1 < 0 or b_2 < 0 or abs((b_1 + b_2) - 100.0) > 0.05:
        return 70.0, 30.0
    return round(b_1, 2), round(b_2, 2)


@api_router.get("/penilaian-aspek")
async def get_aspek(user: UserOut = Depends(current_user)):
    s = await db.settings.find_one({"_id": "app"}) or {}
    b_u, b_k = _penilaian_weights(s)
    b_t1, b_t2 = _penilaian_tier_weights(s)
    return {
        "aspek_penilaian": s.get("aspek_penilaian") or DEFAULT_ASPEK,
        "aspek_khusus_jabatan": s.get("aspek_khusus_jabatan") or {},
        "bobot_umum": b_u,
        "bobot_khusus": b_k,
        "bobot_tier1": b_t1,
        "bobot_tier2": b_t2,
    }


@api_router.put("/penilaian-aspek")
async def put_aspek(body: dict, user: UserOut = Depends(require_superadmin)):
    raw_umum = body.get("aspek_umum") if body.get("aspek_umum") is not None else body.get("aspek")
    s_cur = await db.settings.find_one({"_id": "app"}) or {}
    raw_khusus = body.get("aspek_khusus_jabatan") if "aspek_khusus_jabatan" in body else (s_cur.get("aspek_khusus_jabatan") or {})
    umum, khusus = _normalize_aspek_map(raw_umum, raw_khusus)
    cur_u, cur_k = _penilaian_weights(s_cur)
    cur_t1, cur_t2 = _penilaian_tier_weights(s_cur)
    try:
        b_u = float(body["bobot_umum"]) if body.get("bobot_umum") is not None else cur_u
        b_k = float(body["bobot_khusus"]) if body.get("bobot_khusus") is not None else (round(100.0 - b_u, 2) if body.get("bobot_umum") is not None else cur_k)
        b_t1 = float(body["bobot_tier1"]) if body.get("bobot_tier1") is not None else cur_t1
        b_t2 = float(body["bobot_tier2"]) if body.get("bobot_tier2") is not None else (round(100.0 - b_t1, 2) if body.get("bobot_tier1") is not None else cur_t2)
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="Bobot aspek & penilai harus berupa angka")
    if b_u < 0 or b_k < 0 or abs((b_u + b_k) - 100.0) > 0.05:
        raise HTTPException(status_code=400, detail="Total bobot Aspek Umum + Aspek Khusus harus tepat 100%")
    if b_t1 < 0 or b_t2 < 0 or abs((b_t1 + b_t2) - 100.0) > 0.05:
        raise HTTPException(status_code=400, detail="Total bobot Penilai Tier 1 + Tier 2 harus tepat 100%")
    b_u, b_k = round(b_u, 2), round(b_k, 2)
    b_t1, b_t2 = round(b_t1, 2), round(b_t2, 2)
    await db.settings.update_one(
        {"_id": "app"},
        {"$set": {
            "aspek_penilaian": umum,
            "aspek_khusus_jabatan": khusus,
            "penilaian_bobot_umum": b_u,
            "penilaian_bobot_khusus": b_k,
            "penilaian_bobot_tier1": b_t1,
            "penilaian_bobot_tier2": b_t2,
        }},
        upsert=True,
    )
    return {
        "aspek_penilaian": umum,
        "aspek_khusus_jabatan": khusus,
        "bobot_umum": b_u,
        "bobot_khusus": b_k,
        "bobot_tier1": b_t1,
        "bobot_tier2": b_t2,
    }


def _normalize_hhmm_or_raise(val: str, label: str) -> str:
    clean = str(val or "").strip()
    if not clean:
        return ""
    parsed = _jam(clean)
    if not parsed:
        raise HTTPException(status_code=400, detail=f"Format {label} harus HH:MM (contoh: 07:30)")
    return parsed


DEFAULT_SABTU_RULE = {
    "enabled": True,
    "jam_masuk": "07:30",
    "libur_tanggal": [],
    "libur_pekan": [],
}


def _clean_date_list(raw_dates) -> list[str]:
    if not isinstance(raw_dates, list):
        return []
    out = set()
    for d in raw_dates:
        s = str(d or "").strip()[:10]
        if re.match(r"^\d{4}-\d{2}-\d{2}$", s):
            out.add(s)
    return sorted(out)


def _resolve_sabtu_rule(st: Optional[dict]) -> dict:
    raw = (st or {}).get("sabtu_rule")
    if not isinstance(raw, dict):
        return dict(DEFAULT_SABTU_RULE)
    enabled = bool(raw.get("enabled", True))
    jm = _jam(str(raw.get("jam_masuk") or "")) or "07:30"
    dates = _clean_date_list(raw.get("libur_tanggal"))
    if "libur_tanggal" in raw:
        weeks = sorted({int(w) for w in (raw.get("libur_pekan") or []) if str(w).isdigit() and 1 <= int(w) <= 5}) if isinstance(raw.get("libur_pekan"), list) else []
    else:
        raw_weeks = raw.get("libur_pekan")
        weeks = sorted({int(w) for w in raw_weeks if str(w).isdigit() and 1 <= int(w) <= 5}) if isinstance(raw_weeks, list) else []
    return {"enabled": enabled, "jam_masuk": jm, "libur_tanggal": dates, "libur_pekan": weeks}


def _apply_sabtu_override(tgl: str, base_batas: str, sabtu_rule: Optional[dict]) -> tuple[str, bool]:
    if not sabtu_rule or not sabtu_rule.get("enabled"):
        return base_batas, False
    try:
        dt = datetime.fromisoformat(str(tgl)[:10]).date()
    except Exception:
        return base_batas, False
    if dt.weekday() != 5:  # 5 = Saturday
        return base_batas, False
    pekan = ((dt.day - 1) // 7) + 1
    jm_sabtu = _jam(str(sabtu_rule.get("jam_masuk") or "")) or base_batas
    is_libur = (dt.isoformat() in (sabtu_rule.get("libur_tanggal") or [])) or (pekan in (sabtu_rule.get("libur_pekan") or []))
    return jm_sabtu, is_libur


@api_router.get("/presensi-aturan")
async def get_aturan_presensi(response: Response, user: UserOut = Depends(current_user)):
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    s = await db.settings.find_one({"_id": "app"}) or {}
    jm = s.get("jam_masuk_jabatan") or {}
    atr = s.get("aturan_presensi_jabatan") or {}
    merged = {}
    for k, v in atr.items():
        if isinstance(v, dict):
            key = str(k).strip()
            if key:
                merged[key] = {
                    fld: _jam(str(v.get(fld) or ""))
                    for fld in ("jam_masuk", "batas_cutoff", "jam_pulang")
                    if _jam(str(v.get(fld) or ""))
                }
    for k, v in jm.items():
        key = str(k).strip()
        val = _jam(str(v or ""))
        if key and val:
            merged.setdefault(key, {})
            if not merged[key].get("jam_masuk"):
                merged[key]["jam_masuk"] = val
    return {
        "jam_masuk_jabatan": jm,
        "aturan_presensi_jabatan": merged,
        "sabtu_rule": _resolve_sabtu_rule(s),
    }


@api_router.put("/presensi-jam-masuk")
async def put_jam_masuk(body: dict, user: UserOut = Depends(require_approver)):
    out = {}
    for jab, raw in (body.get("jam_masuk_jabatan") or {}).items():
        v = _normalize_hhmm_or_raise(raw, "jam")
        if v:
            out[str(jab).strip()] = v
    await db.settings.update_one({"_id": "app"}, {"$set": {"jam_masuk_jabatan": out}}, upsert=True)
    return {"jam_masuk_jabatan": out}


@api_router.put("/presensi-aturan")
async def put_aturan_presensi(body: dict, user: UserOut = Depends(require_approver)):
    jm_out = {}
    aturan_out = {}
    for jab, raw in (body.get("jam_masuk_jabatan") or {}).items():
        v = _normalize_hhmm_or_raise(raw, "jam masuk")
        if v:
            jm_out[str(jab).strip()] = v
    for jab, cfg in (body.get("aturan_presensi_jabatan") or {}).items():
        if not isinstance(cfg, dict):
            continue
        k = str(jab).strip()
        if not k:
            continue
        cleaned = {}
        for fld in ("jam_masuk", "batas_cutoff", "jam_pulang"):
            val = _normalize_hhmm_or_raise(cfg.get(fld) or "", fld)
            if val:
                cleaned[fld] = val
        if cleaned:
            aturan_out[k] = cleaned
            if cleaned.get("jam_masuk") and k != "__default__":
                jm_out[k] = cleaned["jam_masuk"]
    set_fields: dict = {"jam_masuk_jabatan": jm_out, "aturan_presensi_jabatan": aturan_out}
    if isinstance(body.get("sabtu_rule"), dict):
        sr = body["sabtu_rule"]
        jm_sab = _normalize_hhmm_or_raise(sr.get("jam_masuk") or "07:30", "jam masuk Sabtu") or "07:30"
        dates = _clean_date_list(sr.get("libur_tanggal"))
        raw_w = sr.get("libur_pekan")
        weeks = sorted({int(w) for w in raw_w if str(w).isdigit() and 1 <= int(w) <= 5}) if isinstance(raw_w, list) else []
        set_fields["sabtu_rule"] = {
            "enabled": bool(sr.get("enabled", True)),
            "jam_masuk": jm_sab,
            "libur_tanggal": dates,
            "libur_pekan": weeks,
        }
    await db.settings.update_one(
        {"_id": "app"},
        {"$set": set_fields},
        upsert=True,
    )
    saved = await db.settings.find_one({"_id": "app"}, {"_id": 0, "jam_masuk_jabatan": 1, "aturan_presensi_jabatan": 1, "sabtu_rule": 1}) or {}
    eff_sabtu = _resolve_sabtu_rule(saved)
    # Re-evaluate existing non-shift Saturday attendance records immediately
    emps_all = await db.employees.find({}, {"_id": 0, "id": 1, "jabatan": 1}).to_list(5000)
    jab_by_id = {e["id"]: e.get("jabatan") or "" for e in emps_all}
    aturan_res = await _aturan_fn("07:30")
    async for pr in db.presensi.find({"shift": {"$in": [None, ""]}}, {"_id": 0, "id": 1, "pegawai_id": 1, "tanggal": 1, "jam_masuk": 1}):
        tgl_s = pr.get("tanggal") or ""
        try:
            if datetime.fromisoformat(tgl_s[:10]).date().weekday() != 5:
                continue
        except Exception:
            continue
        base_b = aturan_res(jab_by_id.get(pr.get("pegawai_id")))["jam_masuk"]
        b_eff, is_lib = _apply_sabtu_override(tgl_s, base_b, eff_sabtu)
        jm_val = pr.get("jam_masuk") or ""
        late_val = False if is_lib else (bool(jm_val) and bool(b_eff) and jm_val > b_eff)
        await db.presensi.update_one(
            {"id": pr["id"]},
            {"$set": {"batas_masuk": b_eff, "terlambat": late_val, "sabtu_libur": is_lib}},
        )
    return {
        "jam_masuk_jabatan": saved.get("jam_masuk_jabatan") or jm_out,
        "aturan_presensi_jabatan": saved.get("aturan_presensi_jabatan") or aturan_out,
        "sabtu_rule": eff_sabtu,
    }


@api_router.put("/settings")
async def put_settings(body: dict, user: UserOut = Depends(require_superadmin)):
    allowed = [
        "institution_name", "institution_subtitle", "login_headline", "login_description",
        "logo_path", "brand_color",
        "login_bg_path", "custom_employee_fields", "qris_path",
        "google_client_id", "require_email_verification",
        "smtp_host", "smtp_port", "smtp_user", "smtp_from_email", "smtp_use_tls",
        "payroll_cutoff_start_day", "payroll_cutoff_end_day", "payroll_cutoff_mode",
        "google_calendars", "cuti_tahunan_policy", "jabatan_cuti_tahunan", "cuti_tahunan_policy_configured",
    ]
    update = {k: body[k] for k in allowed if k in body}
    if "login_headline" in update:
        update["login_headline"] = str(update["login_headline"] or "").strip() or DEFAULT_LOGIN_HEADLINE
    if "login_description" in update:
        update["login_description"] = str(update["login_description"] or "").strip() or DEFAULT_LOGIN_DESCRIPTION
    if "google_calendar_api_key" in body and body["google_calendar_api_key"] not in (None, "********"):
        update["google_calendar_api_key"] = str(body["google_calendar_api_key"]).strip()
    if "smtp_pass" in body and body["smtp_pass"] not in (None, "********"):
        host_hint = str(body.get("smtp_host") or SMTP_HOST or "")
        update["smtp_pass"] = _clean_smtp_pass(host_hint, str(body["smtp_pass"]))
    if "smtp_port" in update:
        try:
            update["smtp_port"] = int(update["smtp_port"] or 587)
        except Exception:
            update["smtp_port"] = 587
    for day_key in ("payroll_cutoff_start_day", "payroll_cutoff_end_day"):
        if day_key in update:
            try:
                update[day_key] = max(1, min(31, int(update[day_key])))
            except Exception:
                raise HTTPException(status_code=400, detail="Tanggal batas periode gaji harus 1–31")
    if "google_client_id" in update:
        update["google_client_id"] = str(update["google_client_id"] or "").strip()
    if "smtp_host" in update:
        update["smtp_host"] = str(update["smtp_host"] or "").strip()
    if "smtp_user" in update:
        update["smtp_user"] = str(update["smtp_user"] or "").strip()
    if "smtp_from_email" in update:
        update["smtp_from_email"] = str(update["smtp_from_email"] or "").strip()
    if update:
        await db.settings.update_one({"_id": "app"}, {"$set": update}, upsert=True)
    return await get_settings(user)


def _format_smtp_error(ex: Exception, host: str, port: int) -> str:
    if isinstance(ex, smtplib.SMTPAuthenticationError):
        raw_err = ex.smtp_error.decode("utf-8", errors="ignore") if isinstance(ex.smtp_error, bytes) else str(ex.smtp_error)
        return (
            f"Autentikasi SMTP ditolak ({ex.smtp_code}: {raw_err.strip()}). "
            f"Pastikan SMTP Username adalah alamat email penuh, Verifikasi 2 Langkah Google aktif, "
            f"dan SMTP Password menggunakan 16 karakter Google App Password (bukan password akun biasa)."
        )
    if isinstance(ex, ssl.SSLError):
        return f"Kesalahan SSL/TLS ke {host}:{port} ({ex}). Untuk Port 587 centang STARTTLS; untuk Port 465 matikan STARTTLS."
    if isinstance(ex, (TimeoutError, OSError)):
        return (
            f"Koneksi ke {host}:{port} gagal/timeout ({type(ex).__name__}: {ex}). "
            f"Cek firewall VPS (sebagian VPS memblokir port 587/465 keluar) atau coba ganti antara port 465 (SSL) dan 587 (STARTTLS)."
        )
    return f"Gagal mengirim via SMTP ({host}:{port}): {type(ex).__name__}: {ex}"


@api_router.post("/settings/test-email")
async def test_email_settings(body: dict, user: UserOut = Depends(require_superadmin)):
    to = (body.get("to") or user.email or "").strip()
    if not to or "@" not in to:
        return {"ok": False, "detail": "Alamat email tujuan tidak valid"}
    cfg = await _get_email_cfg()
    if not _cfg_has_email(cfg):
        return {"ok": False, "detail": "Konfigurasi email (SMTP Host, Username, Password / EMERGENT_EMAIL_KEY) belum lengkap"}
    subj = "Uji Coba Email Notifikasi HRMS"
    html = "<div style='font-family:sans-serif'><h3>Konfigurasi Email Berhasil</h3><p>Email ini dikirim dari pengaturan SMTP HRMS Anda.</p></div>"
    txt = "Konfigurasi email notifikasi HRMS berhasil."
    if cfg.get("smtp_host") and cfg.get("smtp_user") and cfg.get("smtp_pass"):
        try:
            res = await asyncio.to_thread(_send_smtp_sync, cfg, to, subj, html, txt)
            return {"ok": True, "to": to, "transport": res}
        except Exception as ex:
            logger.error(f"Test SMTP failed ({cfg.get('smtp_host')}:{cfg.get('smtp_port')}): {ex}")
            return {"ok": False, "detail": _format_smtp_error(ex, cfg["smtp_host"], int(cfg.get("smtp_port") or 587))}
    res = await send_email(to=to, subject=subj, html=html, text=txt)
    if res is None:
        return {"ok": False, "detail": "Pengiriman email melalui EMERGENT_EMAIL_KEY gagal."}
    return {"ok": True, "to": to, "transport": res}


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
    raw_cat = str(body.get("category") or "UNIT").upper().strip()
    category = raw_cat if raw_cat in ("UNIT", "BIDANG", "SATGAS") else "UNIT"
    raw_code = (body.get("code") or "").strip().upper().replace(" ", "_")
    doc = {
        "id": str(uuid.uuid4()),
        "nama": nama,
        "code": raw_code or nama.upper().replace(" ", "_"),
        "category": category,
        "keterangan": body.get("keterangan", ""),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.units.insert_one(doc)
    doc.pop("_id", None)
    trigger_dms_webhook("unit.created", build_dms_unit_payload(doc))
    return doc


@api_router.put("/master/units/{unit_id}")
async def update_unit(unit_id: str, body: dict, user: UserOut = Depends(require_superadmin)):
    existing = await db.units.find_one({"id": unit_id}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Unit tidak ditemukan")
    nama = (body.get("nama") if "nama" in body else existing.get("nama") or "").strip()
    if not nama:
        raise HTTPException(status_code=400, detail="Nama unit wajib diisi")
    if nama != existing.get("nama") and await db.units.find_one({"nama": nama, "id": {"$ne": unit_id}}):
        raise HTTPException(status_code=400, detail="Nama unit sudah digunakan")
    raw_cat = str(body.get("category") if "category" in body else existing.get("category") or "UNIT").upper().strip()
    category = raw_cat if raw_cat in ("UNIT", "BIDANG", "SATGAS") else "UNIT"
    raw_code = (body.get("code") if "code" in body else existing.get("code") or "").strip().upper().replace(" ", "_")
    updates = {
        "nama": nama,
        "code": raw_code or nama.upper().replace(" ", "_"),
        "category": category,
        "keterangan": body.get("keterangan", existing.get("keterangan", "")),
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.units.update_one({"id": unit_id}, {"$set": updates})
    old_nama = existing.get("nama")
    if old_nama and nama != old_nama:
        await db.employees.update_many({"unit": old_nama}, {"$set": {"unit": nama}})
    updated_doc = {**existing, **updates}
    trigger_dms_webhook("unit.updated", build_dms_unit_payload(updated_doc))
    return updated_doc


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
async def export_csv(
    user: UserOut = Depends(current_user),
    status_aktif: Optional[str] = Query(None),
    unit: Optional[str] = Query(None),
    status_kepegawaian: Optional[str] = Query(None),
    jabatan: Optional[str] = Query(None),
    q_text: Optional[str] = Query(None, alias="q"),
):
    await _check_emp_view_access(user, "")
    effective_unit = (user.unit or "__none__") if user.employee_scope == "unit" else unit
    q = _build_employee_filter_query(status_aktif, effective_unit, status_kepegawaian, jabatan, q_text)
    docs = await db.employees.find(q, {"_id": 0}).sort("nama", 1).to_list(5000)
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["NIP", "Nama", "Gender", "Tempat Lahir", "Tanggal Lahir", "Agama",
                     "Alamat", "No HP", "Email", "Status Pernikahan", "Jabatan", "Unit",
                     "Status Kepegawaian", "Tanggal Awal Masuk Kerja", "Tanggal Pengangkatan PTY"])
    for d in docs:
        writer.writerow([d.get("nip"), d.get("nama"), d.get("gender"), d.get("tempat_lahir"),
                          d.get("tanggal_lahir"), d.get("agama"), d.get("alamat"),
                          d.get("no_hp"), d.get("email"), d.get("status_pernikahan"),
                          d.get("jabatan"), d.get("unit"), d.get("status_kepegawaian"),
                          d.get("tanggal_masuk"), d.get("tanggal_pengangkatan_pty")])
    out.seek(0)
    return StreamingResponse(iter([out.getvalue()]), media_type="text/csv",
                              headers={"Content-Disposition": "attachment; filename=pegawai.csv"})


@api_router.get("/employees/export/xlsx")
async def export_xlsx(
    user: UserOut = Depends(current_user),
    status_aktif: Optional[str] = Query(None),
    unit: Optional[str] = Query(None),
    status_kepegawaian: Optional[str] = Query(None),
    jabatan: Optional[str] = Query(None),
    q_text: Optional[str] = Query(None, alias="q"),
):
    from openpyxl import Workbook
    await _check_emp_view_access(user, "")
    effective_unit = (user.unit or "__none__") if user.employee_scope == "unit" else unit
    q = _build_employee_filter_query(status_aktif, effective_unit, status_kepegawaian, jabatan, q_text)
    docs = await db.employees.find(q, {"_id": 0}).sort("nama", 1).to_list(5000)
    wb = Workbook()
    ws = wb.active
    ws.title = "Pegawai"
    headers = ["NIP", "Nama", "Gender", "Tempat Lahir", "Tanggal Lahir", "Agama", "Alamat",
               "No HP", "Email", "Status Pernikahan", "Jabatan", "Unit", "Status Kepegawaian",
               "Tanggal Awal Masuk Kerja", "Tanggal Pengangkatan PTY"]
    ws.append(headers)
    for d in docs:
        ws.append([d.get("nip"), d.get("nama"), d.get("gender"), d.get("tempat_lahir"),
                    d.get("tanggal_lahir"), d.get("agama"), d.get("alamat"), d.get("no_hp"),
                    d.get("email"), d.get("status_pernikahan"), d.get("jabatan"), d.get("unit"),
                    d.get("status_kepegawaian"), d.get("tanggal_masuk"), d.get("tanggal_pengangkatan_pty")])
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                              headers={"Content-Disposition": "attachment; filename=pegawai.xlsx"})


TETAP_BREAKDOWN_FIELDS = (
    ("tunjangan_jabatan", "Tunjangan Jabatan"),
    ("tunjangan_kesehatan", "Tunjangan Kesehatan"),
    ("tunjangan_keluarga", "Tunjangan Keluarga"),
    ("tkj", "TKJ (Tunjangan Kelebihan Jam)"),
    ("tky", "TKY (Tunjangan Kebijakan Yayasan)"),
)


def _sync_tunjangan_tetap(obj: dict) -> dict:
    for k, _ in TETAP_BREAKDOWN_FIELDS:
        obj[k] = float(obj.get(k, 0) or 0)
    breakdown_sum = sum(obj[k] for k, _ in TETAP_BREAKDOWN_FIELDS)
    if breakdown_sum > 0:
        obj["tunjangan_tetap"] = round(breakdown_sum, 2)
    else:
        obj["tunjangan_tetap"] = float(obj.get("tunjangan_tetap", 0) or 0)
    return obj


def _tetap_breakdown_rows(g: dict) -> list[tuple[str, float]]:
    rows = [(label, float(g.get(k, 0) or 0)) for k, label in TETAP_BREAKDOWN_FIELDS if float(g.get(k, 0) or 0) > 0]
    if not rows and float(g.get("tunjangan_tetap", 0) or 0) > 0:
        rows = [("Tunjangan Tetap", float(g.get("tunjangan_tetap", 0) or 0))]
    return rows


# ---------- Gaji (Salary) ----------
def _normalize_gaji(g: dict) -> dict:
    """Migrate legacy flat fields → dynamic arrays. Idempotent."""
    if not g.get("jenis"):
        g["jenis"] = "bulanan"
    if "judul_khusus" not in g:
        g["judul_khusus"] = ""
    _sync_tunjangan_tetap(g)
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


def _gaji_jenis_label(g: dict) -> str:
    j = (g.get("jenis") or "bulanan").lower()
    judul = (g.get("judul_khusus") or "").strip()
    if j == "thr":
        return f"Slip THR{f' — {judul}' if judul else ''}"
    if j == "bonus":
        return f"Slip Bonus{f' — {judul}' if judul else ''}"
    return "Slip Gaji"


def _compute_default_payroll_period(bulan: int, tahun: int, s: dict) -> tuple[str, str, str, int, int]:
    from datetime import date as _date
    start_day = max(1, min(31, int(s.get("payroll_cutoff_start_day") or 21)))
    end_day = max(1, min(31, int(s.get("payroll_cutoff_end_day") or 20)))
    mode = s.get("payroll_cutoff_mode") or "prev_to_curr"
    if mode == "calendar_month":
        last_d = calendar.monthrange(tahun, bulan)[1]
        d1 = _date(tahun, bulan, 1)
        d2 = _date(tahun, bulan, last_d)
    elif mode == "curr_to_next":
        nm, ny = (bulan + 1, tahun) if bulan < 12 else (1, tahun + 1)
        d1 = _date(tahun, bulan, min(start_day, calendar.monthrange(tahun, bulan)[1]))
        d2 = _date(ny, nm, min(end_day, calendar.monthrange(ny, nm)[1]))
    else:  # prev_to_curr (default): tanggal 21 bulan lalu s/d tanggal 20 bulan ini (mis. Nov = 21 Okt - 20 Nov)
        pm, py = (bulan - 1, tahun) if bulan > 1 else (12, tahun - 1)
        d1 = _date(py, pm, min(start_day, calendar.monthrange(py, pm)[1]))
        d2 = _date(tahun, bulan, min(end_day, calendar.monthrange(tahun, bulan)[1]))
    return d1.isoformat(), d2.isoformat(), mode, start_day, end_day


async def _get_payroll_period(bulan: int, tahun: int) -> dict:
    s = await db.settings.find_one({"_id": "app"}) or {}
    d1, d2, mode, s_day, e_day = _compute_default_payroll_period(bulan, tahun, s)
    custom = await db.payroll_periods.find_one({"bulan": int(bulan), "tahun": int(tahun)}, {"_id": 0})
    if custom and custom.get("tanggal_mulai") and custom.get("tanggal_selesai"):
        return {
            "bulan": int(bulan),
            "tahun": int(tahun),
            "tanggal_mulai": custom["tanggal_mulai"],
            "tanggal_selesai": custom["tanggal_selesai"],
            "is_custom": True,
            "catatan": custom.get("catatan", ""),
            "mode": mode,
            "start_day": s_day,
            "end_day": e_day,
        }
    return {
        "bulan": int(bulan),
        "tahun": int(tahun),
        "tanggal_mulai": d1,
        "tanggal_selesai": d2,
        "is_custom": False,
        "catatan": "",
        "mode": mode,
        "start_day": s_day,
        "end_day": e_day,
    }


@api_router.get("/gaji/periode")
async def get_payroll_periode(bulan: int, tahun: int, user: UserOut = Depends(current_user)):
    if not (1 <= bulan <= 12) or tahun < 2000:
        raise HTTPException(status_code=400, detail="Bulan/Tahun tidak valid")
    return await _get_payroll_period(bulan, tahun)


@api_router.put("/gaji/periode")
async def put_payroll_periode(body: dict, user: UserOut = Depends(require_approver)):
    bulan = int(body.get("bulan", 0) or 0)
    tahun = int(body.get("tahun", 0) or 0)
    t1 = str(body.get("tanggal_mulai") or "").strip()
    t2 = str(body.get("tanggal_selesai") or "").strip()
    catatan = str(body.get("catatan") or "").strip()
    if not (1 <= bulan <= 12) or tahun < 2000:
        raise HTTPException(status_code=400, detail="Bulan/Tahun tidak valid")
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", t1) or not re.match(r"^\d{4}-\d{2}-\d{2}$", t2):
        raise HTTPException(status_code=400, detail="Format tanggal periode harus YYYY-MM-DD")
    if t1 > t2:
        raise HTTPException(status_code=400, detail="Tanggal mulai tidak boleh melebihi tanggal selesai")
    await db.payroll_periods.update_one(
        {"bulan": bulan, "tahun": tahun},
        {"$set": {
            "bulan": bulan, "tahun": tahun,
            "tanggal_mulai": t1, "tanggal_selesai": t2,
            "catatan": catatan, "updated_by": user.user_id,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }},
        upsert=True,
    )
    return await _get_payroll_period(bulan, tahun)


@api_router.delete("/gaji/periode")
async def reset_payroll_periode(bulan: int, tahun: int, user: UserOut = Depends(require_approver)):
    await db.payroll_periods.delete_one({"bulan": int(bulan), "tahun": int(tahun)})
    return await _get_payroll_period(int(bulan), int(tahun))


TRANSPORT_PREFIX = "Tunjangan Transport ("


async def _kehadiran(emp_id: str, bulan: int, tahun: int,
                     periode_awal: Optional[str] = None, periode_akhir: Optional[str] = None) -> dict:
    inp = await db.gaji_input.find_one({"pegawai_id": emp_id, "bulan": bulan, "tahun": tahun}, {"_id": 0}) or {}
    if not periode_awal or not periode_akhir:
        per = await _get_payroll_period(bulan, tahun)
        periode_awal, periode_akhir = per["tanggal_mulai"], per["tanggal_selesai"]
    auto = await db.presensi.count_documents({
        "pegawai_id": emp_id,
        "tanggal": {"$gte": periode_awal, "$lte": periode_akhir},
    })
    hari = inp.get("hari_hadir")
    return {
        "hari_presensi": auto,
        "hari_hadir": auto if hari is None else hari,
        "jam_mengajar": inp.get("jam_mengajar") or 0,
        "manual": hari is not None,
        "periode_awal": periode_awal,
        "periode_akhir": periode_akhir,
    }


def _normalize_rincian_mengajar(raw_list, fallback_th: float = 0.0) -> list[dict]:
    out = []
    for it in (raw_list or []):
        if isinstance(it, BaseModel):
            it = it.model_dump()
        if not isinstance(it, dict):
            continue
        unit = str(it.get("unit") or "").strip()
        try:
            jam = max(0.0, float(it.get("jam_mengajar") or 0))
            tarif = max(0.0, float(it.get("tarif_jam") or 0))
            hari = max(0.0, float(it.get("hari_hadir") or 0))
            tr = max(0.0, float(it.get("transport_harian") or 0))
        except (TypeError, ValueError):
            continue
        if not unit and jam == 0 and tarif == 0 and hari == 0 and tr == 0:
            continue
        eff_tr = tr if tr > 0 else float(fallback_th or 0)
        out.append({
            "unit": unit or "-",
            "jam_mengajar": round(jam, 2),
            "tarif_jam": round(tarif, 2),
            "jumlah": round(jam * tarif, 2),
            "hari_hadir": round(hari, 2),
            "transport_harian": round(tr, 2),
            "jumlah_transport": round(hari * eff_tr, 2),
        })
    return out


async def _apply_struktur(g: dict, emp: dict) -> dict:
    jenis = (g.get("jenis") or "bulanan").lower()
    g["jenis"] = jenis
    th_base = float(g.get("transport_harian", 0) or 0)
    rincian = _normalize_rincian_mengajar(g.get("rincian_mengajar"), fallback_th=th_base)
    g["rincian_mengajar"] = rincian
    if jenis != "bulanan":
        default_lbl = "THR" if jenis == "thr" else "Bonus / Insentif"
        g["label_pokok"] = g.get("label_pokok") or (g.get("judul_khusus") or default_lbl)
        g["hari_hadir"] = int(g.get("hari_hadir") or 0)
        g["jam_mengajar"] = float(g.get("jam_mengajar") or 0)
        return g
    if not g.get("periode_awal") or not g.get("periode_akhir"):
        per = await _get_payroll_period(g["bulan"], g["tahun"])
        g["periode_awal"] = per["tanggal_mulai"]
        g["periode_akhir"] = per["tanggal_selesai"]
    k = await _kehadiran(g["pegawai_id"], g["bulan"], g["tahun"], g.get("periode_awal"), g.get("periode_akhir"))
    is_fl = _is_freelance(emp.get("status_kepegawaian"))
    g["label_pokok"] = _label_pokok(emp.get("status_kepegawaian"))
    if is_fl:
        g["gaji_pokok"] = 0.0
        g["transport_harian"] = 0.0
        g["tarif_jam"] = 0.0
        g["jam_mengajar"] = 0.0
        g["hari_hadir"] = 0.0
        g["rincian_mengajar"] = []
        clean_lain = []
        for x in (g.get("pendapatan_lain") or []):
            nm = str(x.get("nama") or "").strip()
            if not nm or nm.startswith(TRANSPORT_PREFIX):
                continue
            item = dict(x)
            if item.get("qty") is not None and item.get("tarif") is not None:
                item["jumlah"] = round(float(item.get("qty") or 0) * float(item.get("tarif") or 0), 2)
            clean_lain.append(item)
        g["pendapatan_lain"] = clean_lain
        return g
    eff_hari = max(0.0, min(31.0, float(g["hari_hadir"]))) if g.get("hari_hadir") is not None else float(k["hari_hadir"] or 0)
    eff_jam = max(0.0, float(g["jam_mengajar"])) if g.get("jam_mengajar") is not None else float(k["jam_mengajar"] or 0)
    th, tj = th_base, float(g.get("tarif_jam", 0) or 0)
    if g["label_pokok"] == TATAP_MUKA:
        if rincian:
            eff_jam = round(sum(r["jam_mengajar"] for r in rincian), 2)
            g["gaji_pokok"] = round(sum(r["jumlah"] for r in rincian), 2)
            g["tarif_jam"] = round(g["gaji_pokok"] / eff_jam, 2) if eff_jam > 0 else tj
        else:
            g["gaji_pokok"] = round(eff_jam * tj, 2)
    lain = [x for x in (g.get("pendapatan_lain") or []) if not (x.get("nama") or "").startswith(TRANSPORT_PREFIX)]
    has_rincian_hari = bool(rincian and any(r["hari_hadir"] > 0 for r in rincian))
    if has_rincian_hari:
        eff_hari = round(sum(r["hari_hadir"] for r in rincian), 2)
        trans_total = round(sum(r["jumlah_transport"] for r in rincian), 2)
        active_u = sum(1 for r in rincian if r["hari_hadir"] > 0)
        if trans_total > 0:
            lain.insert(0, {"nama": f"{TRANSPORT_PREFIX}{eff_hari:g} hari · {active_u} unit)", "jumlah": trans_total})
    elif th and eff_hari:
        lain.insert(0, {"nama": f"{TRANSPORT_PREFIX}{eff_hari:g} hari x {_rupiah(th)})", "jumlah": round(eff_hari * th, 2)})
    g["hari_hadir"], g["jam_mengajar"] = eff_hari, eff_jam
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
    can_email = await _email_configured()
    for gid in ids:
        g = await db.gaji.find_one({"id": gid, "status": "draft"}, {"_id": 0})
        if not g:
            continue
        await db.gaji.update_one({"id": gid},
            {"$set": {"status": "approved", "approved_by": user.user_id, "approved_at": now}})
        await _log_audit(gid, "approved", user, {"bulk": True})
        emp = await db.employees.find_one({"id": g["pegawai_id"]}, {"_id": 0})
        to_email = await _resolve_emp_email(emp) if emp else ""
        if emp and to_email and can_email:
            _normalize_gaji(g)
            g["status"] = "approved"
            background.add_task(_send_slip_email, emp, g, to_email)
        approved += 1
    return {"approved": approved, "total_selected": len(ids)}


@api_router.get("/gaji/{gaji_id}/audit")
async def get_audit(gaji_id: str, user: UserOut = Depends(current_user)):
    if user.role not in GAJI_VIEW_ROLES:
        raise HTTPException(status_code=403, detail="Tidak berhak")
    logs = await db.gaji_audit.find({"gaji_id": gaji_id}, {"_id": 0}).sort("timestamp", -1).to_list(200)
    return logs


@api_router.get("/reports/monthly-summary")
async def monthly_summary(
    tahun: Optional[int] = None,
    bulan: Optional[int] = None,
    unit: Optional[str] = None,
    jabatan: Optional[str] = None,
    status_slip: Optional[str] = Query(None, alias="status"),
    jenis: Optional[str] = None,
    user: UserOut = Depends(current_user),
):
    if user.role not in GAJI_VIEW_ROLES:
        raise HTTPException(status_code=403, detail="Tidak berhak")
    tahun = tahun or datetime.now(timezone.utc).year
    emp_q = {}
    if unit and unit != "all":
        emp_q["unit"] = unit
    if jabatan and jabatan != "all":
        emp_q["jabatan"] = jabatan
    emp_ids_filter = None
    if emp_q:
        emp_ids_filter = [e["id"] for e in await db.employees.find(emp_q, {"_id": 0, "id": 1}).to_list(5000)]
    gaji_q: dict = {"tahun": tahun}
    if bulan and 1 <= int(bulan) <= 12:
        gaji_q["bulan"] = int(bulan)
    if status_slip in ("draft", "approved"):
        gaji_q["status"] = status_slip
    if jenis == "bulanan":
        gaji_q["$or"] = [{"jenis": "bulanan"}, {"jenis": {"$exists": False}}]
    elif jenis in ("thr", "bonus"):
        gaji_q["jenis"] = jenis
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
    detail_pegawai = []
    for d in docs:
        _normalize_gaji(d)
        b = d.get("bulan", 0)
        pend = float(d.get("total_pendapatan", 0) or 0)
        pot = float(d.get("total_potongan", 0) or 0)
        bersih = float(d.get("gaji_bersih", 0) or 0)
        pokok = float(d.get("gaji_pokok", 0) or 0)
        tetap = float(d.get("tunjangan_tetap", 0) or 0)
        is_app = d.get("status") == "approved"
        if b in by_bulan:
            by_bulan[b]["total_pendapatan"] += pend
            by_bulan[b]["total_potongan"] += pot
            by_bulan[b]["total_bersih"] += bersih
            by_bulan[b]["count"] += 1
            if is_app:
                by_bulan[b]["approved"] += 1
        total_all["pendapatan"] += pend
        total_all["potongan"] += pot
        total_all["bersih"] += bersih
        total_all["count"] += 1
        if is_app:
            total_all["approved"] += 1
        emp = emps.get(d["pegawai_id"], {})
        u = emp.get("unit") or "-"
        j = emp.get("jabatan") or "-"
        u_rec = by_unit.setdefault(u, {
            "unit": u, "total_pokok": 0, "total_tetap": 0,
            "total_pendapatan": 0, "total_potongan": 0, "total_bersih": 0, "count": 0, "approved": 0,
        })
        u_rec["total_pokok"] += pokok
        u_rec["total_tetap"] += tetap
        u_rec["total_pendapatan"] += pend
        u_rec["total_potongan"] += pot
        u_rec["total_bersih"] += bersih
        u_rec["count"] += 1
        if is_app:
            u_rec["approved"] += 1
        by_jabatan.setdefault(j, {"jabatan": j, "total_bersih": 0, "count": 0})
        by_jabatan[j]["total_bersih"] += bersih
        by_jabatan[j]["count"] += 1
        pend_lain_total = sum(float(k.get("jumlah", 0) or 0) for k in (d.get("pendapatan_lain") or []))
        detail_pegawai.append({
            "id": d.get("id"),
            "pegawai_id": d.get("pegawai_id"),
            "nip": emp.get("nip") or "-",
            "nama": emp.get("nama") or "-",
            "unit": u,
            "jabatan": j,
            "status_kepegawaian": emp.get("status_kepegawaian") or "-",
            "bulan": b,
            "nama_bulan": BULAN_ID[b - 1] if 1 <= b <= 12 else "-",
            "tahun": d.get("tahun"),
            "jenis": d.get("jenis") or "bulanan",
            "status": d.get("status") or "draft",
            "gaji_pokok": pokok,
            "tunjangan_jabatan": float(d.get("tunjangan_jabatan", 0) or 0),
            "tunjangan_kesehatan": float(d.get("tunjangan_kesehatan", 0) or 0),
            "tunjangan_keluarga": float(d.get("tunjangan_keluarga", 0) or 0),
            "tkj": float(d.get("tkj", 0) or 0),
            "tky": float(d.get("tky", 0) or 0),
            "tunjangan_tetap": tetap,
            "pendapatan_lain_total": round(pend_lain_total, 2),
            "total_pendapatan": pend,
            "total_potongan": pot,
            "gaji_bersih": bersih,
        })
    detail_pegawai.sort(key=lambda r: (r["unit"], r["nama"], r["bulan"] or 0))
    return {
        "tahun": tahun,
        "filter": {"unit": unit or "", "jabatan": jabatan or "", "bulan": bulan or "", "status": status_slip or "", "jenis": jenis or ""},
        "total": total_all,
        "per_bulan": list(by_bulan.values()),
        "per_unit": sorted(by_unit.values(), key=lambda x: -x["total_bersih"]),
        "per_jabatan": sorted(by_jabatan.values(), key=lambda x: -x["total_bersih"]),
        "detail_pegawai": detail_pegawai,
    }


@api_router.get("/reports/monthly-summary/export")
async def export_rekap(
    tahun: Optional[int] = None,
    bulan: Optional[int] = None,
    unit: Optional[str] = None,
    jabatan: Optional[str] = None,
    status_slip: Optional[str] = Query(None, alias="status"),
    jenis: Optional[str] = None,
    user: UserOut = Depends(current_user),
):
    if user.role not in GAJI_VIEW_ROLES:
        raise HTTPException(status_code=403, detail="Tidak berhak")
    summary = await monthly_summary(tahun, bulan, unit, jabatan, status_slip, jenis, user)
    from openpyxl import Workbook
    from openpyxl.styles import Font
    wb = Workbook()
    ws = wb.active
    ws.title = f"Ringkasan {summary['tahun']}"
    bulan_lbl = BULAN_ID[int(bulan) - 1] if bulan and 1 <= int(bulan) <= 12 else "Semua Bulan"
    ws.append([f"REKAP GAJI TAHUN {summary['tahun']} ({bulan_lbl})"])
    ws.append([f"Filter: Unit={unit or 'Semua'} | Jabatan={jabatan or 'Semua'} | Jenis={jenis or 'Semua'} | Status={status_slip or 'Semua'}"])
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
    ws.append(["Unit", "Jumlah Slip", "Disetujui", "Total Gaji Pokok", "Total Tunj. Tetap", "Total Pendapatan", "Total Potongan", "Total Gaji Bersih"])
    for u in summary["per_unit"]:
        ws.append([u["unit"], u["count"], u["approved"], u["total_pokok"], u["total_tetap"],
                   u["total_pendapatan"], u["total_potongan"], u["total_bersih"]])
    ws.append([])
    ws.append(["Ringkasan per Jabatan"])
    ws.append(["Jabatan", "Jumlah Slip", "Total Gaji Bersih"])
    for j in summary["per_jabatan"]:
        ws.append([j["jabatan"], j["count"], j["total_bersih"]])

    # Sheet 2: Rincian per Unit (with unit grouping & subtotals)
    ws_det = wb.create_sheet(title="Rincian per Unit")
    det_headers = [
        "Unit", "NIP", "Nama Pegawai", "Jabatan", "Status Kepegawaian",
        "Bulan", "Tahun", "Jenis", "Status Slip",
        "Gaji Pokok", "Tunj. Jabatan", "Tunj. Kesehatan", "Tunj. Keluarga", "TKJ", "TKY",
        "Total Tunj. Tetap", "Pendapatan Lain", "Total Pendapatan", "Total Potongan", "Gaji Bersih",
    ]
    ws_det.append(det_headers)
    for cell in ws_det[1]:
        cell.font = Font(bold=True)
    grouped: dict = {}
    for r in summary["detail_pegawai"]:
        grouped.setdefault(r["unit"], []).append(r)
    for unit_name in sorted(grouped.keys()):
        rows_u = grouped[unit_name]
        u_pokok = u_jab = u_kes = u_kel = u_tkj = u_tky = u_tetap = u_lain = u_pend = u_pot = u_bersih = 0.0
        for r in rows_u:
            ws_det.append([
                r["unit"], r["nip"], r["nama"], r["jabatan"], r["status_kepegawaian"],
                r["nama_bulan"], r["tahun"], r["jenis"].upper(),
                "Disetujui" if r["status"] == "approved" else "Draft",
                r["gaji_pokok"], r["tunjangan_jabatan"], r["tunjangan_kesehatan"], r["tunjangan_keluarga"], r["tkj"], r["tky"],
                r["tunjangan_tetap"], r["pendapatan_lain_total"], r["total_pendapatan"], r["total_potongan"], r["gaji_bersih"],
            ])
            u_pokok += r["gaji_pokok"]; u_jab += r["tunjangan_jabatan"]; u_kes += r["tunjangan_kesehatan"]
            u_kel += r["tunjangan_keluarga"]; u_tkj += r["tkj"]; u_tky += r["tky"]; u_tetap += r["tunjangan_tetap"]
            u_lain += r["pendapatan_lain_total"]; u_pend += r["total_pendapatan"]
            u_pot += r["total_potongan"]; u_bersih += r["gaji_bersih"]
        ws_det.append([
            f"SUBTOTAL — {unit_name}", "", f"{len(rows_u)} slip", "", "", "", "", "", "",
            round(u_pokok, 2), round(u_jab, 2), round(u_kes, 2), round(u_kel, 2), round(u_tkj, 2), round(u_tky, 2),
            round(u_tetap, 2), round(u_lain, 2), round(u_pend, 2), round(u_pot, 2), round(u_bersih, 2),
        ])
        for cell in ws_det[ws_det.max_row]:
            cell.font = Font(bold=True)
        ws_det.append([])

    buf = io.BytesIO()
    wb.save(buf); buf.seek(0)
    filename = f"rekap-gaji-{summary['tahun']}"
    if bulan and 1 <= int(bulan) <= 12:
        filename += f"-bln{int(bulan):02d}"
    if unit and unit != "all":
        safe_u = re.sub(r"[^A-Za-z0-9_-]+", "_", unit).strip("_")
        if safe_u:
            filename += f"-{safe_u}"
    if jabatan and jabatan != "all":
        safe_j = re.sub(r"[^A-Za-z0-9_-]+", "_", jabatan).strip("_")
        if safe_j:
            filename += f"-{safe_j}"
    return StreamingResponse(buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename={filename}.xlsx"})


@api_router.get("/gaji")
async def list_gaji(pegawai_id: Optional[str] = None, tahun: Optional[int] = None,
                     bulan: Optional[int] = None, jenis: Optional[str] = None,
                     user: UserOut = Depends(current_user)):
    q: dict = {}
    if user.role not in GAJI_VIEW_ROLES:
        if not user.employee_id:
            return []
        q["pegawai_id"] = user.employee_id
        q["status"] = "approved"  # Pegawai only sees approved slips
    elif pegawai_id:
        q["pegawai_id"] = pegawai_id
    if tahun: q["tahun"] = tahun
    if bulan: q["bulan"] = bulan
    if jenis == "bulanan":
        q["$or"] = [{"jenis": "bulanan"}, {"jenis": {"$exists": False}}]
    elif jenis in ("thr", "bonus"):
        q["jenis"] = jenis
    elif jenis == "non_bulanan":
        q["jenis"] = {"$in": ["thr", "bonus"]}
    docs = await db.gaji.find(q, {"_id": 0}).sort([("tahun", -1), ("bulan", -1), ("created_at", -1)]).to_list(2000)
    for d in docs:
        _normalize_gaji(d)
    # attach pegawai info
    emp_ids = list({d["pegawai_id"] for d in docs})
    emps = {e["id"]: e for e in await db.employees.find({"id": {"$in": emp_ids}}, {"_id": 0, "id": 1, "nama": 1, "nip": 1, "jabatan": 1, "unit": 1, "status_kepegawaian": 1, "email": 1}).to_list(2000)}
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


@api_router.get("/gaji/grid")
async def get_gaji_grid(
    bulan: int,
    tahun: int,
    unit: Optional[str] = None,
    q: Optional[str] = None,
    user: UserOut = Depends(current_user),
):
    if user.role not in GAJI_VIEW_ROLES:
        raise HTTPException(status_code=403, detail="Tidak berhak mengakses grid gaji")
    if not (1 <= bulan <= 12) or tahun < 2000:
        raise HTTPException(status_code=400, detail="Bulan/Tahun tidak valid")
    per = await _get_payroll_period(bulan, tahun)
    s_app = await db.settings.find_one({"_id": "app"}) or {}
    ins_presets = _ensure_ekskul_insentif_preset(_normalize_gaji_presets(s_app.get("gaji_preset_insentif"), DEFAULT_GAJI_PRESET_INSENTIF))
    pot_presets = _normalize_gaji_presets(s_app.get("gaji_preset_potongan"), DEFAULT_GAJI_PRESET_POTONGAN)

    all_emps = await db.employees.find(
        {"status_aktif": {"$ne": "resign"}},
        {"_id": 0, "id": 1, "nama": 1, "nip": 1, "unit": 1, "jabatan": 1, "status_kepegawaian": 1, "gaji_template": 1},
    ).sort([("unit", 1), ("nama", 1)]).to_list(5000)

    units = sorted({(e.get("unit") or "").strip() for e in all_emps if (e.get("unit") or "").strip()})

    q_low = (q or "").strip().lower()
    target_emps = []
    for e in all_emps:
        emp_unit = (e.get("unit") or "").strip()
        if unit and unit != "all" and emp_unit != unit:
            continue
        if q_low and not (
            q_low in (e.get("nama") or "").lower()
            or q_low in (e.get("nip") or "").lower()
            or q_low in (e.get("jabatan") or "").lower()
            or q_low in emp_unit.lower()
        ):
            continue
        target_emps.append(e)

    target_ids = [e["id"] for e in target_emps]
    cur_map: dict = {}
    prev_map: dict = {}
    inp_map: dict = {}
    pres_count_map: dict = {}
    if target_ids:
        cur_slips = await db.gaji.find(
            {
                "pegawai_id": {"$in": target_ids},
                "bulan": bulan,
                "tahun": tahun,
                "$or": [{"jenis": "bulanan"}, {"jenis": {"$exists": False}}],
            },
            {"_id": 0},
        ).to_list(5000)
        for sl in cur_slips:
            _normalize_gaji(sl)
            cur_map[sl["pegawai_id"]] = sl

        missing_ids = [eid for eid in target_ids if eid not in cur_map]
        if missing_ids:
            prior_agg = await db.gaji.aggregate([
                {
                    "$match": {
                        "pegawai_id": {"$in": missing_ids},
                        "$and": [
                            {"$or": [{"jenis": "bulanan"}, {"jenis": {"$exists": False}}]},
                            {"$or": [{"tahun": {"$lt": tahun}}, {"tahun": tahun, "bulan": {"$lt": bulan}}]},
                        ],
                    }
                },
                {"$sort": {"tahun": -1, "bulan": -1, "created_at": -1}},
                {"$group": {"_id": "$pegawai_id", "doc": {"$first": "$$ROOT"}}},
                {"$project": {"_id": 0, "doc._id": 0}},
            ]).to_list(len(missing_ids))
            for entry in prior_agg:
                sl = entry.get("doc") if isinstance(entry, dict) else None
                if sl and sl.get("pegawai_id") and sl["pegawai_id"] not in prev_map:
                    _normalize_gaji(sl)
                    prev_map[sl["pegawai_id"]] = sl

        inps = await db.gaji_input.find(
            {"pegawai_id": {"$in": target_ids}, "bulan": bulan, "tahun": tahun},
            {"_id": 0},
        ).to_list(5000)
        inp_map = {x["pegawai_id"]: x for x in inps}

        pres_agg = await db.presensi.aggregate([
            {"$match": {"pegawai_id": {"$in": target_ids}, "tanggal": {"$gte": per["tanggal_mulai"], "$lte": per["tanggal_selesai"]}}},
            {"$group": {"_id": "$pegawai_id", "cnt": {"$sum": 1}}},
        ]).to_list(5000)
        pres_count_map = {x["_id"]: int(x["cnt"] or 0) for x in pres_agg}

    ins_cols: list[str] = [p["nama"] for p in ins_presets]
    ins_seen = {c.lower() for c in ins_cols}
    pot_cols: list[str] = [p["nama"] for p in pot_presets]
    pot_seen = {c.lower() for c in pot_cols}

    def _collect_extra_cols(slip_dict: dict):
        for sl in slip_dict.values():
            for it in (sl.get("pendapatan_lain") or []):
                nm = str(it.get("nama") or "").strip()
                if nm and not nm.startswith(TRANSPORT_PREFIX) and nm.lower() not in ins_seen:
                    ins_seen.add(nm.lower())
                    ins_cols.append(nm)
            for it in (sl.get("potongan") or []):
                nm = str(it.get("nama") or "").strip()
                if nm and nm.lower() not in pot_seen:
                    pot_seen.add(nm.lower())
                    pot_cols.append(nm)

    _collect_extra_cols(cur_map)

    rows = []
    for e in target_emps:
        eid = e["id"]
        cur = cur_map.get(eid)
        prev = prev_map.get(eid)
        tpl = dict(e.get("gaji_template") or {})
        inp = inp_map.get(eid) or {}
        auto_hari = pres_count_map.get(eid, 0)
        lbl_pokok = _label_pokok(e.get("status_kepegawaian"))
        is_tm = lbl_pokok == TATAP_MUKA
        is_fl = _is_freelance(e.get("status_kepegawaian"))

        if cur:
            src_doc = cur
            source = "existing"
            hari_hadir = float(cur.get("hari_hadir") if cur.get("hari_hadir") is not None else (inp.get("hari_hadir") if inp.get("hari_hadir") is not None else auto_hari))
            jam_mengajar = float(cur.get("jam_mengajar") if cur.get("jam_mengajar") is not None else (inp.get("jam_mengajar") or tpl.get("jam_mengajar") or 0))
            pend_list = [x for x in (cur.get("pendapatan_lain") or []) if not (x.get("nama") or "").startswith(TRANSPORT_PREFIX)]
            pot_list = list(cur.get("potongan") or [])
        elif prev:
            src_doc = _sync_tunjangan_tetap({**prev})
            source = "prev_month"
            hari_hadir = float(inp.get("hari_hadir") if inp.get("hari_hadir") is not None else auto_hari)
            jam_mengajar = float(inp.get("jam_mengajar") or prev.get("jam_mengajar") or tpl.get("jam_mengajar") or 0)
            tpl_pend = [x for x in (tpl.get("pendapatan_lain") or []) if not (x.get("nama") or "").startswith(TRANSPORT_PREFIX)]
            pend_list = tpl_pend if tpl_pend else [x for x in (prev.get("pendapatan_lain") or []) if not (x.get("nama") or "").startswith(TRANSPORT_PREFIX)]
            pot_list = list(tpl.get("potongan") or []) or list(prev.get("potongan") or [])
        elif tpl:
            src_doc = _sync_tunjangan_tetap({**tpl})
            source = "template"
            hari_hadir = float(inp.get("hari_hadir") if inp.get("hari_hadir") is not None else auto_hari)
            jam_mengajar = float(inp.get("jam_mengajar") or tpl.get("jam_mengajar") or 0)
            pend_list = [x for x in (tpl.get("pendapatan_lain") or []) if not (x.get("nama") or "").startswith(TRANSPORT_PREFIX)]
            pot_list = list(tpl.get("potongan") or [])
        else:
            src_doc = {}
            source = "none"
            hari_hadir = float(inp.get("hari_hadir") if inp.get("hari_hadir") is not None else auto_hari)
            jam_mengajar = float(inp.get("jam_mengajar") or 0)
            pend_list = []
            pot_list = []

        pend_map: dict[str, float] = {c: 0.0 for c in ins_cols}
        for it in pend_list:
            nm = str(it.get("nama") or "").strip()
            if not nm:
                continue
            if nm not in pend_map:
                matched_key = next((c for c in ins_cols if c.lower() == nm.lower()), None)
                target_k = matched_key or nm
                if target_k not in ins_seen:
                    ins_seen.add(target_k.lower())
                    ins_cols.append(target_k)
                pend_map[target_k] = round(float(pend_map.get(target_k, 0)) + float(it.get("jumlah", 0) or 0), 2)
            else:
                pend_map[nm] = round(float(pend_map[nm]) + float(it.get("jumlah", 0) or 0), 2)

        pot_map: dict[str, float] = {c: 0.0 for c in pot_cols}
        for it in pot_list:
            nm = str(it.get("nama") or "").strip()
            if not nm:
                continue
            if nm not in pot_map:
                matched_key = next((c for c in pot_cols if c.lower() == nm.lower()), None)
                target_k = matched_key or nm
                if target_k not in pot_seen:
                    pot_seen.add(target_k.lower())
                    pot_cols.append(target_k)
                pot_map[target_k] = round(float(pot_map.get(target_k, 0)) + float(it.get("jumlah", 0) or 0), 2)
            else:
                pot_map[nm] = round(float(pot_map[nm]) + float(it.get("jumlah", 0) or 0), 2)

        th = 0.0 if is_fl else float(src_doc.get("transport_harian", 0) or 0)
        tj = 0.0 if is_fl else float(src_doc.get("tarif_jam", 0) or 0)
        rincian_m = [] if is_fl else _normalize_rincian_mengajar(src_doc.get("rincian_mengajar") or tpl.get("rincian_mengajar"), fallback_th=th)
        if is_fl:
            pokok_val = 0.0
            if not pend_list:
                ek_preset = next((p for p in ins_presets if "ekskul" in str(p.get("nama") or "").lower()), None)
                ek_tarif = float(ek_preset.get("tarif") or ek_preset.get("default_jumlah") or 0) if ek_preset else 0.0
                pend_list = [{"nama": "Honor Ekskul", "qty": 0, "tarif": ek_tarif, "jumlah": 0}]
        elif is_tm and rincian_m:
            jam_mengajar = round(sum(rm["jam_mengajar"] for rm in rincian_m), 2)
            pokok_val = round(sum(rm["jumlah"] for rm in rincian_m), 2)
            tj = round(pokok_val / jam_mengajar, 2) if jam_mengajar > 0 else tj
        else:
            pokok_val = round(jam_mengajar * tj, 2) if is_tm else float(src_doc.get("gaji_pokok", 0) or 0)
        jab_v = float(src_doc.get("tunjangan_jabatan", 0) or 0)
        kes_v = float(src_doc.get("tunjangan_kesehatan", 0) or 0)
        kel_v = float(src_doc.get("tunjangan_keluarga", 0) or 0)
        tkj_v = float(src_doc.get("tkj", 0) or 0)
        tky_v = float(src_doc.get("tky", 0) or 0)
        tetap_v = round(jab_v + kes_v + kel_v + tkj_v + tky_v, 2)
        if tetap_v == 0 and float(src_doc.get("tunjangan_tetap", 0) or 0) > 0:
            jab_v = float(src_doc.get("tunjangan_tetap", 0) or 0)
            tetap_v = round(jab_v, 2)
        if is_fl:
            hari_hadir = 0.0
            trans_total = 0.0
        elif rincian_m and any(rm["hari_hadir"] > 0 for rm in rincian_m):
            hari_hadir = round(sum(rm["hari_hadir"] for rm in rincian_m), 2)
            trans_total = round(sum(rm["jumlah_transport"] for rm in rincian_m), 2)
        else:
            trans_total = round(hari_hadir * th, 2) if (th > 0 and hari_hadir > 0) else 0.0
        tot_pend = round(pokok_val + tetap_v + trans_total + sum(pend_map.values()), 2)
        tot_pot = round(sum(pot_map.values()), 2)

        rows.append({
            "pegawai_id": eid,
            "nama": e.get("nama") or "-",
            "nip": e.get("nip") or "",
            "unit": (e.get("unit") or "").strip(),
            "jabatan": e.get("jabatan") or "",
            "status_kepegawaian": e.get("status_kepegawaian") or "",
            "label_pokok": lbl_pokok,
            "is_tatap_muka": is_tm,
            "is_freelance": is_fl,
            "gaji_id": cur.get("id") if cur else "",
            "status": cur.get("status", "draft") if cur else "none",
            "source": source,
            "gaji_pokok": pokok_val,
            "tunjangan_jabatan": jab_v,
            "tunjangan_kesehatan": kes_v,
            "tunjangan_keluarga": kel_v,
            "tkj": tkj_v,
            "tky": tky_v,
            "tunjangan_tetap": tetap_v,
            "hari_hadir": hari_hadir,
            "hari_presensi": auto_hari,
            "transport_harian": th,
            "jam_mengajar": jam_mengajar,
            "tarif_jam": tj,
            "rincian_mengajar": rincian_m if is_tm else [],
            "pendapatan_map": pend_map,
            "pendapatan_lain": pend_list,
            "potongan_map": pot_map,
            "catatan": cur.get("catatan", "") if cur else "",
            "total_pendapatan": float(cur["total_pendapatan"]) if cur else tot_pend,
            "total_potongan": float(cur["total_potongan"]) if cur else tot_pot,
            "gaji_bersih": float(cur["gaji_bersih"]) if cur else round(tot_pend - tot_pot, 2),
        })

    # Ensure every row dictionary includes keys for all dynamic columns
    for r in rows:
        for c in ins_cols:
            r["pendapatan_map"].setdefault(c, 0.0)
        for c in pot_cols:
            r["potongan_map"].setdefault(c, 0.0)

    return {
        "bulan": bulan,
        "tahun": tahun,
        "periode": per,
        "units": units,
        "insentif_columns": ins_cols,
        "insentif_presets": ins_presets,
        "potongan_columns": pot_cols,
        "rows": rows,
    }


@api_router.post("/gaji/bulk-save")
async def bulk_save_gaji_grid(body: dict, user: UserOut = Depends(require_finance)):
    bulan = int(body.get("bulan") or 0)
    tahun = int(body.get("tahun") or 0)
    if not (1 <= bulan <= 12) or tahun < 2000:
        raise HTTPException(status_code=400, detail="Bulan/Tahun tidak valid")
    rows_in = body.get("rows") or []
    if not isinstance(rows_in, list) or not rows_in:
        raise HTTPException(status_code=400, detail="Tidak ada data baris gaji yang dikirim")
    per = await _get_payroll_period(bulan, tahun)
    row_pids = [str(r.get("pegawai_id") or "").strip() for r in rows_in if str(r.get("pegawai_id") or "").strip()]
    emps = {
        e["id"]: e
        for e in await db.employees.find({"id": {"$in": row_pids}}, {"_id": 0}).to_list(5000)
    }
    existing_slips = {
        sl["pegawai_id"]: sl
        for sl in await db.gaji.find(
            {
                "pegawai_id": {"$in": row_pids},
                "bulan": bulan,
                "tahun": tahun,
                "$or": [{"jenis": "bulanan"}, {"jenis": {"$exists": False}}],
            },
            {"_id": 0},
        ).to_list(5000)
    }

    created = 0
    updated = 0
    skipped_approved = 0
    for r in rows_in:
        pid = str(r.get("pegawai_id") or "").strip()
        emp = emps.get(pid)
        if not emp:
            continue
        existing = existing_slips.get(pid)
        if existing and existing.get("status") == "approved":
            skipped_approved += 1
            continue

        pend_list = []
        if isinstance(r.get("pendapatan_lain"), list):
            for it in r["pendapatan_lain"]:
                if not isinstance(it, dict):
                    continue
                nm = str(it.get("nama") or "").strip()
                if not nm or nm.startswith(TRANSPORT_PREFIX):
                    continue
                qty_v = it.get("qty")
                tarif_v = it.get("tarif")
                if qty_v is not None and tarif_v is not None:
                    qf = max(0.0, float(qty_v or 0))
                    tf = max(0.0, float(tarif_v or 0))
                    amt = round(qf * tf, 2)
                    if amt != 0 or qf > 0 or tf > 0:
                        pend_list.append({"nama": nm, "jumlah": amt, "qty": qf, "tarif": tf})
                else:
                    amt = round(float(it.get("jumlah") or 0), 2)
                    if amt != 0:
                        pend_list.append({"nama": nm, "jumlah": amt})
        else:
            pend_map = r.get("pendapatan_map") if isinstance(r.get("pendapatan_map"), dict) else {}
            for k, v in pend_map.items():
                nm = str(k or "").strip()
                amt = round(float(v or 0), 2)
                if nm and not nm.startswith(TRANSPORT_PREFIX) and amt != 0:
                    pend_list.append({"nama": nm, "jumlah": amt})
        pot_map = r.get("potongan_map") if isinstance(r.get("potongan_map"), dict) else {}
        pot_list = []
        for k, v in pot_map.items():
            nm = str(k or "").strip()
            amt = round(float(v or 0), 2)
            if nm and amt != 0:
                pot_list.append({"nama": nm, "jumlah": amt})

        base_doc = {
            "id": existing["id"] if existing else str(uuid.uuid4()),
            "pegawai_id": pid,
            "bulan": bulan,
            "tahun": tahun,
            "jenis": "bulanan",
            "judul_khusus": "",
            "periode_awal": per["tanggal_mulai"],
            "periode_akhir": per["tanggal_selesai"],
            "gaji_pokok": round(float(r.get("gaji_pokok") or 0), 2),
            "tunjangan_jabatan": round(float(r.get("tunjangan_jabatan") or 0), 2),
            "tunjangan_kesehatan": round(float(r.get("tunjangan_kesehatan") or 0), 2),
            "tunjangan_keluarga": round(float(r.get("tunjangan_keluarga") or 0), 2),
            "tkj": round(float(r.get("tkj") or 0), 2),
            "tky": round(float(r.get("tky") or 0), 2),
            "tunjangan_tetap": 0.0,
            "transport_harian": round(float(r.get("transport_harian") or 0), 2),
            "tarif_jam": round(float(r.get("tarif_jam") or 0), 2),
            "hari_hadir": max(0.0, min(31.0, float(r.get("hari_hadir") or 0))),
            "jam_mengajar": max(0.0, float(r.get("jam_mengajar") or 0)),
            "rincian_mengajar": _normalize_rincian_mengajar(r.get("rincian_mengajar")),
            "pendapatan_lain": pend_list,
            "potongan": pot_list,
            "catatan": str(r.get("catatan") or "").strip(),
            "status": existing.get("status", "draft") if existing else "draft",
            "approved_by": existing.get("approved_by", "") if existing else "",
            "approved_at": existing.get("approved_at", "") if existing else "",
            "created_at": existing.get("created_at") if existing else datetime.now(timezone.utc).isoformat(),
            "created_by": existing.get("created_by") if existing else user.user_id,
        }
        _sync_tunjangan_tetap(base_doc)
        await _apply_struktur(base_doc, emp)
        _compute_totals(base_doc)
        if existing:
            await db.gaji.replace_one({"id": existing["id"]}, base_doc)
            await _log_audit(
                base_doc["id"],
                "edited",
                user,
                {"via": "excel_grid", "gaji_bersih_before": existing.get("gaji_bersih"), "gaji_bersih_after": base_doc.get("gaji_bersih")},
            )
            updated += 1
        else:
            await db.gaji.insert_one(base_doc)
            await _log_audit(
                base_doc["id"],
                "created",
                user,
                {"via": "excel_grid", "bulan": bulan, "tahun": tahun, "gaji_bersih": base_doc.get("gaji_bersih")},
            )
            created += 1

    return {"ok": True, "created": created, "updated": updated, "skipped_approved": skipped_approved}


@api_router.get("/gaji/{gaji_id}")
async def get_gaji(gaji_id: str, user: UserOut = Depends(current_user)):
    doc = await db.gaji.find_one({"id": gaji_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Tidak ditemukan")
    if user.role not in GAJI_VIEW_ROLES and doc["pegawai_id"] != user.employee_id:
        raise HTTPException(status_code=403, detail="Tidak berhak")
    if user.role not in GAJI_VIEW_ROLES and doc.get("status") != "approved":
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
    jenis = (body.jenis or "bulanan").lower()
    if jenis == "bulanan":
        exists = await db.gaji.find_one({
            "pegawai_id": body.pegawai_id, "bulan": body.bulan, "tahun": body.tahun,
            "$or": [{"jenis": "bulanan"}, {"jenis": {"$exists": False}}],
        })
        if exists:
            raise HTTPException(status_code=400, detail="Slip gaji bulanan untuk pegawai & periode ini sudah ada")
    else:
        exists = await db.gaji.find_one({
            "pegawai_id": body.pegawai_id, "bulan": body.bulan, "tahun": body.tahun,
            "jenis": jenis, "judul_khusus": (body.judul_khusus or "").strip(),
        })
        if exists:
            raise HTTPException(status_code=400, detail=f"Slip {jenis.upper()} dengan judul yang sama untuk periode ini sudah ada")
    g = Gaji(**body.model_dump(), created_by=user.user_id)
    doc = g.model_dump()
    doc["jenis"] = jenis
    doc["judul_khusus"] = (body.judul_khusus or "").strip()
    await _apply_struktur(doc, emp)
    _compute_totals(doc)
    await db.gaji.insert_one(doc)
    doc.pop("_id", None)
    await _log_audit(doc["id"], "created", user, {"bulan": doc["bulan"], "tahun": doc["tahun"], "jenis": jenis, "gaji_bersih": doc["gaji_bersih"]})
    return doc


BULAN_ID = ["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"]


def _rupiah(n) -> str:
    try:
        return "Rp " + f"{int(round(float(n))):,}".replace(",", ".")
    except Exception:
        return "Rp 0"


async def _send_slip_email(emp: dict, gaji: dict, to_email: Optional[str] = None):
    _normalize_gaji(gaji)
    target_email = (to_email or await _resolve_emp_email(emp)).strip()
    if not target_email:
        return
    s = await db.settings.find_one({"_id": "app"}) or {}
    inst_name = s.get("institution_name") or EMAIL_FROM_NAME
    slip_title = _gaji_jenis_label(gaji)
    periode_txt = f"{BULAN_ID[gaji['bulan']-1]} {gaji['tahun']}"
    p_range = ""
    if gaji.get("periode_awal") and gaji.get("periode_akhir"):
        p_range = f" <span style='color:#64748B;font-size:13px'>({escape(gaji['periode_awal'])} s/d {escape(gaji['periode_akhir'])})</span>"
    subject = f"{slip_title} {periode_txt} — {inst_name}"
    rows_pendapatan = ""
    if not (gaji.get("label_pokok") == "Freelance" and float(gaji.get("gaji_pokok", 0) or 0) == 0):
        rows_pendapatan = f'<tr><td style="padding:6px 0;color:#64748B">{escape(gaji.get("label_pokok") or "Gaji/Tunjangan Pokok")}</td><td style="padding:6px 0;text-align:right;color:#0F172A">{_rupiah(gaji.get("gaji_pokok",0))}</td></tr>'
    for rm in (gaji.get("rincian_mengajar") or []):
        jm = int(rm["jam_mengajar"]) if float(rm.get("jam_mengajar") or 0).is_integer() else rm.get("jam_mengajar", 0)
        rows_pendapatan += f'<tr><td style="padding:3px 0 3px 14px;color:#64748B;font-size:12px">• {escape(str(rm.get("unit","-")))} ({jm} jam × {_rupiah(rm.get("tarif_jam",0))})</td><td style="padding:3px 0;text-align:right;color:#475569;font-size:12px">{_rupiah(rm.get("jumlah",0))}</td></tr>'
    for label, val in _tetap_breakdown_rows(gaji):
        rows_pendapatan += f'<tr><td style="padding:6px 0;color:#64748B">{escape(label)}</td><td style="padding:6px 0;text-align:right;color:#0F172A">{_rupiah(val)}</td></tr>'
    for k in (gaji.get("pendapatan_lain") or []):
        k_nama = str(k.get("nama", ""))
        if k.get("qty") and k.get("tarif"):
            k_nama = f"{k_nama} ({int(k['qty']) if float(k['qty']).is_integer() else k['qty']} × {_rupiah(k['tarif'])})"
        rows_pendapatan += f'<tr><td style="padding:6px 0;color:#64748B">{escape(k_nama)}</td><td style="padding:6px 0;text-align:right;color:#0F172A">{_rupiah(k.get("jumlah",0))}</td></tr>'
        if k_nama.startswith(TRANSPORT_PREFIX):
            for rm in (gaji.get("rincian_mengajar") or []):
                if float(rm.get("hari_hadir") or 0) > 0:
                    hr = int(rm["hari_hadir"]) if float(rm["hari_hadir"]).is_integer() else rm["hari_hadir"]
                    tr_u = float(rm.get("transport_harian") or gaji.get("transport_harian") or 0)
                    rows_pendapatan += f'<tr><td style="padding:3px 0 3px 14px;color:#64748B;font-size:12px">• {escape(str(rm.get("unit","-")))} ({hr} hari × {_rupiah(tr_u)})</td><td style="padding:3px 0;text-align:right;color:#475569;font-size:12px">{_rupiah(rm.get("jumlah_transport",0))}</td></tr>'
    rows_potongan = ""
    for k in (gaji.get("potongan") or []):
        rows_potongan += f'<tr><td style="padding:6px 0;color:#64748B">{escape(str(k.get("nama","")))}</td><td style="padding:6px 0;text-align:right;color:#DC2626">− {_rupiah(k.get("jumlah",0))}</td></tr>'
    if not rows_potongan:
        rows_potongan = '<tr><td colspan="2" style="padding:6px 0;color:#94A3B8;font-size:12px">Tidak ada potongan</td></tr>'
    html = f'''<table role="presentation" width="100%" style="font-family:Arial,sans-serif;max-width:640px;margin:0 auto;background:#F4F4F5">
<tr><td style="padding:24px">
  <table role="presentation" width="100%" style="background:#fff;border:1px solid #E4E4E7">
    <tr><td style="padding:24px;border-bottom:2px solid #047857">
      <p style="margin:0;font-size:11px;letter-spacing:2px;color:#64748B;text-transform:uppercase">{escape(slip_title)}</p>
      <h1 style="margin:4px 0 0;font-size:24px;color:#0F172A">{escape(periode_txt)}</h1>
    </td></tr>
    <tr><td style="padding:24px">
      <p style="margin:0 0 8px;color:#0F172A">Assalamu'alaikum <strong>{escape(emp.get('nama',''))}</strong>,</p>
      <p style="margin:0 0 20px;color:#334155;line-height:1.6">Berikut rincian {escape(slip_title.lower())} Anda untuk periode <strong>{escape(periode_txt)}</strong>{p_range}:</p>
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
          <p style="margin:0;font-size:11px;letter-spacing:2px;opacity:0.75;text-transform:uppercase">Total Bersih Diterima</p>
          <p style="margin:4px 0 0;font-size:28px;font-weight:800">{_rupiah(gaji['gaji_bersih'])}</p>
        </td></tr>
      </table>
      <p style="margin:24px 0 12px;color:#64748B;font-size:13px;line-height:1.6">Buka akun Anda pada aplikasi {escape(inst_name)} untuk melihat rincian lengkap:</p>
      <p style="margin:0 0 8px"><a href="https://hrms.thi.web.id" target="_blank" rel="noopener noreferrer" style="display:inline-block;background:#047857;color:#ffffff;text-decoration:none;font-weight:700;font-size:13px;padding:10px 18px;border-radius:4px">Buka Aplikasi HRMS (hrms.thi.web.id)</a></p>
      <p style="margin:6px 0 0;font-size:12px;color:#64748B">Atau akses langsung: <a href="https://hrms.thi.web.id" style="color:#047857">https://hrms.thi.web.id</a></p>
    </td></tr>
    <tr><td style="padding:16px 24px;border-top:1px solid #E4E4E7;font-size:12px;color:#94A3B8">
      Email otomatis dari {escape(inst_name)}. Kami tidak pernah meminta password atau data kartu melalui email.
    </td></tr>
  </table>
</td></tr></table>'''
    await send_email(to=target_email, subject=subject, html=html)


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
    to_email = await _resolve_emp_email(emp) if emp else ""
    can_email = await _email_configured()
    if emp and to_email and can_email:
        _normalize_gaji(g)
        background.add_task(_send_slip_email, emp, g, to_email)
    return {"ok": True, "status": "approved", "email_queued": bool(emp and to_email and can_email)}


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
    tpl = emp.get("gaji_template") or {
        "gaji_pokok": 0, "tunjangan_tetap": 0,
        "tunjangan_jabatan": 0, "tunjangan_kesehatan": 0, "tunjangan_keluarga": 0, "tkj": 0, "tky": 0,
        "transport_harian": 0, "tarif_jam": 0, "jam_mengajar": 0, "rincian_mengajar": [], "pendapatan_lain": [], "potongan": [],
    }
    tpl = dict(tpl)
    tpl["rincian_mengajar"] = _normalize_rincian_mengajar(tpl.get("rincian_mengajar"))
    return _sync_tunjangan_tetap(dict(tpl))


async def _find_prev_monthly_gaji(pegawai_id: str, bulan: int, tahun: int) -> Optional[dict]:
    """Find the most recent monthly salary slip strictly before (tahun, bulan)."""
    target_ym = int(tahun) * 12 + int(bulan)
    slips = await db.gaji.find(
        {
            "pegawai_id": pegawai_id,
            "$or": [{"jenis": "bulanan"}, {"jenis": {"$exists": False}}],
        },
        {"_id": 0},
    ).sort([("tahun", -1), ("bulan", -1)]).to_list(200)
    for s in slips:
        ym = int(s.get("tahun") or 0) * 12 + int(s.get("bulan") or 0)
        if ym < target_ym:
            return _normalize_gaji(s)
    return None


@api_router.get("/gaji-prefill")
async def gaji_prefill(pegawai_id: str, bulan: int, tahun: int, user: UserOut = Depends(require_finance)):
    emp = await db.employees.find_one({"id": pegawai_id}, {"_id": 0})
    if not emp:
        raise HTTPException(status_code=404, detail="Pegawai tidak ditemukan")
    tpl = dict(emp.get("gaji_template") or {})
    prev = await _find_prev_monthly_gaji(pegawai_id, bulan, tahun)
    prefill_source = "none"
    prev_periode = ""
    if prev:
        merged_tpl = _sync_tunjangan_tetap({
            "gaji_pokok": float(prev.get("gaji_pokok", 0) or 0),
            "tunjangan_tetap": float(prev.get("tunjangan_tetap", 0) or 0),
            "tunjangan_jabatan": float(prev.get("tunjangan_jabatan", 0) or 0),
            "tunjangan_kesehatan": float(prev.get("tunjangan_kesehatan", 0) or 0),
            "tunjangan_keluarga": float(prev.get("tunjangan_keluarga", 0) or 0),
            "tkj": float(prev.get("tkj", 0) or 0),
            "tky": float(prev.get("tky", 0) or 0),
            "transport_harian": float(prev.get("transport_harian", 0) or 0),
            "tarif_jam": float(prev.get("tarif_jam", 0) or 0),
            "jam_mengajar": float(prev.get("jam_mengajar") or tpl.get("jam_mengajar") or 0),
            "rincian_mengajar": _normalize_rincian_mengajar(prev.get("rincian_mengajar") or tpl.get("rincian_mengajar")),
            "pendapatan_lain": tpl.get("pendapatan_lain") or [],
            "potongan": tpl.get("potongan") or [],
        })
        prefill_source = "prev_month"
        prev_periode = f"{BULAN_ID[int(prev['bulan']) - 1]} {prev['tahun']}"
    elif tpl:
        merged_tpl = _sync_tunjangan_tetap(tpl)
        prefill_source = "template"
    else:
        merged_tpl = {}
    kh_prefill = await _kehadiran(pegawai_id, bulan, tahun)
    if not kh_prefill.get("jam_mengajar"):
        kh_prefill["jam_mengajar"] = float(merged_tpl.get("jam_mengajar") or tpl.get("jam_mengajar") or 0)
    rm_prefill = merged_tpl.get("rincian_mengajar") or []
    if rm_prefill and any(float(x.get("hari_hadir") or 0) > 0 for x in rm_prefill):
        kh_prefill["hari_hadir"] = round(sum(float(x.get("hari_hadir") or 0) for x in rm_prefill), 2)
    return {
        "status_kepegawaian": emp.get("status_kepegawaian", ""),
        "label_pokok": _label_pokok(emp.get("status_kepegawaian")),
        "template": merged_tpl,
        "prefill_source": prefill_source,
        "prev_periode": prev_periode,
        **kh_prefill,
    }


def _parse_bulan(bulan: str):
    if not re.match(r"^\d{4}-(0[1-9]|1[0-2])$", bulan or ""):
        raise HTTPException(status_code=400, detail="Format bulan harus YYYY-MM")
    return int(bulan[:4]), int(bulan[5:7])


@api_router.get("/kehadiran-bulanan")
async def list_kehadiran_bulanan(bulan: str, user: UserOut = Depends(current_user)):
    if user.role not in GAJI_ROLES and user.role not in HR_ROLES:
        raise HTTPException(status_code=403, detail="Tidak berhak")
    tahun, bl = _parse_bulan(bulan)
    per = await _get_payroll_period(bl, tahun)
    out = []
    for e in await db.employees.find({}, {"_id": 0, "id": 1, "nama": 1, "nip": 1, "unit": 1, "status_kepegawaian": 1}).sort("nama", 1).to_list(5000):
        out.append({**e, "label_pokok": _label_pokok(e.get("status_kepegawaian")),
                    **(await _kehadiran(e["id"], bl, tahun, per["tanggal_mulai"], per["tanggal_selesai"]))})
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
    g = await db.gaji.find_one({**key, "status": "draft", "$or": [{"jenis": "bulanan"}, {"jenis": {"$exists": False}}]}, {"_id": 0})
    if g:
        g["hari_hadir"] = None
        g["jam_mengajar"] = None
        await _apply_struktur(g, emp)
        _compute_totals(g)
        await db.gaji.update_one({"id": g["id"]}, {"$set": g})
    return await _kehadiran(emp["id"], bl, tahun)


@api_router.put("/employees/{emp_id}/template")
async def put_template(emp_id: str, body: dict, user: UserOut = Depends(require_finance)):
    emp = await db.employees.find_one({"id": emp_id}, {"_id": 0})
    if not emp:
        raise HTTPException(status_code=404, detail="Pegawai tidak ditemukan")
    tpl = _sync_tunjangan_tetap({
        "gaji_pokok": float(body.get("gaji_pokok", 0) or 0),
        "tunjangan_tetap": float(body.get("tunjangan_tetap", 0) or 0),
        "tunjangan_jabatan": float(body.get("tunjangan_jabatan", 0) or 0),
        "tunjangan_kesehatan": float(body.get("tunjangan_kesehatan", 0) or 0),
        "tunjangan_keluarga": float(body.get("tunjangan_keluarga", 0) or 0),
        "tkj": float(body.get("tkj", 0) or 0),
        "tky": float(body.get("tky", 0) or 0),
        "transport_harian": float(body.get("transport_harian", 0) or 0),
        "tarif_jam": float(body.get("tarif_jam", 0) or 0),
        "jam_mengajar": max(0.0, float(body.get("jam_mengajar", 0) or 0)),
        "rincian_mengajar": _normalize_rincian_mengajar(body.get("rincian_mengajar")),
        "pendapatan_lain": [{"nama": k.get("nama", ""), "jumlah": float(k.get("jumlah", 0) or 0)}
                             for k in (body.get("pendapatan_lain") or []) if k.get("nama")],
        "potongan": [{"nama": k.get("nama", ""), "jumlah": float(k.get("jumlah", 0) or 0)}
                     for k in (body.get("potongan") or []) if k.get("nama")],
    })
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
    by_bulan = {i: {"gaji_pokok": 0, "total_pendapatan": 0, "total_potongan": 0, "gaji_bersih": 0} for i in range(1, 13)}
    for d in docs:
        b = int(d.get("bulan") or 0)
        if b in by_bulan:
            by_bulan[b]["gaji_pokok"] += float(d.get("gaji_pokok", 0) or 0)
            by_bulan[b]["total_pendapatan"] += float(d.get("total_pendapatan", 0) or 0)
            by_bulan[b]["total_potongan"] += float(d.get("total_potongan", 0) or 0)
            by_bulan[b]["gaji_bersih"] += float(d.get("gaji_bersih", 0) or 0)
    return {
        "tahun": tahun,
        "data": [{
            "bulan": i,
            "nama_bulan": BULAN_ID[i-1][:3],
            **by_bulan[i],
        } for i in range(1, 13)]
    }


@api_router.post("/gaji/{gaji_id}/send-email")
async def send_gaji_email(gaji_id: str, background: BackgroundTasks, user: UserOut = Depends(require_finance)):
    g = await db.gaji.find_one({"id": gaji_id}, {"_id": 0})
    if not g:
        raise HTTPException(status_code=404, detail="Slip tidak ditemukan")
    emp = await db.employees.find_one({"id": g["pegawai_id"]}, {"_id": 0})
    to_email = await _resolve_emp_email(emp) if emp else ""
    if not emp or not to_email:
        raise HTTPException(status_code=400, detail="Pegawai tidak memiliki alamat email (di Data Pegawai maupun Akun Pengguna)")
    if not await _email_configured():
        raise HTTPException(status_code=503, detail="Email belum dikonfigurasi. Atur SMTP di Master Data -> Pengaturan Sistem atau EMERGENT_EMAIL_KEY.")
    background.add_task(_send_slip_email, emp, g, to_email)
    return {"queued": True, "to": to_email}


@api_router.post("/gaji/send-bulk-email")
async def send_bulk_gaji_email(body: dict, background: BackgroundTasks, user: UserOut = Depends(require_finance)):
    if not await _email_configured():
        raise HTTPException(status_code=503, detail="Email belum dikonfigurasi. Atur SMTP di Master Data -> Pengaturan Sistem.")
    q: dict = {"status": "approved"}
    ids = body.get("ids") or []
    if ids:
        q["id"] = {"$in": ids}
    else:
        if body.get("bulan"):
            q["bulan"] = int(body["bulan"])
        if body.get("tahun"):
            q["tahun"] = int(body["tahun"])
        j = (body.get("jenis") or "").strip()
        if j == "bulanan":
            q["$or"] = [{"jenis": "bulanan"}, {"jenis": {"$exists": False}}]
        elif j in ("thr", "bonus"):
            q["jenis"] = j
    docs = await db.gaji.find(q, {"_id": 0}).to_list(5000)
    queued, no_email = 0, 0
    for g in docs:
        emp = await db.employees.find_one({"id": g["pegawai_id"]}, {"_id": 0})
        to_email = await _resolve_emp_email(emp) if emp else ""
        if emp and to_email:
            background.add_task(_send_slip_email, emp, g, to_email)
            queued += 1
        else:
            no_email += 1
    return {"queued": queued, "no_email": no_email, "total": len(docs)}


@api_router.post("/gaji/bulk")
async def bulk_gaji(body: dict, background: BackgroundTasks, user: UserOut = Depends(require_finance)):
    """Generate slips for all employees for a given period."""
    bulan = int(body.get("bulan", 0))
    tahun = int(body.get("tahun", 0))
    if not (1 <= bulan <= 12) or tahun < 2000:
        raise HTTPException(status_code=400, detail="Bulan/Tahun tidak valid")
    template = body.get("template") or {}
    auto_pph21 = bool(body.get("auto_pph21", True))
    use_defaults = bool(body.get("use_jabatan_defaults", False))
    per = await _get_payroll_period(bulan, tahun)
    p_awal = body.get("periode_awal") or per["tanggal_mulai"]
    p_akhir = body.get("periode_akhir") or per["tanggal_selesai"]

    emps = await db.employees.find({}, {"_id": 0}).to_list(5000)
    created, skipped = 0, 0
    for emp in emps:
        if emp.get("status_aktif") == "resign":
            skipped += 1
            continue
        exists = await db.gaji.find_one({
            "pegawai_id": emp["id"], "bulan": bulan, "tahun": tahun,
            "$or": [{"jenis": "bulanan"}, {"jenis": {"$exists": False}}],
        })
        if exists:
            skipped += 1
            continue
        # Priority 1: Slip bulan sebelumnya atau template pegawai
        tpl = dict(emp.get("gaji_template") or {})
        prev = await _find_prev_monthly_gaji(emp["id"], bulan, tahun)
        is_fl_bulk = _is_freelance(emp.get("status_kepegawaian"))
        src = prev if (prev and (prev.get("gaji_pokok") or prev.get("tarif_jam") or prev.get("tunjangan_tetap") or prev.get("transport_harian") or prev.get("pendapatan_lain"))) else tpl
        th = 0.0 if is_fl_bulk else float(src.get("transport_harian", 0) or 0)
        tj = 0.0 if is_fl_bulk else float(src.get("tarif_jam", 0) or 0)
        kh = await _kehadiran(emp["id"], bulan, tahun, p_awal, p_akhir)
        rincian_bulk = _normalize_rincian_mengajar(src.get("rincian_mengajar") or tpl.get("rincian_mengajar"), fallback_th=th) if _label_pokok(emp.get("status_kepegawaian")) == TATAP_MUKA else []
        eff_jam_bulk = round(sum(rm["jam_mengajar"] for rm in rincian_bulk), 2) if rincian_bulk else (kh["jam_mengajar"] if kh["jam_mengajar"] > 0 else float(src.get("jam_mengajar") or tpl.get("jam_mengajar") or 0))
        eff_hari_bulk = 0.0 if is_fl_bulk else (round(sum(rm["hari_hadir"] for rm in rincian_bulk), 2) if (rincian_bulk and any(rm["hari_hadir"] > 0 for rm in rincian_bulk)) else kh["hari_hadir"])
        eff_trans_bulk = 0.0 if is_fl_bulk else (round(sum(rm["jumlah_transport"] for rm in rincian_bulk), 2) if (rincian_bulk and any(rm["hari_hadir"] > 0 for rm in rincian_bulk)) else (kh["hari_hadir"] * th))
        t_jab, t_kes, t_kel, t_tkj, t_tky = 0.0, 0.0, 0.0, 0.0, 0.0
        if src and (src.get("gaji_pokok") or tj or rincian_bulk or src.get("tunjangan_tetap") or src.get("transport_harian") or src.get("pendapatan_lain")):
            _sync_tunjangan_tetap(src)
            if is_fl_bulk:
                pokok = 0.0
            elif _label_pokok(emp.get("status_kepegawaian")) == TATAP_MUKA:
                pokok = round(sum(rm["jumlah"] for rm in rincian_bulk), 2) if rincian_bulk else eff_jam_bulk * tj
            else:
                pokok = float(src.get("gaji_pokok", 0) or 0)
            t_jab = float(src.get("tunjangan_jabatan", 0) or 0)
            t_kes = float(src.get("tunjangan_kesehatan", 0) or 0)
            t_kel = float(src.get("tunjangan_keluarga", 0) or 0)
            t_tkj = float(src.get("tkj", 0) or 0)
            t_tky = float(src.get("tky", 0) or 0)
            tetap = float(src.get("tunjangan_tetap", 0) or 0)
            pendapatan_lain = [dict(k) for k in (tpl.get("pendapatan_lain") or [])]
            potongan_arr = [dict(k) for k in (tpl.get("potongan") or [])]
            gross = pokok + tetap + eff_trans_bulk + sum(float(k.get("jumlah", 0) or 0) for k in pendapatan_lain)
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
            t_jab = round(pokok * 0.20)
            tetap = t_jab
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
            pokok = float(template.get("gaji_pokok", 0) or 0)
            t_jab = float(template.get("tunjangan_jabatan", 0) or 0)
            t_kes = float(template.get("tunjangan_kesehatan", 0) or 0)
            t_kel = float(template.get("tunjangan_keluarga", 0) or 0)
            t_tkj = float(template.get("tkj", 0) or 0)
            t_tky = float(template.get("tky", 0) or 0)
            b_sum = t_jab + t_kes + t_kel + t_tkj + t_tky
            tetap = round(b_sum, 2) if b_sum > 0 else float(template.get("tunjangan_tetap", 0) or 0)
            trans = 0 if th else float(template.get("tunjangan_transport", 0) or 0)
            bpjs = float(template.get("potongan_bpjs", 0) or 0)
            pot_lain = float(template.get("potongan_lainnya", 0) or 0)
            gross = pokok + tetap + trans
            pph = compute_pph21_monthly(gross) if auto_pph21 else float(template.get("potongan_pajak", 0) or 0)
            pendapatan_lain = [{"nama": "Tunjangan Transport", "jumlah": trans}] if trans else []
            potongan_arr = []
            if bpjs: potongan_arr.append({"nama": "BPJS", "jumlah": bpjs})
            if pph: potongan_arr.append({"nama": "PPh21", "jumlah": pph})
            if pot_lain: potongan_arr.append({"nama": "Potongan Lainnya", "jumlah": pot_lain})
        doc = {
            "id": str(uuid.uuid4()),
            "pegawai_id": emp["id"],
            "bulan": bulan, "tahun": tahun,
            "jenis": "bulanan", "judul_khusus": "",
            "periode_awal": p_awal, "periode_akhir": p_akhir,
            "gaji_pokok": pokok, "tunjangan_tetap": tetap,
            "tunjangan_jabatan": t_jab, "tunjangan_kesehatan": t_kes,
            "tunjangan_keluarga": t_kel, "tkj": t_tkj, "tky": t_tky,
            "transport_harian": th, "tarif_jam": tj, "jam_mengajar": eff_jam_bulk, "hari_hadir": eff_hari_bulk,
            "rincian_mengajar": rincian_bulk,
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
            "periode_awal": p_awal, "periode_akhir": p_akhir,
            "email_queued": False, "note": "Slip berstatus DRAFT. Perlu approval sebelum email dikirim.",
            "kabid_notified": await _notify_kabid_pending_batch(bulan, tahun, created, background)}


def _calc_months_service(tanggal_masuk: str, ref_date_str: str) -> float:
    from datetime import date as _date
    try:
        d1 = _date.fromisoformat(str(tanggal_masuk)[:10])
        d2 = _date.fromisoformat(str(ref_date_str)[:10])
        months = (d2.year - d1.year) * 12 + (d2.month - d1.month) + ((d2.day - d1.day) / 30.0)
        return max(0.0, months)
    except Exception:
        return 12.0


@api_router.post("/gaji/bulk-bonus")
async def bulk_bonus(body: dict, background: BackgroundTasks, user: UserOut = Depends(require_finance)):
    """Generate THR atau Bonus non-gaji bulanan secara massal."""
    bulan = int(body.get("bulan", 0) or 0)
    tahun = int(body.get("tahun", 0) or 0)
    if not (1 <= bulan <= 12) or tahun < 2000:
        raise HTTPException(status_code=400, detail="Bulan/Tahun tidak valid")
    jenis = (body.get("jenis") or "thr").strip().lower()
    if jenis not in ("thr", "bonus"):
        raise HTTPException(status_code=400, detail="Jenis harus 'thr' atau 'bonus'")
    judul_khusus = (body.get("judul_khusus") or ("THR Keagamaan" if jenis == "thr" else "Bonus Kinerja")).strip()
    formula = (body.get("formula") or "pokok_tetap").strip()  # pokok | pokok_tetap | nominal
    multiplier = float(body.get("multiplier", 1.0) or 1.0)
    nominal_flat = float(body.get("nominal", 0) or 0)
    prorata = bool(body.get("prorata_masa_kerja", jenis == "thr"))
    ref_date = str(body.get("tanggal_patokan") or f"{tahun}-{bulan:02d}-{calendar.monthrange(tahun, bulan)[1]:02d}").strip()
    unit_filter = (body.get("unit") or "").strip()
    catatan_base = (body.get("catatan") or "").strip()
    extra_lain = [{"nama": k.get("nama", ""), "jumlah": float(k.get("jumlah", 0) or 0)}
                  for k in (body.get("pendapatan_lain") or []) if k.get("nama")]
    extra_pot = [{"nama": k.get("nama", ""), "jumlah": float(k.get("jumlah", 0) or 0)}
                 for k in (body.get("potongan") or []) if k.get("nama")]

    emp_q = {}
    if unit_filter:
        emp_q["unit"] = unit_filter
    emps = await db.employees.find(emp_q, {"_id": 0}).to_list(5000)
    created, skipped = 0, 0
    for emp in emps:
        if emp.get("status_aktif") == "resign":
            skipped += 1
            continue
        exists = await db.gaji.find_one({
            "pegawai_id": emp["id"], "bulan": bulan, "tahun": tahun,
            "jenis": jenis, "judul_khusus": judul_khusus,
        })
        if exists:
            skipped += 1
            continue
        tpl = emp.get("gaji_template") or {}
        base_pokok = float(tpl.get("gaji_pokok", 0) or 0)
        base_tetap = float(tpl.get("tunjangan_tetap", 0) or 0)
        if base_pokok == 0:
            j = (emp.get("jabatan") or "").lower()
            if "kepala sekolah" in j and "wakil" not in j:
                base_pokok = 8_000_000
            elif "wakil" in j:
                base_pokok = 6_500_000
            elif "guru" in j:
                base_pokok = 5_000_000
            elif "pustakawan" in j or "staf" in j or "tata usaha" in j:
                base_pokok = 3_500_000
            else:
                base_pokok = 4_000_000

        if formula == "nominal":
            amount = nominal_flat * multiplier
        elif formula == "pokok":
            amount = base_pokok * multiplier
        else:  # pokok_tetap
            amount = (base_pokok + base_tetap) * multiplier

        factor = 1.0
        prorata_note = ""
        if prorata and emp.get("tanggal_masuk"):
            mos = _calc_months_service(emp["tanggal_masuk"], ref_date)
            if mos < 1.0:
                factor = 0.0
                prorata_note = f"Masa kerja {mos:.1f} bln (< 1 bln)"
            elif mos < 12.0:
                mos_int = max(1, int(round(mos)))
                factor = min(1.0, mos_int / 12.0)
                prorata_note = f"Pro-rata {mos_int}/12 bln"

        final_amount = round(amount * factor, 2)
        if final_amount <= 0 and not extra_lain:
            skipped += 1
            continue

        note_parts = [p for p in [catatan_base, prorata_note] if p]
        doc = {
            "id": str(uuid.uuid4()),
            "pegawai_id": emp["id"],
            "bulan": bulan, "tahun": tahun,
            "jenis": jenis,
            "judul_khusus": judul_khusus,
            "label_pokok": judul_khusus,
            "periode_awal": "", "periode_akhir": "",
            "gaji_pokok": final_amount,
            "tunjangan_tetap": 0,
            "transport_harian": 0, "tarif_jam": 0,
            "pendapatan_lain": [dict(x) for x in extra_lain],
            "potongan": [dict(x) for x in extra_pot],
            "catatan": " • ".join(note_parts),
            "status": "draft",
            "created_at": datetime.now(timezone.utc).isoformat(),
            "created_by": user.user_id,
        }
        _compute_totals(doc)
        await db.gaji.insert_one(doc)
        created += 1

    return {
        "created": created, "skipped": skipped, "total_pegawai": len(emps),
        "jenis": jenis, "judul_khusus": judul_khusus,
        "note": f"Slip {judul_khusus} berstatus DRAFT. Perlu approval sebelum email dikirim.",
        "kabid_notified": await _notify_kabid_pending_batch(bulan, tahun, created, background, label=judul_khusus),
    }


async def _notify_kabid_pending_batch(bulan: int, tahun: int, created: int, background: BackgroundTasks, label: Optional[str] = None) -> bool:
    """Send email to Kabid SDM when a new batch of drafts is created."""
    if not await _email_configured() or created == 0:
        return False
    kabids = await db.users.find({"role": "kabid_sdm"}, {"_id": 0}).to_list(200)
    if not kabids:
        return False
    s = await db.settings.find_one({"_id": "app"}) or {}
    inst_name = s.get("institution_name") or EMAIL_FROM_NAME
    kind_txt = label or "Slip Gaji"
    subject = f"[{inst_name}] {created} {kind_txt} {BULAN_ID[bulan-1]} {tahun} Menunggu Persetujuan Anda"
    html = f'''<table role="presentation" width="100%" style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#F4F4F5">
<tr><td style="padding:24px">
  <table role="presentation" width="100%" style="background:#fff;border:1px solid #E4E4E7">
    <tr><td style="padding:24px;border-bottom:2px solid #047857">
      <p style="margin:0;font-size:11px;letter-spacing:2px;color:#64748B;text-transform:uppercase">Notifikasi Approval</p>
      <h1 style="margin:4px 0 0;font-size:22px;color:#0F172A">Slip Gaji Menunggu Persetujuan</h1>
    </td></tr>
    <tr><td style="padding:24px">
      <p style="margin:0 0 12px;color:#0F172A">Halo Kabid SDM,</p>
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
async def import_employees(file: UploadFile = File(...), user: UserOut = Depends(require_employee_editor)):
    """Import employees from CSV. Required columns: nip, nama, gender, jabatan, unit.
    Optional: tempat_lahir, tanggal_lahir, agama, alamat, no_hp, email,
              status_pernikahan, status_kepegawaian, tanggal_masuk, tanggal_pengangkatan_pty"""
    raw = (await file.read()).decode("utf-8-sig", errors="ignore")
    reader = csv.DictReader(io.StringIO(raw))
    imported, skipped, errors = 0, 0, []
    for i, row in enumerate(reader, start=2):  # header is row 1
        nip = (row.get("nip") or "").strip()
        nama = (row.get("nama") or "").strip()
        gender = (row.get("gender") or "L").strip().upper()[:1]
        jabatan = (row.get("jabatan") or "").strip()
        unit = (row.get("unit") or "").strip()
        if user.employee_scope == "unit":
            if not unit:
                unit = (user.unit or "").strip()
            elif unit != (user.unit or "").strip():
                errors.append(f"Baris {i}: Unit '{unit}' bukan unit Anda ({user.unit})")
                continue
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
            tanggal_masuk=(row.get("tanggal_masuk") or row.get("tanggal_awal_masuk_kerja") or "").strip(),
            tanggal_pengangkatan_pty=(row.get("tanggal_pengangkatan_pty") or "").strip(),
        )
        await db.employees.insert_one(emp.model_dump())
        imported += 1
    return {"imported": imported, "skipped": skipped, "errors": errors[:20]}


@api_router.get("/employees-csv-template")
async def import_template(user: UserOut = Depends(require_employee_editor)):
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["nip", "nama", "gender", "tempat_lahir", "tanggal_lahir", "agama",
                 "alamat", "no_hp", "email", "status_pernikahan",
                 "jabatan", "unit", "status_kepegawaian", "tanggal_masuk", "tanggal_pengangkatan_pty"])
    w.writerow(["199001010001", "Contoh Guru", "L", "Jakarta", "1990-01-01", "Islam",
                 "Jl. Contoh No. 1", "081200000000", "contoh@sekolah.id", "Menikah",
                 "Guru Matematika", "MIPA", "PTY", "2015-07-01", "2018-07-01"])
    out.seek(0)
    return StreamingResponse(iter([out.getvalue()]), media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=template_pegawai.csv"})


# ---------- PPh21 helper endpoint ----------
@api_router.post("/gaji/compute-pph21")
async def api_compute_pph21(body: dict, user: UserOut = Depends(require_finance)):
    b_sum = sum(float(body.get(k, 0) or 0) for k, _ in TETAP_BREAKDOWN_FIELDS)
    tetap = b_sum if b_sum > 0 else float(body.get("tunjangan_tetap", 0) or 0)
    gross = float(body.get("gaji_pokok", 0) or 0) + tetap + float(body.get("tunjangan_lainnya", 0) or 0)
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
    await db.activity_logs.create_index([("timestamp", -1)])
    await db.activity_logs.create_index([("user_id", 1), ("timestamp", -1)])
    await db.upa_groups.create_index([("kode_upa", 1)], unique=True)
    await db.upa_groups.create_index([("pembina_ids", 1)])
    await db.upa_groups.create_index([("anggota_ids", 1)])
    await db.upa_sessions.create_index([("upa_id", 1), ("tanggal", -1)])
    await seed_initial_admin()
    await seed_demo_accounts()
    if not await db.jabatans.find_one({"nama": "Staff TU Unit"}):
        await db.jabatans.insert_one({
            "id": str(uuid.uuid4()),
            "nama": "Staff TU Unit",
            "keterangan": "Akses dan edit data pegawai khusus unit tugasnya",
            "created_at": datetime.now(timezone.utc).isoformat(),
        })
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
            "payroll_cutoff_mode": "prev_to_curr",
            "payroll_cutoff_start_day": 21,
            "payroll_cutoff_end_day": 20,
            "payroll_cutoff_migrated_v2": True,
        })
    else:
        st_updates = {}
        if app_st.get("institution_name") == "HRMS Institusi" or app_st.get("brand_color") == "#002FA7":
            st_updates["institution_name"] = DEFAULT_INSTITUTION_NAME
            st_updates["brand_color"] = DEFAULT_BRAND_COLOR
        if not app_st.get("payroll_cutoff_migrated_v2"):
            if app_st.get("payroll_cutoff_mode") in (None, "", "curr_to_next"):
                st_updates["payroll_cutoff_mode"] = "prev_to_curr"
            st_updates["payroll_cutoff_migrated_v2"] = True
        if st_updates:
            await db.settings.update_one({"_id": "app"}, {"$set": st_updates})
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


async def _collect_announcement_emails() -> list[str]:
    emails = []
    seen = set()
    async for emp in db.employees.find({"status_aktif": {"$ne": "resign"}}, {"_id": 0, "id": 1, "email": 1}):
        e = (emp.get("email") or "").strip().lower()
        if e and "@" in e and e not in seen:
            seen.add(e)
            emails.append(e)
    async for u in db.users.find({}, {"_id": 0, "email": 1}):
        e = (u.get("email") or "").strip().lower()
        if e and "@" in e and e not in seen:
            seen.add(e)
            emails.append(e)
    return emails


def _announcement_email_html(inst_name: str, title: str, message: str, author_name: str) -> str:
    return (
        f'<table role="presentation" width="100%" style="font-family:Arial,sans-serif;max-width:640px;margin:0 auto;background:#F4F4F5">'
        f'<tr><td style="padding:24px"><table role="presentation" width="100%" style="background:#fff;border:1px solid #E4E4E7">'
        f'<tr><td style="padding:24px;border-bottom:2px solid #047857">'
        f'<p style="margin:0;font-size:11px;letter-spacing:2px;color:#64748B;text-transform:uppercase">Pengumuman {escape(inst_name)}</p>'
        f'<h1 style="margin:8px 0 0;font-size:22px;color:#0F172A">{escape(title)}</h1></td></tr>'
        f'<tr><td style="padding:24px;color:#334155;line-height:1.7;white-space:pre-wrap">{escape(message)}</td></tr>'
        f'<tr><td style="padding:16px 24px;border-top:1px solid #E4E4E7;font-size:12px;color:#94A3B8">Dari {escape(author_name)}. Login ke aplikasi untuk detail.</td></tr>'
        f'</table></td></tr></table>'
    )


@api_router.post("/announcements")
async def create_announcement(body: dict, background: BackgroundTasks, user: UserOut = Depends(require_admin)):
    title = (body.get("title") or "").strip()
    message = (body.get("message") or "").strip()
    if not title or not message:
        raise HTTPException(status_code=400, detail="Judul & pesan wajib diisi")
    want_email = bool(body.get("send_email", False))
    can_email = await _email_configured() if want_email else False
    recipients = await _collect_announcement_emails() if (want_email and can_email) else []
    doc = {
        "id": str(uuid.uuid4()),
        "title": title, "message": message,
        "level": body.get("level", "info"),  # info / warning / success
        "send_email": want_email,
        "email_queued": bool(recipients),
        "email_recipients_count": len(recipients),
        "expires_at": body.get("expires_at", ""),
        "created_at": datetime.now(timezone.utc).isoformat(),
        "created_by": user.user_id,
        "author_name": user.name,
    }
    await db.announcements.insert_one(doc)
    doc.pop("_id", None)
    if recipients:
        s = await db.settings.find_one({"_id": "app"}) or {}
        inst_name = s.get("institution_name") or EMAIL_FROM_NAME
        html = _announcement_email_html(inst_name, title, message, user.name)
        for em in recipients:
            background.add_task(send_email, to=em, subject=f"[Pengumuman] {title}", html=html)
    return doc


@api_router.post("/announcements/{ann_id}/send-email")
async def resend_announcement_email(ann_id: str, background: BackgroundTasks, user: UserOut = Depends(require_admin)):
    ann = await db.announcements.find_one({"id": ann_id}, {"_id": 0})
    if not ann:
        raise HTTPException(status_code=404, detail="Pengumuman tidak ditemukan")
    if not await _email_configured():
        raise HTTPException(status_code=503, detail="Email belum dikonfigurasi. Atur SMTP di Master Data -> Pengaturan Sistem.")
    recipients = await _collect_announcement_emails()
    if not recipients:
        raise HTTPException(status_code=400, detail="Tidak ada alamat email pegawai/pengguna yang ditemukan")
    s = await db.settings.find_one({"_id": "app"}) or {}
    inst_name = s.get("institution_name") or EMAIL_FROM_NAME
    html = _announcement_email_html(inst_name, ann.get("title", ""), ann.get("message", ""), ann.get("author_name") or user.name)
    for em in recipients:
        background.add_task(send_email, to=em, subject=f"[Pengumuman] {ann.get('title', '')}", html=html)
    await db.announcements.update_one(
        {"id": ann_id},
        {"$set": {"send_email": True, "email_queued": True, "email_recipients_count": len(recipients)}},
    )
    return {"ok": True, "queued": len(recipients)}


@api_router.delete("/announcements/{ann_id}")
async def delete_announcement(ann_id: str, user: UserOut = Depends(require_admin)):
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


def _is_guru_default_non_cuti(jabatan: str) -> bool:
    j = (jabatan or "").strip().lower()
    if not j:
        return False
    if "kepala" in j or "wakil" in j:
        return False
    return any(k in j for k in ("guru", "pendidik", "pengajar", "ustadz", "wali kelas"))


async def _emp_cuti_eligibility(emp: dict) -> dict:
    jab = (emp.get("jabatan") or "").strip()
    override = emp.get("berhak_cuti_tahunan")
    if override is True:
        return {"berhak_cuti_tahunan": True, "reason": "Hak Cuti Tahunan diaktifkan khusus pada data pegawai"}
    if override is False:
        return {"berhak_cuti_tahunan": False, "reason": f"Pegawai ({jab or '-'}) mengikuti Libur Semester & Kenaikan Kelas (tanpa hak Cuti Tahunan)"}

    st = await db.settings.find_one({"_id": "app"}) or {}
    policy = st.get("cuti_tahunan_policy") or "jabatan_tertentu"
    if policy == "semua":
        return {"berhak_cuti_tahunan": True, "reason": "Semua pegawai mendapat Cuti Tahunan"}

    configured = bool(st.get("cuti_tahunan_policy_configured", False))
    allowed_jabs = st.get("jabatan_cuti_tahunan") or []
    if configured or allowed_jabs:
        allowed_set = {str(x).strip().lower() for x in allowed_jabs if str(x).strip()}
        eligible = jab.lower() in allowed_set
        return {
            "berhak_cuti_tahunan": eligible,
            "reason": "Hak Cuti Tahunan aktif sesuai jabatan" if eligible else f"Jabatan {jab or '-'} tidak memiliki hak Cuti Tahunan (mengikuti Libur Semester / Kenaikan Kelas)",
        }

    # Default initial behavior before Admin saves explicit checklist: Guru mengikuti libur semester
    eligible = not _is_guru_default_non_cuti(jab)
    return {
        "berhak_cuti_tahunan": eligible,
        "reason": "Hak Cuti Tahunan aktif" if eligible else f"Jabatan {jab} tidak memiliki hak Cuti Tahunan karena mendapat libur saat Libur Semester / Kenaikan Kelas",
    }


async def _get_holiday_map(start_str: str, end_str: str) -> dict[str, str]:
    """Return {YYYY-MM-DD: title} for holidays in Academic/Google Calendar."""
    q = {
        "category": {"$in": ["libur_nasional", "libur_akademik", "libur_semester"]},
        "start_date": {"$lte": end_str},
        "end_date": {"$gte": start_str},
    }
    docs = await db.calendar_events.find(q, {"_id": 0, "title": 1, "start_date": 1, "end_date": 1}).to_list(1000)
    out: dict[str, str] = {}
    for ev in docs:
        try:
            s_d = datetime.fromisoformat(str(ev["start_date"])[:10]).date()
            e_d = datetime.fromisoformat(str(ev["end_date"])[:10]).date()
        except Exception:
            continue
        cur = max(s_d, datetime.fromisoformat(start_str).date())
        lim = min(e_d, datetime.fromisoformat(end_str).date())
        while cur <= lim:
            out.setdefault(cur.isoformat(), ev.get("title") or "Hari Libur")
            cur += timedelta(days=1)
    return out


async def _count_leave_days_detail(d1, d2) -> dict:
    hmap = await _get_holiday_map(d1.isoformat(), d2.isoformat())
    total_cal = (d2 - d1).days + 1
    working = 0
    excluded_sundays = 0
    excluded_holidays = []
    cur = d1
    while cur <= d2:
        iso = cur.isoformat()
        if cur.weekday() == 6:
            excluded_sundays += 1
        elif iso in hmap:
            excluded_holidays.append({"date": iso, "title": hmap[iso]})
        else:
            working += 1
        cur += timedelta(days=1)
    return {
        "jumlah_hari": working,
        "calendar_days": total_cal,
        "excluded_sundays": excluded_sundays,
        "excluded_holidays": excluded_holidays,
    }


@api_router.get("/cuti/count-days")
async def cuti_count_days(tanggal_mulai: str, tanggal_selesai: str, user: UserOut = Depends(current_user)):
    try:
        d1 = datetime.fromisoformat(tanggal_mulai[:10]).date()
        d2 = datetime.fromisoformat(tanggal_selesai[:10]).date()
    except Exception:
        raise HTTPException(status_code=400, detail="Format tanggal tidak valid")
    if d2 < d1:
        raise HTTPException(status_code=400, detail="Tanggal selesai harus setelah tanggal mulai")
    return await _count_leave_days_detail(d1, d2)


@api_router.get("/cuti/policy")
async def get_cuti_policy(user: UserOut = Depends(current_user)):
    st = await db.settings.find_one({"_id": "app"}) or {}
    jabs = [j["nama"] for j in await db.jabatans.find({}, {"_id": 0, "nama": 1}).sort("nama", 1).to_list(500)]
    configured = bool(st.get("cuti_tahunan_policy_configured", False))
    saved_list = st.get("jabatan_cuti_tahunan") or []
    effective_list = saved_list if (configured or saved_list) else [j for j in jabs if not _is_guru_default_non_cuti(j)]
    return {
        "policy": st.get("cuti_tahunan_policy") or "jabatan_tertentu",
        "jabatan_cuti_tahunan": effective_list,
        "configured": configured,
        "jabatans": jabs,
    }


@api_router.put("/cuti/policy")
async def put_cuti_policy(body: dict, user: UserOut = Depends(require_admin)):
    policy = (body.get("policy") or "jabatan_tertentu").strip()
    if policy not in ("jabatan_tertentu", "semua"):
        raise HTTPException(status_code=400, detail="Kebijakan cuti tidak valid")
    jabs = [str(x).strip() for x in (body.get("jabatan_cuti_tahunan") or []) if str(x).strip()]
    await db.settings.update_one(
        {"_id": "app"},
        {"$set": {
            "cuti_tahunan_policy": policy,
            "jabatan_cuti_tahunan": jabs,
            "cuti_tahunan_policy_configured": True,
        }},
        upsert=True,
    )
    return await get_cuti_policy(user)


@api_router.get("/cuti")
async def list_cuti(pegawai_id: Optional[str] = None, status: Optional[str] = None,
                     user: UserOut = Depends(current_user)):
    q: dict = {}
    if user.role == "pegawai":
        q["pegawai_id"] = user.employee_id
    elif user.role in (*HR_ROLES, "viewer"):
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


CUTI_DISABLED_MSG = "Fitur pengajuan, persetujuan, dan pembatalan Cuti & Izin dinonaktifkan sementara hingga proses migrasi saldo cuti selesai."

@api_router.post("/cuti")
async def create_cuti(body: dict, background: BackgroundTasks, user: UserOut = Depends(current_user)):
    if user.role not in ("admin", "kabid_sdm"):
        raise HTTPException(status_code=503, detail=CUTI_DISABLED_MSG)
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
        d1 = datetime.fromisoformat(body.get("tanggal_mulai", "")[:10]).date()
        d2 = datetime.fromisoformat(body.get("tanggal_selesai", "")[:10]).date()
    except ValueError:
        raise HTTPException(status_code=400, detail="Tanggal tidak valid")
    if d2 < d1:
        raise HTTPException(status_code=400, detail="Tanggal selesai harus setelah tanggal mulai")

    day_detail = await _count_leave_days_detail(d1, d2)
    jumlah_hari = day_detail["jumlah_hari"]
    if jumlah_hari <= 0:
        raise HTTPException(status_code=400, detail="Rentang tanggal yang dipilih seluruhnya jatuh pada hari Minggu / hari libur kalender")

    if jenis == "Cuti Tahunan":
        elig = await _emp_cuti_eligibility(emp)
        if not elig["berhak_cuti_tahunan"]:
            raise HTTPException(status_code=400, detail=elig["reason"])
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
        "tanggal_mulai": d1.isoformat(),
        "tanggal_selesai": d2.isoformat(),
        "jumlah_hari": jumlah_hari,
        "excluded_holidays": day_detail["excluded_holidays"],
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
    elig = await _emp_cuti_eligibility(emp)
    kuota = int(emp.get("kuota_cuti_tahunan", 12) or 12) if elig["berhak_cuti_tahunan"] else 0
    used = await _cuti_used_days(emp_id, tahun, "Cuti Tahunan") if elig["berhak_cuti_tahunan"] else 0
    libur_sem = await db.calendar_events.find(
        {"category": "libur_semester", "end_date": {"$gte": f"{tahun}-01-01"}},
        {"_id": 0, "id": 1, "title": 1, "start_date": 1, "end_date": 1},
    ).sort("start_date", 1).to_list(20)
    return {
        "tahun": tahun,
        "jabatan": emp.get("jabatan", ""),
        "berhak_cuti_tahunan": elig["berhak_cuti_tahunan"],
        "alasan_cuti": elig["reason"],
        "kuota": kuota,
        "terpakai": used,
        "sisa": max(0, kuota - used),
        "libur_semester": libur_sem,
    }


# ---------- Cuti Email Notifications ----------
async def _notify_cuti(action: str, cuti: dict, emp: dict):
    if not await _email_configured(): return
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
    if user.role not in ("admin", "kabid_sdm"):
        raise HTTPException(status_code=503, detail=CUTI_DISABLED_MSG)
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
    if user.role not in ("admin", "kabid_sdm"):
        raise HTTPException(status_code=503, detail=CUTI_DISABLED_MSG)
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
async def export_kehadiran(tahun: Optional[int] = None, user: UserOut = Depends(require_admin_or_viewer)):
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
        elig = await _emp_cuti_eligibility(e)
        kuota = int(e.get("kuota_cuti_tahunan", 12) or 12) if elig["berhak_cuti_tahunan"] else "Libur Semester"
        sisa = max(0, kuota - row.get("Cuti Tahunan", 0)) if isinstance(kuota, int) else "-"
        per_jenis = [row.get(j, 0) for j in CUTI_JENIS]
        h = hadir.get(e["id"], [0, 0])
        ws.append([i, e.get("nip"), e.get("nama"), e.get("unit"), e.get("jabatan"), h[0], h[1], *per_jenis,
                   sum(per_jenis), kuota, sisa])
    for col, w in zip("ABCDEFGHIJKLMNO", [5, 22, 26, 16, 24, 11, 15, 13, 11, 11, 20, 12, 18, 18, 11]):
        ws.column_dimensions[col].width = w
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                             headers={"Content-Disposition": f"attachment; filename=rekap_kehadiran_{tahun}.xlsx"})


@api_router.get("/cuti/pending-count")
async def cuti_pending_count(user: UserOut = Depends(current_user)):
    subs = []
    has_tier2 = None
    atasan = 0
    if user.employee_id:
        subs = await db.employees.find({"atasan_langsung": user.employee_id}, {"_id": 0, "id": 1}).to_list(1000)
        if subs and user.role in ("admin", "kabid_sdm"):
            atasan = await db.cuti.count_documents({"pegawai_id": {"$in": [s["id"] for s in subs]}, "status": "pending_atasan"})
        elif not subs:
            has_tier2 = await db.employees.find_one({"penilai_tier2": user.employee_id}, {"_id": 0, "id": 1})
    hr = await db.cuti.count_documents({"status": "pending_kabid"}) if user.role in ("admin", "kabid_sdm") else 0
    total = (atasan + hr) if user.role in ("admin", "kabid_sdm") else 0
    return {"count": total, "atasan": atasan if user.role in ("admin", "kabid_sdm") else 0, "hr": hr, "is_atasan": bool(subs or has_tier2)}


@api_router.get("/employees/{emp_id}/struktur")
async def employee_struktur(emp_id: str, user: UserOut = Depends(current_user)):
    emp = await db.employees.find_one({"id": emp_id}, {"_id": 0})
    if not emp:
        await _check_emp_view_access(user, emp_id, None)
        raise HTTPException(status_code=404, detail="Tidak ditemukan")
    await _check_emp_view_access(user, emp_id, emp)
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


async def _penilaian_visible_emp_ids(evaluator_emp_id: Optional[str]) -> tuple[list[str], list[str], list[str]]:
    """Return (direct_sub_ids, indirect_sub_ids_without_override, assigned_tier2_ids) for an evaluator."""
    if not evaluator_emp_id:
        return [], [], []
    direct = [e["id"] for e in await db.employees.find({"atasan_langsung": evaluator_emp_id}, {"_id": 0, "id": 1}).to_list(2000)]
    assigned = [e["id"] for e in await db.employees.find({"penilai_tier2": evaluator_emp_id}, {"_id": 0, "id": 1}).to_list(2000)]
    indirect = []
    if direct:
        indirect = [
            e["id"]
            for e in await db.employees.find(
                {
                    "atasan_langsung": {"$in": direct},
                    "$or": [{"penilai_tier2": {"$exists": False}}, {"penilai_tier2": ""}, {"penilai_tier2": None}],
                },
                {"_id": 0, "id": 1},
            ).to_list(2000)
        ]
    return direct, indirect, assigned


# ---------- Radar Penilaian ----------
@api_router.get("/employees/{emp_id}/penilaian/radar")
async def penilaian_radar(emp_id: str, periode: Optional[str] = None, user: UserOut = Depends(current_user)):
    if user.role != "kabid_sdm" and user.employee_id != emp_id:
        direct, indirect, assigned = await _penilaian_visible_emp_ids(user.employee_id)
        if emp_id not in (set(direct) | set(indirect) | set(assigned)):
            raise HTTPException(status_code=403, detail="Tidak berhak")
    q: dict = {"pegawai_id": emp_id}
    if periode: q["periode"] = periode
    is_self_view = user.role != "kabid_sdm" and user.employee_id == emp_id
    if is_self_view:
        q["$or"] = [{"approved": True}, {"status": {"$in": ["approved", "disetujui"]}}]
    p = await db.penilaian.find(q, {"_id": 0}).sort("created_at", -1).limit(1).to_list(1)
    if not p:
        if is_self_view:
            uq: dict = {"pegawai_id": emp_id}
            if periode: uq["periode"] = periode
            has_unapproved = await db.penilaian.find_one(uq, {"_id": 1})
            if has_unapproved:
                return {"available": False, "aspek": [], "awaiting_approval": True}
        return {"available": False, "aspek": [], "awaiting_approval": False}
    pen = p[0]
    merged: dict = {}
    for a in pen.get("aspek_atasan", []):
        merged.setdefault(a["nama"], {"nama": a["nama"], "kategori": a.get("kategori") or "umum", "atasan": 0, "atasan_tidak_langsung": 0, "kabid_disiplin": 0})
        merged[a["nama"]]["atasan"] = float(a.get("nilai", 0) or 0)
    for a in pen.get("aspek_atasan_tidak_langsung", []):
        merged.setdefault(a["nama"], {"nama": a["nama"], "kategori": a.get("kategori") or "umum", "atasan": 0, "atasan_tidak_langsung": 0, "kabid_disiplin": 0})
        merged[a["nama"]]["atasan_tidak_langsung"] = float(a.get("nilai", 0) or 0)
    dk = float(pen.get("nilai_disiplin_kabid") or 0)
    if dk > 0:
        matched_disc = False
        for nama, row in merged.items():
            if _is_disiplin(nama, row.get("kategori")):
                row["kabid_disiplin"] = dk
                matched_disc = True
        if not matched_disc:
            merged["Kedisiplinan & Kehadiran"] = {
                "nama": "Kedisiplinan & Kehadiran",
                "kategori": "umum",
                "atasan": 0,
                "atasan_tidak_langsung": 0,
                "kabid_disiplin": dk,
            }
    target = 7
    rows = list(merged.values())
    for r in rows:
        r["target"] = target
    below = [r["nama"] for r in rows
             if (r["atasan"] and r["atasan"] < target)
             or (r["atasan_tidak_langsung"] and r["atasan_tidak_langsung"] < target)
             or (r.get("kabid_disiplin") and r["kabid_disiplin"] < target)]
    yr = _penilaian_year_of(pen)
    keg_map = await _kegiatan_summary_by_year({yr})
    kinfo = _kegiatan_emp_info(emp_id, yr, keg_map)
    st_app = await db.settings.find_one({"_id": "app"}) or {}
    b_u, b_k = _penilaian_weights(st_app)
    b_t1, b_t2 = _penilaian_tier_weights(st_app)
    scores = _compute_penilaian_scores(pen, kinfo["nilai"], b_u, b_k, b_t1, b_t2)
    return {"available": True, "periode": pen.get("periode"), "rata_akhir": scores["rata_akhir"],
             "rata_umum": scores["rata_umum"], "rata_khusus": scores["rata_khusus"],
             "bobot_umum": scores["bobot_umum"], "bobot_khusus": scores["bobot_khusus"],
             "bobot_tier1": scores["bobot_tier1"], "bobot_tier2": scores["bobot_tier2"],
             "kegiatan_yayasan": kinfo,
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


def _triwulan_dates(triwulan: str, tahun: int) -> tuple[str, str]:
    """Hitung rentang tanggal Triwulan Tahun Pelajaran sekolah (Juli tahun awal s/d Juni tahun berikutnya)."""
    tw = (triwulan or "").strip().upper()
    if tw in ("TW1", "1", "Q1"):
        return f"{tahun}-07-01", f"{tahun}-09-30"
    if tw in ("TW2", "2", "Q2"):
        return f"{tahun}-10-01", f"{tahun}-12-31"
    if tw in ("TW3", "3", "Q3"):
        return f"{tahun + 1}-01-01", f"{tahun + 1}-03-31"
    if tw in ("TW4", "4", "Q4"):
        return f"{tahun + 1}-04-01", f"{tahun + 1}-06-30"
    return f"{tahun}-07-01", f"{tahun + 1}-06-30"


# ==================== PENILAIAN PEGAWAI ====================
@api_router.get("/penilaian/targets")
async def list_penilaian_targets(user: UserOut = Depends(current_user)):
    """Pegawai yang dapat dipilih pada Penilaian Baru & Penilai Tier 2."""
    proj = {"_id": 0, "id": 1, "nama": 1, "nip": 1, "jabatan": 1, "unit": 1, "atasan_langsung": 1, "penilai_tier2": 1, "status_aktif": 1}
    if user.role in ("kabid_sdm", "viewer"):
        docs = await db.employees.find({}, proj).sort("nama", 1).to_list(2000)
        for d in docs:
            d["is_direct"] = bool(user.employee_id and d.get("atasan_langsung") == user.employee_id)
            d["is_tier2"] = (user.role == "kabid_sdm")
        return docs
    if not user.employee_id:
        return []
    direct, indirect, assigned = await _penilaian_visible_emp_ids(user.employee_id)
    visible_ids = sorted(set(direct) | set(indirect) | set(assigned))
    if not visible_ids:
        return []
    direct_set = set(direct)
    tier2_set = set(indirect) | set(assigned)
    docs = await db.employees.find({"id": {"$in": visible_ids}}, proj).sort("nama", 1).to_list(2000)
    for d in docs:
        d["is_direct"] = d["id"] in direct_set
        d["is_tier2"] = d["id"] in tier2_set
    return docs


async def _locked_period_keys() -> set[tuple[int, str]]:
    docs = await db.penilaian_locks.find({"locked": True}, {"_id": 0, "tahun": 1, "triwulan": 1}).to_list(1000)
    return {(int(d.get("tahun") or 0), str(d.get("triwulan") or "CUSTOM").strip().upper()) for d in docs}


def _is_penilaian_locked(doc: dict, locked_periods: set[tuple[int, str]]) -> bool:
    if "locked" in doc and doc.get("locked") is not None:
        return bool(doc.get("locked"))
    yr = int(doc.get("tahun") or 0)
    tw = str(doc.get("triwulan") or "CUSTOM").strip().upper()
    return (yr, tw) in locked_periods


@api_router.get("/penilaian/locks")
async def list_penilaian_locks(user: UserOut = Depends(current_user)):
    docs = await db.penilaian_locks.find({"locked": True}, {"_id": 0}).sort([("tahun", -1), ("triwulan", 1)]).to_list(500)
    return docs


@api_router.post("/penilaian/locks")
async def set_penilaian_period_lock(body: dict, user: UserOut = Depends(require_superadmin)):
    """Kabid SDM locks or unlocks an entire appraisal period (tahun + triwulan)."""
    tahun = int(body.get("tahun") or 0)
    triwulan = str(body.get("triwulan") or "").strip().upper()
    if not tahun or triwulan not in ("TW1", "TW2", "TW3", "TW4", "CUSTOM"):
        raise HTTPException(status_code=400, detail="Tahun dan triwulan wajib valid (TW1–TW4 atau CUSTOM)")
    locked = bool(body.get("locked", True))
    now_iso = datetime.now(timezone.utc).isoformat()
    if locked:
        await db.penilaian_locks.update_one(
            {"tahun": tahun, "triwulan": triwulan},
            {"$set": {
                "tahun": tahun,
                "triwulan": triwulan,
                "locked": True,
                "locked_by": user.user_id,
                "locked_by_name": user.name,
                "locked_at": now_iso,
            }},
            upsert=True,
        )
    else:
        await db.penilaian_locks.delete_one({"tahun": tahun, "triwulan": triwulan})
    await db.penilaian.update_many(
        {"tahun": tahun, "triwulan": triwulan},
        {"$set": {
            "locked": locked,
            "locked_by_name": user.name if locked else "",
            "locked_at": now_iso if locked else "",
        }},
    )
    return {"ok": True, "tahun": tahun, "triwulan": triwulan, "locked": locked}


@api_router.put("/penilaian/{pid}/lock")
async def toggle_penilaian_row_lock(pid: str, body: dict, user: UserOut = Depends(require_superadmin)):
    """Kabid SDM locks or unlocks an individual penilaian record."""
    p = await db.penilaian.find_one({"id": pid}, {"_id": 0})
    if not p:
        raise HTTPException(status_code=404, detail="Penilaian tidak ditemukan")
    locked = bool(body.get("locked", True))
    now_iso = datetime.now(timezone.utc).isoformat()
    await db.penilaian.update_one(
        {"id": pid},
        {"$set": {
            "locked": locked,
            "locked_by_name": user.name if locked else "",
            "locked_at": now_iso if locked else "",
        }},
    )
    return {"ok": True, "id": pid, "locked": locked}


def _restore_pre_approve_status(p: dict) -> str:
    prev = str(p.get("pre_approve_status") or "").strip().lower()
    if prev and prev not in ("approved", "disetujui"):
        return prev
    has_t1 = bool(p.get("aspek_atasan"))
    has_t2 = bool(p.get("aspek_atasan_tidak_langsung"))
    if has_t1 and has_t2:
        return "selesai"
    if has_t1:
        return "penilaian_1_selesai"
    return "menunggu_tier_1"


@api_router.put("/penilaian/{pid}/approve")
async def approve_penilaian(pid: str, body: dict, user: UserOut = Depends(require_superadmin)):
    """Kabid SDM menyetujui (approve) atau membatalkan persetujuan penilaian agar dapat dilihat oleh pegawai ybs."""
    p = await db.penilaian.find_one({"id": pid}, {"_id": 0})
    if not p:
        raise HTTPException(status_code=404, detail="Penilaian tidak ditemukan")
    approved = bool(body.get("approved", True))
    now_iso = datetime.now(timezone.utc).isoformat()
    if approved:
        cur_status = str(p.get("status") or "").strip().lower()
        pre_status = p.get("pre_approve_status") if cur_status in ("approved", "disetujui") else (p.get("status") or _restore_pre_approve_status(p))
        updates = {
            "approved": True,
            "pre_approve_status": pre_status,
            "status": "approved",
            "approved_by": user.user_id,
            "approved_by_name": user.name,
            "approved_at": now_iso,
        }
    else:
        updates = {
            "approved": False,
            "status": _restore_pre_approve_status(p),
            "approved_by": "",
            "approved_by_name": "",
            "approved_at": "",
        }
    await db.penilaian.update_one({"id": pid}, {"$set": updates})
    return {"ok": True, "id": pid, "approved": approved, "status": updates["status"]}


@api_router.post("/penilaian/bulk-approve")
async def bulk_approve_penilaian(body: dict, user: UserOut = Depends(require_superadmin)):
    """Kabid SDM menyetujui banyak penilaian sekaligus (berdasarkan filter periode/tahun/triwulan atau daftar ID)."""
    approved = bool(body.get("approved", True))
    ids = [str(x).strip() for x in (body.get("ids") or []) if str(x).strip()]
    q: dict = {}
    if ids:
        q["id"] = {"$in": ids}
    else:
        if body.get("tahun"):
            q["tahun"] = int(body["tahun"])
        if body.get("triwulan") and str(body["triwulan"]).upper() != "ALL":
            q["triwulan"] = str(body["triwulan"]).strip().upper()
        if body.get("periode"):
            q["periode"] = str(body["periode"]).strip()
    docs = await db.penilaian.find(q, {"_id": 0}).to_list(2000)
    now_iso = datetime.now(timezone.utc).isoformat()
    updated = 0
    for p in docs:
        if approved:
            if _is_penilaian_approved(p):
                continue
            cur_status = str(p.get("status") or "").strip().lower()
            if body.get("only_selesai", True) and cur_status != "selesai":
                continue
            await db.penilaian.update_one(
                {"id": p["id"]},
                {"$set": {
                    "approved": True,
                    "pre_approve_status": p.get("status") or _restore_pre_approve_status(p),
                    "status": "approved",
                    "approved_by": user.user_id,
                    "approved_by_name": user.name,
                    "approved_at": now_iso,
                }},
            )
            updated += 1
        else:
            if not _is_penilaian_approved(p):
                continue
            await db.penilaian.update_one(
                {"id": p["id"]},
                {"$set": {
                    "approved": False,
                    "status": _restore_pre_approve_status(p),
                    "approved_by": "",
                    "approved_by_name": "",
                    "approved_at": "",
                }},
            )
            updated += 1
    return {"ok": True, "updated": updated, "approved": approved}


@api_router.get("/penilaian")
async def list_penilaian(pegawai_id: Optional[str] = None, periode: Optional[str] = None,
                         tahun: Optional[int] = None, triwulan: Optional[str] = None,
                         user: UserOut = Depends(current_user)):
    q = {}
    if user.role not in ("kabid_sdm", "viewer"):
        visible = {user.employee_id} if user.employee_id else set()
        if user.employee_id:
            direct, indirect, assigned = await _penilaian_visible_emp_ids(user.employee_id)
            visible |= set(direct) | set(indirect) | set(assigned)
        if pegawai_id:
            q["pegawai_id"] = pegawai_id if pegawai_id in visible else "__none__"
        else:
            q["pegawai_id"] = {"$in": list(visible)}
    elif pegawai_id:
        q["pegawai_id"] = pegawai_id
    if periode:
        q["periode"] = periode
    if tahun:
        q["tahun"] = int(tahun)
    if triwulan:
        q["triwulan"] = triwulan.strip().upper()
    docs = await db.penilaian.find(q, {"_id": 0}).sort("created_at", -1).to_list(500)
    if user.role not in ("kabid_sdm", "viewer") and user.employee_id:
        docs = [d for d in docs if not (d.get("pegawai_id") == user.employee_id and not _is_penilaian_approved(d))]
    emp_ids = list({d["pegawai_id"] for d in docs})
    emps = {e["id"]: e for e in await db.employees.find({"id": {"$in": emp_ids}}, {"_id": 0}).to_list(2000)}
    boss_of = {e["id"]: e.get("atasan_langsung") for e in await db.employees.find({}, {"_id": 0, "id": 1, "atasan_langsung": 1}).to_list(5000)}
    # Preload presensi records per employee so we can summarize exact [tanggal_mulai, tanggal_selesai] or fallback year
    pres_by_emp: dict = {}
    if emp_ids:
        async for pr in db.presensi.find({"pegawai_id": {"$in": emp_ids}}, {"_id": 0, "pegawai_id": 1, "tanggal": 1, "terlambat": 1, "jam_masuk": 1, "batas_masuk": 1}):
            pres_by_emp.setdefault(pr["pegawai_id"], []).append(pr)
    keg_years = {_penilaian_year_of(d) for d in docs}
    keg_map = await _kegiatan_summary_by_year(keg_years)
    locked_periods = await _locked_period_keys()
    st_app = await db.settings.find_one({"_id": "app"}) or {}
    b_u, b_k = _penilaian_weights(st_app)
    b_t1, b_t2 = _penilaian_tier_weights(st_app)
    for d in docs:
        emp_doc = emps.get(d["pegawai_id"]) or {}
        d["pegawai"] = emps.get(d["pegawai_id"])
        indirect = boss_of.get(boss_of.get(d["pegawai_id"]) or "") or ""
        assigned = emp_doc.get("penilai_tier2") or ""
        tier2_target = assigned or indirect
        has_t1 = bool(d.get("aspek_atasan"))
        has_t2 = bool(d.get("aspek_atasan_tidak_langsung"))
        is_locked = _is_penilaian_locked(d, locked_periods)
        is_approved = _is_penilaian_approved(d)
        d["is_locked"] = is_locked
        d["is_approved"] = is_approved
        d["approved_by_name"] = d.get("approved_by_name") or ""
        d["approved_at"] = d.get("approved_at") or ""
        d["can_lock"] = user.role == "kabid_sdm"
        d["can_approve"] = user.role == "kabid_sdm"
        is_tier1_evaluator = user.role == "kabid_sdm" or d.get("atasan_by") == user.user_id or (
            bool(user.employee_id) and emp_doc.get("atasan_langsung") == user.employee_id
        )
        is_tier2_evaluator = user.role == "kabid_sdm" or d.get("atasan_tidak_langsung_by") == user.user_id or (
            bool(user.employee_id) and tier2_target == user.employee_id
        )
        eff_status = str(d.get("pre_approve_status") if is_approved else (d.get("status") or "")).strip().lower()
        d["can_tier1"] = (not is_locked) and (not is_approved) and (not has_t1) and eff_status != "selesai" and is_tier1_evaluator
        d["can_edit_tier1"] = (not is_locked) and (not is_approved) and has_t1 and is_tier1_evaluator
        d["can_tier2"] = (not is_locked) and (not is_approved) and (not has_t2) and eff_status != "selesai" and is_tier2_evaluator
        d["can_edit_tier2"] = (not is_locked) and (not is_approved) and has_t2 and is_tier2_evaluator
        d["can_disiplin_kabid"] = (not is_locked) and (not is_approved) and user.role == "kabid_sdm"
        d["can_delete"] = (not is_locked) and (not is_approved) and (user.role == "kabid_sdm" or (
            eff_status != "selesai" and (
                d.get("atasan_by") == user.user_id or (not has_t1 and d.get("atasan_tidak_langsung_by") == user.user_id)
            )
        ))
        t_start = (d.get("tanggal_mulai") or "").strip()
        t_end = (d.get("tanggal_selesai") or "").strip()
        yr_num = _penilaian_year_of(d)
        yr = str(yr_num)
        stat = {"hadir": 0, "terlambat": 0, "menit_terlambat": 0}
        for pr in pres_by_emp.get(d["pegawai_id"], []):
            tgl = pr.get("tanggal") or ""
            in_range = (t_start <= tgl <= t_end) if (t_start and t_end) else tgl.startswith(yr)
            if in_range:
                stat["hadir"] += 1
                if pr.get("terlambat"):
                    stat["terlambat"] += 1
                    stat["menit_terlambat"] += _menit_telat(pr.get("jam_masuk", ""), pr.get("batas_masuk", ""))
        d["presensi_ringkas"] = stat
        kinfo = _kegiatan_emp_info(d["pegawai_id"], yr_num, keg_map)
        d["kegiatan_yayasan"] = kinfo
        d.update(_compute_penilaian_scores(d, kinfo["nilai"], b_u, b_k, b_t1, b_t2))
    return docs


@api_router.delete("/penilaian/{pid}")
async def delete_penilaian(pid: str, user: UserOut = Depends(current_user)):
    p = await db.penilaian.find_one({"id": pid}, {"_id": 0})
    if not p: raise HTTPException(status_code=404, detail="Tidak ditemukan")
    if _is_penilaian_locked(p, await _locked_period_keys()):
        raise HTTPException(status_code=403, detail="Penilaian ini sudah dikunci oleh Kabid SDM dan tidak dapat dihapus")
    if _is_penilaian_approved(p):
        raise HTTPException(status_code=403, detail="Penilaian yang sudah disetujui (Approved) tidak dapat dihapus")
    can_creator_delete = p.get("status") != "selesai" and (
        p.get("atasan_by") == user.user_id
        or (not p.get("aspek_atasan") and p.get("atasan_tidak_langsung_by") == user.user_id)
    )
    if user.role != "kabid_sdm" and not can_creator_delete:
        raise HTTPException(status_code=403, detail="Tidak berhak menghapus penilaian ini")
    await db.penilaian.delete_one({"id": pid})
    return {"ok": True}


@api_router.delete("/cuti/{cuti_id}")
async def delete_cuti(cuti_id: str, user: UserOut = Depends(current_user)):
    if user.role not in ("admin", "kabid_sdm"):
        raise HTTPException(status_code=503, detail=CUTI_DISABLED_MSG)
    c = await db.cuti.find_one({"id": cuti_id}, {"_id": 0})
    if not c: raise HTTPException(status_code=404, detail="Tidak ditemukan")
    own_pending = c["pegawai_id"] == user.employee_id and c["status"] in ("pending_atasan", "pending_kabid")
    if user.role not in ("admin", "kabid_sdm") and not own_pending:
        raise HTTPException(status_code=403, detail="Hanya pengajuan yang belum disetujui yang bisa dibatalkan")
    await db.cuti.delete_one({"id": cuti_id})
    return {"ok": True}


# ==================== PRESENSI (Fingerspot CSV) ====================
_DT_FORMATS = [
    "%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M",
    "%Y-%m-%dT%H:%M:%S", "%Y-%m-%dT%H:%M:%SZ", "%Y-%m-%dT%H:%M:%S.%f", "%Y-%m-%dT%H:%M:%S.%fZ", "%Y-%m-%dT%H:%M",
    "%d-%m-%Y %H:%M:%S", "%d-%m-%Y %H:%M",
    "%d/%m/%Y %H:%M:%S", "%d/%m/%Y %H:%M",
    "%Y/%m/%d %H:%M:%S", "%Y/%m/%d %H:%M",
]
_D_FORMATS = ["%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%Y/%m/%d"]


def _parse_dt(s: str, fmts: list):
    s = (s or "").strip()
    if re.match(r"^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d+)?([+-]\d{2}:?\d{2}|Z)?$", s):
        s_clean = re.sub(r"(\.\d+)?([+-]\d{2}:?\d{2}|Z)$", "", s).replace("T", " ")
        try:
            return datetime.strptime(s_clean, "%Y-%m-%d %H:%M:%S")
        except ValueError:
            pass
    for f in fmts:
        try:
            return datetime.strptime(s, f)
        except ValueError:
            continue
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


async def _aturan_fn(default_masuk: str, default_cutoff: str = "12:00", default_pulang: str = ""):
    st = await db.settings.find_one({"_id": "app"}) or {}
    jm_map = st.get("jam_masuk_jabatan") or {}
    aturan_map = st.get("aturan_presensi_jabatan") or {}
    def_rule = aturan_map.get("__default__") or {}
    sabtu_rule = _resolve_sabtu_rule(st)

    def _resolve(jabatan: Optional[str], tgl: Optional[str] = None) -> dict:
        jab = (jabatan or "").strip()
        r = aturan_map.get(jab) or {}
        jm = _jam(r.get("jam_masuk")) or _jam(jm_map.get(jab)) or _jam(def_rule.get("jam_masuk")) or default_masuk
        co = _jam(r.get("batas_cutoff")) or _jam(def_rule.get("batas_cutoff")) or default_cutoff or "12:00"
        jp = _jam(r.get("jam_pulang")) or _jam(def_rule.get("jam_pulang")) or default_pulang
        is_sabtu_libur = False
        if tgl:
            jm, is_sabtu_libur = _apply_sabtu_override(tgl, jm, sabtu_rule)
        return {"jam_masuk": jm, "batas_cutoff": co, "jam_pulang": jp, "sabtu_libur": is_sabtu_libur}

    return _resolve


def _jam(v: str) -> str:
    m = re.match(r"^(\d{1,2}):(\d{2})", (v or "").strip())
    return f"{int(m.group(1)):02d}:{m.group(2)}" if m and int(m.group(1)) < 24 and int(m.group(2)) < 60 else ""


def _to_minutes(hhmm: str) -> int:
    try:
        h, m = map(int, hhmm.split(":"))
        return h * 60 + m
    except Exception:
        return -1


async def _apply_presensi_groups(
    groups: dict,
    aturan_fn,
    jabatan_of: dict,
    sumber: str = "fingerspot",
    extra_of: Optional[dict] = None,
    koreksi_pulang: bool = True,
    replace_existing: bool = False,
) -> tuple[int, int]:
    """Merge grouped scan logs into db.presensi while classifying arrival vs departure by cutoff time."""
    now = datetime.now(timezone.utc).isoformat()
    corrected_out = 0
    for (emp_id, tgl), g in groups.items():
        rule = aturan_fn(jabatan_of.get(emp_id), tgl)
        b = rule["jam_masuk"]
        cutoff = rule["batas_cutoff"] or "12:00"
        j_pulang = rule["jam_pulang"]
        is_sabtu_libur = bool(rule.get("sabtu_libur"))

        old = {} if replace_existing else (await db.presensi.find_one({"pegawai_id": emp_id, "tanggal": tgl}, {"_id": 0}) or {})
        in_raw = list(g.get("in") or [])
        out_raw = list(g.get("out") or [])
        any_raw = list(g.get("any") or [])

        old_in = _jam(old.get("jam_masuk") or "")
        old_out = _jam(old.get("jam_pulang") or "")
        cutoff_active = bool(cutoff and b and cutoff > b)
        if old_in and not (koreksi_pulang and cutoff_active and old_in >= cutoff):
            in_raw.append(old_in)
        elif old_in and koreksi_pulang and cutoff_active and old_in >= cutoff:
            out_raw.append(old_in)
        if old_out:
            out_raw.append(old_out)

        in_candidates = []
        out_candidates = list(out_raw)

        for t in in_raw:
            if koreksi_pulang and cutoff_active and t >= cutoff:
                out_candidates.append(t)
                corrected_out += 1
            else:
                in_candidates.append(t)

        for t in any_raw:
            if cutoff_active and t >= cutoff:
                out_candidates.append(t)
                corrected_out += 1
            else:
                in_candidates.append(t)

        masuk = min(in_candidates) if in_candidates else ""
        # Prevent non-shift employees from having all scans classified as "pulang" when 2+ scans exist
        # or when a single explicit "Masuk" scan arrived slightly after cutoff.
        if not masuk and out_candidates:
            non_explicit_out = sorted({t for t in (in_raw + any_raw) if t})
            if len(non_explicit_out) >= 2 and (_to_minutes(non_explicit_out[-1]) - _to_minutes(non_explicit_out[0]) >= 15):
                masuk = non_explicit_out[0]
                out_candidates = [t for t in out_candidates if t != masuk]
            elif len(non_explicit_out) == 1 and not out_raw:
                t_only = non_explicit_out[0]
                t_min = _to_minutes(t_only)
                jp_min = _to_minutes(j_pulang) if j_pulang else 15 * 60
                # If single scan is from in_raw (status_scan=Masuk) and well before pulang time, treat as masuk
                if t_only in in_raw and t_min < min(jp_min - 60, 14 * 60):
                    masuk = t_only
                    out_candidates = []

        # Filter out duplicate bounce taps within 15 minutes of arrival
        masuk_min = _to_minutes(masuk) if masuk else -1
        valid_outs = [
            t for t in out_candidates
            if t != masuk and (masuk_min < 0 or _to_minutes(t) - masuk_min >= 15)
        ]
        # Handle early/half-day checkouts that also fell before cutoff when at least 60m after masuk
        if not valid_outs and len(in_candidates) > 1 and masuk_min >= 0:
            halfday = [t for t in in_candidates if t != masuk and (_to_minutes(t) - masuk_min >= 60)]
            if halfday:
                valid_outs = halfday
        pulang = max(valid_outs) if valid_outs else ""

        update_doc = {
            "jam_masuk": masuk,
            "jam_pulang": pulang,
            "terlambat": False if is_sabtu_libur else (bool(masuk) and bool(b) and masuk > b),
            "batas_masuk": b,
            "batas_pulang": j_pulang,
            "sabtu_libur": is_sabtu_libur,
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
    return len(groups), corrected_out


@api_router.post("/presensi/import")
async def import_presensi(
    file: UploadFile = File(...),
    jam_masuk: str = Query("07:30"),
    batas_cutoff: str = Query("12:00"),
    jam_pulang: str = Query(""),
    koreksi_pulang: bool = Query(True),
    replace_existing: bool = Query(False),
    user: UserOut = Depends(require_approver),
):
    jam_masuk = _jam(jam_masuk)
    batas_cutoff = _jam(batas_cutoff) or "12:00"
    jam_pulang = _jam(jam_pulang) if jam_pulang else ""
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
    aturan = await _aturan_fn(jam_masuk, batas_cutoff, jam_pulang)
    groups: dict = {}
    extra_of: dict = {}
    unmatched, errors = set(), []
    for i, r in enumerate(reader, start=2):
        row = {re.sub(r"[^a-z0-9]+", "_", (k or "").strip().lower()).strip("_"): (v or "") for k, v in r.items()}
        pin = _pick(row, ["pin", "emp_pin", "no_pin", "id_karyawan", "user_id", "id", "nip"])
        nama = _pick(row, ["nama", "name", "emp_name", "nama_karyawan"])
        emp_id = by_pin.get(pin) or by_nip.get(pin) or by_nama.get(nama.lower())
        if not emp_id:
            unmatched.add(f"{pin} {nama}".strip() or f"baris {i}")
            continue
        tipe = _pick(row, ["tipe_absensi", "tipe", "status_scan", "scan_type"]).lower()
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
        alamat = _pick(row, ["alamat", "lokasi", "address", "location"])
        if alamat:
            extra_of.setdefault((emp_id, tgl), {})["lokasi"] = alamat
    imported, corrected_out = await _apply_presensi_groups(
        groups, aturan, jabatan_of, sumber="fingerspot", extra_of=extra_of,
        koreksi_pulang=koreksi_pulang, replace_existing=replace_existing,
    )
    return {
        "imported": imported,
        "corrected_out": corrected_out,
        "unmatched": sorted(unmatched)[:50],
        "unmatched_count": len(unmatched),
        "errors": errors[:50],
    }


# ==================== PIN PRESENSI MANAGEMENT (FINGERSPOT) ====================
@api_router.get("/employees-pins")
async def list_employee_pins(user: UserOut = Depends(require_admin_or_viewer)):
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
    tgl_iso = tgl.date().isoformat()
    rule = (await _aturan_fn("07:30"))(emp.get("jabatan"), tgl_iso)
    b = rule["jam_masuk"]
    is_sabtu_libur = bool(rule.get("sabtu_libur"))
    key = {"pegawai_id": emp["id"], "tanggal": tgl_iso}
    await db.presensi.update_one(key, {
        "$set": {"jam_masuk": masuk, "jam_pulang": pulang, "terlambat": False if is_sabtu_libur else (bool(masuk) and masuk > b), "batas_masuk": b,
                 "sabtu_libur": is_sabtu_libur, "sumber": "manual", "edited_by": user.user_id, "edited_at": datetime.now(timezone.utc).isoformat()},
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
    st_cur = await db.settings.find_one({"_id": "app"}) or {}
    b, is_sabtu_libur = _apply_sabtu_override(old.get("tanggal") or "", old.get("batas_masuk") or "07:30", _resolve_sabtu_rule(st_cur))
    await db.presensi.update_one({"id": pid}, {"$set": {
        "jam_masuk": masuk, "jam_pulang": pulang, "batas_masuk": b, "sabtu_libur": is_sabtu_libur,
        "terlambat": False if is_sabtu_libur else (bool(masuk) and masuk > b),
        "edited_by": user.user_id, "edited_at": datetime.now(timezone.utc).isoformat()}})
    return await db.presensi.find_one({"id": pid}, {"_id": 0})


@api_router.get("/presensi")
async def list_presensi(bulan: Optional[str] = None, pegawai_id: Optional[str] = None,
                        user: UserOut = Depends(current_user)):
    q: dict = {}
    if user.role not in ("admin", "kabid_sdm", "viewer"):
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
async def presensi_summary(emp_id: str, tahun: Optional[int] = None,
                           tanggal_mulai: Optional[str] = None, tanggal_selesai: Optional[str] = None,
                           user: UserOut = Depends(current_user)):
    if user.role not in ("admin", "kabid_sdm") and user.employee_id != emp_id:
        raise HTTPException(status_code=403, detail="Tidak berhak")
    tahun = tahun or datetime.now(timezone.utc).year
    rows = {m: {"bulan": m, "hadir": 0, "terlambat": 0, "menit_terlambat": 0} for m in range(1, 13)}
    if tanggal_mulai and tanggal_selesai:
        t_filter = {"$gte": tanggal_mulai, "$lte": tanggal_selesai}
    else:
        t_filter = {"$regex": f"^{tahun}-"}
    async for p in db.presensi.find({"pegawai_id": emp_id, "tanggal": t_filter}, {"_id": 0}):
        m_idx = int(p["tanggal"][5:7])
        if m_idx in rows:
            r = rows[m_idx]
            r["hadir"] += 1
            if p.get("terlambat"):
                r["terlambat"] += 1
                r["menit_terlambat"] += _menit_telat(p.get("jam_masuk", ""), p.get("batas_masuk", ""))
    per_bulan = list(rows.values())
    return {"tahun": tahun, "tanggal_mulai": tanggal_mulai or f"{tahun}-01-01",
            "tanggal_selesai": tanggal_selesai or f"{tahun}-12-31", "per_bulan": per_bulan,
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


async def _fingerspot_ack(apikey: str, device_port: int, quee_id) -> tuple[bool, str]:
    if quee_id is None or str(quee_id).strip() == "":
        return False, "quee_id kosong"
    last_detail = ""
    for port in dict.fromkeys([int(device_port or 8010), 8015]):
        url = f"http://fdevice.com:{port}/cronjob/fps_response"
        try:
            async with httpx.AsyncClient(timeout=10.0, follow_redirects=True) as hc:
                r = await hc.get(
                    url,
                    params={"apikey": apikey, "quee_id": str(quee_id).strip()},
                    headers=_FPS_HEADERS,
                )
            body_preview = (r.text or "")[:200].strip()
            if r.status_code == 200:
                try:
                    j = r.json()
                    if isinstance(j, dict) and j.get("success") is False:
                        last_detail = f"port {port}: HTTP 200 success=false ({j.get('message') or body_preview})"
                        continue
                except Exception:
                    pass
                return True, f"port {port}: HTTP {r.status_code} {body_preview}".strip()
            last_detail = f"port {port}: HTTP {r.status_code} {body_preview}".strip()
        except Exception as ex:
            last_detail = f"port {port}: {ex}"
            continue
    return False, last_detail or "Gagal menghubungi fdevice.com/cronjob/fps_response"


def _extract_fps_qids(raw_qids, payload: Optional[dict] = None, items: Optional[list] = None) -> list[str]:
    candidates = [raw_qids]
    if isinstance(payload, dict):
        for k in ("quee_id", "queue_id", "qid", "queeId", "id_queue"):
            if payload.get(k) is not None and str(payload.get(k)).strip() != "":
                candidates.append(payload.get(k))
    if isinstance(items, list):
        for it in items:
            if isinstance(it, dict):
                for k in ("quee_id", "queue_id", "qid", "queeId"):
                    if it.get(k) is not None and str(it.get(k)).strip() != "":
                        candidates.append(it.get(k))
    out: list[str] = []
    seen = set()
    for val in candidates:
        if val is None:
            continue
        parts = val if isinstance(val, list) else (
            [p.strip() for p in str(val).strip().split(",")] if "," in str(val) else [str(val).strip()]
        )
        for p in parts:
            s = str(p).strip()
            if s and s not in seen:
                seen.add(s)
                out.append(s)
    return out


def _parse_fps_dt(val) -> Optional[datetime]:
    if val is None:
        return None
    if isinstance(val, (int, float)):
        ts = float(val)
        if ts > 1e12:
            ts /= 1000.0
        if ts > 1e9:
            try:
                return datetime.fromtimestamp(ts, tz=timezone(timedelta(hours=7))).replace(tzinfo=None)
            except Exception:
                return None
        return None
    s = str(val).strip()
    if not s or s.startswith("0000-00-00"):
        return None
    if s.isdigit():
        if len(s) == 14:
            try:
                return datetime.strptime(s, "%Y%m%d%H%M%S")
            except ValueError:
                pass
        if len(s) in (10, 13):
            return _parse_fps_dt(int(s))
    dt = _parse_dt(s, _DT_FORMATS)
    if dt:
        return dt
    for fmt in ("%Y-%m-%d %H:%M:%S.%f", "%d-%b-%Y %H:%M:%S", "%d %b %Y %H:%M:%S", "%Y-%m-%d"):
        try:
            return datetime.strptime(s, fmt)
        except ValueError:
            continue
    try:
        iso = s.replace("Z", "+00:00")
        parsed = datetime.fromisoformat(iso)
        if parsed.tzinfo is not None:
            parsed = parsed.astimezone(timezone(timedelta(hours=7))).replace(tzinfo=None)
        return parsed
    except Exception:
        return None


def _extract_fps_item(item: dict) -> tuple[str, str, Optional[datetime], str]:
    outer_cloud = str(item.get("cloud_id") or item.get("sn") or item.get("device_id") or "").strip()
    src = item
    if isinstance(item.get("data"), dict) and not any(
        k in item and item[k] is not None and str(item[k]).strip() != ""
        for k in ("pin", "PIN", "Pin", "nik", "NIK", "nip", "NIP", "user_id", "userid")
    ):
        src = item["data"]
    pin = ""
    for pk in ("pin", "PIN", "Pin", "nik", "NIK", "nip", "NIP", "user_id", "userid", "id_pegawai", "finger_id", "employee_pin", "pin_pegawai", "badge_number"):
        if pk in src and src[pk] is not None and str(src[pk]).strip() != "":
            pin = str(src[pk]).strip()
            break
    attlog_raw = None
    for dk in ("attlog", "ATTLOG", "scan", "scan_date", "scan_at", "scan_time", "scanlog", "datetime", "date_time", "waktu", "waktu_scan", "tgl_jam", "tgl_scan", "log_time", "checktime", "created_at"):
        if dk in src and src[dk] is not None and str(src[dk]).strip() != "":
            attlog_raw = src[dk]
            break
    if attlog_raw is None:
        d_part = str(src.get("tanggal") or src.get("tgl") or src.get("date") or "").strip()
        t_part = str(src.get("jam") or src.get("time") or "").strip()
        if d_part:
            attlog_raw = f"{d_part} {t_part or '00:00:00'}".strip()
    attlog_str = str(attlog_raw or "").strip()
    cloud_id = str(src.get("cloud_id") or src.get("sn") or src.get("device_id") or outer_cloud or "").strip()
    dt = _parse_fps_dt(attlog_raw)
    return pin, attlog_str, dt, cloud_id


def _is_two_shift_jabatan(jabatan: Optional[str]) -> bool:
    j = (jabatan or "").strip().lower()
    return any(k in j for k in ("security", "satpam", "penjaga malam"))


async def _process_two_shift_employee_logs(
    emp_id: str,
    logs: list[dict],
    sumber: str = "fingerspot_push",
    shift1_in: str = "06:30",
    shift1_out: str = "19:00",
    shift2_in: str = "19:00",
    shift2_out: str = "07:00",
) -> int:
    """Chronologically pair 2-shift (day 06:30-19:00 & overnight 19:00-07:00) scans for Security."""
    parsed: list[tuple[datetime, dict]] = []
    for lg in logs:
        dt = _parse_fps_dt(lg.get("attlog") or f"{lg.get('tanggal', '')} {lg.get('jam', '')}")
        if dt:
            parsed.append((dt, lg))
    parsed.sort(key=lambda x: x[0])

    # Deduplicate bounce taps within 15 minutes
    deduped: list[tuple[datetime, dict]] = []
    for dt, lg in parsed:
        if deduped and (dt - deduped[-1][0]).total_seconds() < 15 * 60:
            continue
        deduped.append((dt, lg))

    now = datetime.now(timezone.utc).isoformat()
    sessions: list[dict] = []
    open_s: Optional[dict] = None

    def _close_open(out_dt: Optional[datetime], out_lg: Optional[dict]):
        nonlocal open_s
        if not open_s:
            return
        in_jam = open_s["in_dt"].strftime("%H:%M")
        out_jam = out_dt.strftime("%H:%M") if out_dt else ""
        extra = dict(open_s.get("extra") or {})
        if out_lg:
            if out_lg.get("cloud_id") and not extra.get("device_id"):
                extra["device_id"] = out_lg["cloud_id"]
            if out_lg.get("address") and not extra.get("lokasi"):
                extra["lokasi"] = out_lg["address"]
        sessions.append({
            "pegawai_id": emp_id,
            "tanggal": open_s["tgl"],
            "jam_masuk": in_jam,
            "jam_pulang": out_jam,
            "terlambat": bool(in_jam) and in_jam > open_s["batas_masuk"],
            "batas_masuk": open_s["batas_masuk"],
            "batas_pulang": open_s["batas_pulang"],
            "shift": open_s["shift"],
            "sumber": sumber,
            "imported_at": now,
            **{k: v for k, v in extra.items() if v},
        })
        open_s = None

    for dt, lg in deduped:
        tgl = dt.date().isoformat()
        hhmm = dt.strftime("%H:%M")
        mins = _to_minutes(hhmm)

        if open_s is not None:
            elapsed_min = (dt - open_s["in_dt"]).total_seconds() / 60.0
            if open_s["shift"].startswith("Shift 1"):
                # Same-day evening checkout (>= 12:00 and >= 60m after check-in) or early next-morning overtime
                if (tgl == open_s["tgl"] and elapsed_min >= 60) or (elapsed_min <= 16 * 60 and mins <= 11 * 60 + 30):
                    _close_open(dt, lg)
                    continue
                _close_open(None, None)
            else:
                # Shift 2 (19:00 -> 07:00 next day): checkout next morning (04:00-11:30) or late same-day out
                is_next_morning = tgl > open_s["tgl"] and (4 * 60 <= mins <= 11 * 60 + 30) and (5 * 60 <= elapsed_min <= 17 * 60)
                is_same_night_out = tgl == open_s["tgl"] and elapsed_min >= 120
                if is_next_morning or is_same_night_out:
                    _close_open(dt, lg)
                    continue
                _close_open(None, None)

        extra = {}
        if lg.get("cloud_id"):
            extra["device_id"] = lg["cloud_id"]
        if lg.get("address"):
            extra["lokasi"] = lg["address"]
        elif lg.get("latitude") and lg.get("longitude"):
            extra["lokasi"] = f"{lg['latitude']}, {lg['longitude']}"

        if mins < 13 * 60:
            open_s = {
                "tgl": tgl,
                "shift": f"Shift 1 ({shift1_in}–{shift1_out})",
                "in_dt": dt,
                "batas_masuk": shift1_in,
                "batas_pulang": shift1_out,
                "extra": extra,
            }
        else:
            open_s = {
                "tgl": tgl,
                "shift": f"Shift 2 ({shift2_in}–{shift2_out})",
                "in_dt": dt,
                "batas_masuk": shift2_in,
                "batas_pulang": shift2_out,
                "extra": extra,
            }

    if open_s is not None:
        _close_open(None, None)

    for sess in sessions:
        await db.presensi.update_one(
            {"pegawai_id": sess["pegawai_id"], "tanggal": sess["tanggal"]},
            {"$set": sess, "$setOnInsert": {"id": str(uuid.uuid4())}},
            upsert=True,
        )
    return len(sessions)


async def _reprocess_fingerspot_logs(jam_masuk_default: Optional[str] = None) -> dict:
    """Match all fingerspot_logs against employee PIN/NIP and upsert into db.presensi."""
    st = await db.settings.find_one({"_id": "app"}) or {}
    jam_default = _jam(jam_masuk_default or st.get("fingerspot_jam_masuk_default") or "07:30") or "07:30"
    emps = await db.employees.find(
        {}, {"_id": 0, "id": 1, "nip": 1, "nama": 1, "pin_presensi": 1, "jabatan": 1}
    ).to_list(5000)
    by_pin = {str(e["pin_presensi"]).strip(): e["id"] for e in emps if e.get("pin_presensi")}
    by_nip = {str(e["nip"]).strip(): e["id"] for e in emps if e.get("nip")}
    # Unpadded fallback map when unique (e.g. PIN "0012" on machine vs "12" in HRMS)
    by_pin_nozero_candidates: dict[str, list[str]] = {}
    for pin_k, eid in by_pin.items():
        stripped = pin_k.lstrip("0")
        if stripped:
            by_pin_nozero_candidates.setdefault(stripped, []).append(eid)
    by_pin_nozero = {k: v[0] for k, v in by_pin_nozero_candidates.items() if len(set(v)) == 1}
    jabatan_of = {e["id"]: e.get("jabatan") for e in emps}
    aturan = await _aturan_fn(jam_default)

    groups: dict = {}
    extra_of: dict = {}
    two_shift_logs: dict[str, list[dict]] = {}
    unmatched_pins = set()
    matched_count = 0
    total_logs = 0

    async for lg in db.fingerspot_logs.find({}, {"_id": 0}).sort([("tanggal", 1), ("jam", 1), ("attlog", 1)]):
        total_logs += 1
        pin = str(lg.get("pin") or "").strip()
        emp_id = by_pin.get(pin) or by_nip.get(pin) or (by_pin_nozero.get(pin.lstrip("0")) if pin.lstrip("0") else None)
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

        if _is_two_shift_jabatan(jabatan_of.get(emp_id)):
            two_shift_logs.setdefault(emp_id, []).append(lg)
            continue

        try:
            sc = int(lg.get("status_scan")) if lg.get("status_scan") is not None else -1
        except (TypeError, ValueError):
            st_raw = str(lg.get("status_scan") or "").strip().lower()
            sc = 0 if any(k in st_raw for k in ("masuk", "in")) else (1 if any(k in st_raw for k in ("pulang", "keluar", "out")) else -1)
        kind = "in" if sc in (0, 3, 4) else ("out" if sc in (1, 2, 5) else "any")

        g = groups.setdefault((emp_id, tgl), {"in": [], "out": [], "any": []})
        g[kind].append(jam)

        ex = extra_of.setdefault((emp_id, tgl), {})
        if lg.get("cloud_id"):
            ex["device_id"] = lg["cloud_id"]
        if lg.get("address"):
            ex["lokasi"] = lg["address"]
        elif lg.get("latitude") and lg.get("longitude") and not ex.get("lokasi"):
            ex["lokasi"] = f"{lg['latitude']}, {lg['longitude']}"

    processed_days, corrected_out = await _apply_presensi_groups(
        groups, aturan, jabatan_of, sumber="fingerspot_push", extra_of=extra_of, koreksi_pulang=True
    )
    for sec_emp_id, sec_logs in two_shift_logs.items():
        processed_days += await _process_two_shift_employee_logs(
            sec_emp_id, sec_logs, sumber="fingerspot_push"
        )
    return {
        "total_logs": total_logs,
        "matched_logs": matched_count,
        "processed_days": processed_days,
        "corrected_out": corrected_out,
        "unmatched_pins": sorted(unmatched_pins)[:50],
        "unmatched_count": len(unmatched_pins),
    }


async def _fetch_fps_cronjob(apikey: str, device_port: int, return_probes: bool = False) -> tuple[Optional[dict], int, Optional[str], list[dict]]:
    """Pull /cronjob/fps across configured port and fallback port 8015; when return_probes=True probe all ports."""
    last_err = None
    chosen: Optional[tuple[dict, int]] = None
    probes: list[dict] = []
    for port in dict.fromkeys([int(device_port or 8010), 8015]):
        url = f"http://fdevice.com:{port}/cronjob/fps?apikey={apikey}"
        try:
            async with httpx.AsyncClient(timeout=15.0, follow_redirects=True) as hc:
                r = await hc.get(url, headers=_FPS_HEADERS)
            j = r.json()
            att = j.get("attlog") if j.get("attlog") is not None else (j.get("data") or j.get("result") or j.get("rows") or [])
            att_len = len(att) if isinstance(att, list) else (1 if att else 0)
            probes.append({"port": port, "status": r.status_code, "success": bool(j.get("success")), "attlog_count": att_len, "message": j.get("message") or ""})
            if chosen is None:
                chosen = (j, port)
            elif j.get("success") and att_len > 0:
                chosen_att = chosen[0].get("attlog") if chosen[0].get("attlog") is not None else (chosen[0].get("data") or [])
                if not chosen_att:
                    chosen = (j, port)
            if not return_probes and j.get("success") and att_len > 0:
                return j, port, None, probes
        except Exception as ex:
            last_err = f"port {port}: {ex}"
            probes.append({"port": port, "error": str(ex)})
            continue
    if chosen is not None:
        return chosen[0], chosen[1], None, probes
    return None, int(device_port or 8010), last_err, probes


async def _fingerspot_sync_once() -> dict:
    """Pull queued scan logs from Fingerspot Push Server HTTP endpoint, store safely, ack, and process."""
    async with _fingerspot_sync_lock:
        st = await db.settings.find_one({"_id": "app"}) or {}
        apikey = (st.get("fingerspot_api_key") or FINGERSPOT_API_KEY or "").strip()
        dev_token = (st.get("fingerspot_dev_api_token") or "").strip()
        dev_clouds = [c.strip() for c in str(st.get("fingerspot_dev_cloud_id") or "").split(",") if c.strip()]
        if not apikey and not (dev_token and dev_clouds):
            return {"ok": False, "message": "API Key Push Server atau API Token developer.fingerspot.io belum dikonfigurasi"}

        now_iso = datetime.now(timezone.utc).isoformat()
        device_port = int(st.get("fingerspot_device_port") or 0)
        if apikey:
            try:
                info = await _fingerspot_check_apikey(apikey)
                device_port = int(info.get("device_port") or device_port or 8010)
                await db.settings.update_one({"_id": "app"}, {"$set": {
                    "fingerspot_device_port": device_port,
                    "fingerspot_company_id": info.get("company_id") or "",
                    "fingerspot_company_name": info.get("company_name") or "",
                    "fingerspot_due_date": info.get("due_date") or "",
                    "fingerspot_limit_push_server": int(info.get("limit_push_server") or 0),
                    "fingerspot_limit_push_server_gps": int(info.get("limit_push_server_gps") or 0),
                }}, upsert=True)
            except Exception:
                if not device_port:
                    device_port = 8010

        auto_ack = st.get("fingerspot_auto_ack", True)
        total_fetched = 0
        total_acked = 0
        total_skipped = 0
        last_payload_msg = ""
        last_ack_error = ""

        # Drain up to 10 batches per port (device_port e.g. 8010 + GPS/secondary port 8015)
        ports_to_poll = list(dict.fromkeys([int(device_port or 8010), 8015])) if apikey else []
        for target_port in ports_to_poll:
            for _batch in range(10):
                payload, used_port, fetch_err, _probes = await _fetch_fps_cronjob(apikey, target_port)
                if payload is None:
                    if total_fetched > 0 or target_port != ports_to_poll[0]:
                        break
                    msg = f"Gagal tarik data dari fdevice.com — {fetch_err}"
                    await db.settings.update_one({"_id": "app"}, {"$set": {
                        "fingerspot_last_sync_at": now_iso,
                        "fingerspot_last_sync_status": "error",
                        "fingerspot_last_sync_message": msg,
                    }}, upsert=True)
                    return {"ok": False, "message": msg}

                if not payload.get("success"):
                    last_payload_msg = str(payload.get("message") or "").strip()
                    if total_fetched > 0:
                        break
                    # Empty queue often returns success=false or message like 'Data tidak ditemukan'
                    low_msg = last_payload_msg.lower()
                    is_empty_queue = any(k in low_msg for k in ("kosong", "empty", "tidak ada", "tidak ditemukan", "not found", "no data"))
                    if is_empty_queue:
                        await db.settings.update_one({"_id": "app"}, {"$set": {
                            "fingerspot_last_skipped_sample": "",
                            "fingerspot_last_skipped_quee_id": "",
                            "fingerspot_last_skipped_payload_keys": "",
                            "fingerspot_last_ack_error": "",
                        }}, upsert=True)
                        break
                    if target_port != ports_to_poll[0]:
                        break
                    msg = last_payload_msg or "Respon Fingerspot.io gagal"
                    await db.settings.update_one({"_id": "app"}, {"$set": {
                        "fingerspot_last_sync_at": now_iso,
                        "fingerspot_last_sync_status": "error",
                        "fingerspot_last_sync_message": msg,
                    }}, upsert=True)
                    return {"ok": False, "message": msg}

                attlog = payload.get("attlog") if payload.get("attlog") is not None else (payload.get("data") or payload.get("result") or payload.get("rows") or [])
                if isinstance(attlog, dict):
                    attlog = [attlog]
                if not attlog:
                    if total_skipped == 0:
                        await db.settings.update_one(
                            {"_id": "app"},
                            {"$set": {
                                "fingerspot_last_skipped_sample": "",
                                "fingerspot_last_skipped_quee_id": "",
                                "fingerspot_last_skipped_payload_keys": "",
                                "fingerspot_last_ack_error": "",
                            }},
                            upsert=True,
                        )
                    break

                qids = _extract_fps_qids(payload.get("quee_id"), payload=payload, items=attlog if isinstance(attlog, list) else None)
                payload_keys_str = ", ".join(sorted([str(k) for k in payload.keys()])) if isinstance(payload, dict) else ""
                batch_fetched = 0
                batch_skipped = 0
                batch_blank_heartbeats = 0
                last_skipped_sample = ""
                for idx, item in enumerate(attlog):
                    if not isinstance(item, dict):
                        batch_skipped += 1
                        total_skipped += 1
                        batch_blank_heartbeats += 1
                        last_skipped_sample = f"(non-dict {type(item).__name__}): {repr(item)[:400]}"
                        await db.fingerspot_skipped_logs.insert_one({
                            "id": str(uuid.uuid4()),
                            "quee_id": qids[idx] if idx < len(qids) else (qids[0] if qids else None),
                            "raw": item,
                            "is_empty_packet": True,
                            "synced_at": now_iso,
                        })
                        continue
                    item_type = str(item.get("type") or "").strip().lower()
                    if item_type in ("heartbeat", "ping", "status", "device_info", "register", "command", "reboot", "userinfo", "template"):
                        batch_skipped += 1
                        total_skipped += 1
                        batch_blank_heartbeats += 1
                        import json as _json
                        last_skipped_sample = _json.dumps(item, ensure_ascii=False, default=str)[:800]
                        await db.fingerspot_skipped_logs.insert_one({
                            "id": str(uuid.uuid4()),
                            "quee_id": qids[idx] if idx < len(qids) else (qids[0] if qids else None),
                            "raw": item,
                            "is_empty_packet": True,
                            "synced_at": now_iso,
                        })
                        continue
                    pin, attlog_str, dt, cloud_id = _extract_fps_item(item)
                    if not pin or not dt:
                        batch_skipped += 1
                        total_skipped += 1
                        import json as _json
                        last_skipped_sample = _json.dumps(item, ensure_ascii=False, default=str)[:800]
                        is_empty_packet = (not pin) or (not attlog_str) or attlog_str.startswith("0000-00-00")
                        if is_empty_packet:
                            batch_blank_heartbeats += 1
                        await db.fingerspot_skipped_logs.insert_one({
                            "id": str(uuid.uuid4()),
                            "quee_id": qids[idx] if idx < len(qids) else (qids[0] if qids else None),
                            "raw": item,
                            "is_empty_packet": is_empty_packet,
                            "synced_at": now_iso,
                        })
                        continue

                    src = item.get("data") if isinstance(item.get("data"), dict) and not item.get("verify") and not item.get("status_scan") else item
                    lat_val = str(src.get("latitude") or "").strip()
                    lon_val = str(src.get("longitude") or "").strip()
                    if (not lat_val or not lon_val) and src.get("lat_long") and "," in str(src.get("lat_long")):
                        parts_ll = [p.strip() for p in str(src.get("lat_long")).split(",", 1)]
                        if len(parts_ll) == 2:
                            lat_val = lat_val or parts_ll[0]
                            lon_val = lon_val or parts_ll[1]
                    doc_key = {"pin": pin, "attlog": attlog_str, "cloud_id": cloud_id}
                    qid = qids[idx] if idx < len(qids) else (qids[0] if qids else None)
                    await db.fingerspot_logs.update_one(
                        doc_key,
                        {
                            "$set": {
                                "tanggal": dt.date().isoformat(),
                                "jam": dt.strftime("%H:%M"),
                                "verify": src.get("verify"),
                                "status_scan": src.get("status_scan") if src.get("status_scan") is not None else src.get("status"),
                                "latitude": lat_val,
                                "longitude": lon_val,
                                "address": str(src.get("address") or src.get("location") or "").strip(),
                                "quee_id": qid,
                                "synced_at": now_iso,
                            },
                            "$setOnInsert": {"id": str(uuid.uuid4()), "matched": False, "pegawai_id": ""},
                        },
                        upsert=True,
                    )
                    batch_fetched += 1
                    total_fetched += 1

                batch_acked = 0
                should_ack_batch = auto_ack and qids and (
                    batch_fetched > 0 or (batch_skipped > 0 and batch_blank_heartbeats == batch_skipped)
                )
                if should_ack_batch:
                    for qid in dict.fromkeys(qids):
                        ack_ok, ack_detail = await _fingerspot_ack(apikey, used_port, qid)
                        if ack_ok:
                            batch_acked += 1
                            total_acked += 1
                        else:
                            last_ack_error = ack_detail

                if last_skipped_sample:
                    await db.settings.update_one(
                        {"_id": "app"},
                        {"$set": {
                            "fingerspot_last_skipped_sample": last_skipped_sample,
                            "fingerspot_last_skipped_quee_id": ",".join(qids) if qids else "",
                            "fingerspot_last_skipped_payload_keys": payload_keys_str,
                            "fingerspot_last_ack_error": last_ack_error,
                        }},
                        upsert=True,
                    )
                elif batch_fetched > 0:
                    await db.settings.update_one(
                        {"_id": "app"},
                        {"$set": {
                            "fingerspot_last_skipped_sample": "",
                            "fingerspot_last_skipped_quee_id": "",
                            "fingerspot_last_skipped_payload_keys": "",
                            "fingerspot_last_ack_error": "",
                        }},
                        upsert=True,
                    )

                # Continue draining if ACK succeeded on either valid logs or unblocking blank packets
                if not auto_ack or not qids or batch_acked == 0 or (batch_fetched == 0 and batch_blank_heartbeats == 0):
                    break

        # Optional Developer API (developer.fingerspot.io/api/get_attlog) recent-days sync when configured
        dev_fetched = 0
        dev_err = ""
        if dev_token and dev_clouds:
            wib_now = datetime.now(timezone(timedelta(hours=7))).date()
            d_start = (wib_now - timedelta(days=2)).isoformat()
            d_end = wib_now.isoformat()
            dev_res = await _pull_developer_attlog(dev_token, dev_clouds, d_start, d_end)
            dev_fetched = int(dev_res.get("saved") or 0)
            dev_err = str(dev_res.get("error") or "")

        reproc = await _reprocess_fingerspot_logs(st.get("fingerspot_jam_masuk_default") or "07:30")
        notes = []
        if dev_fetched:
            notes.append(f"+{dev_fetched} log API Developer")
        if dev_err:
            notes.append(f"API Dev: {dev_err}")
        if total_skipped:
            notes.append(f"{total_skipped} dilewati")
        if total_fetched > 0 and auto_ack and total_acked == 0:
            notes.append("peringatan: ACK antrean gagal")
        elif total_skipped > 0 and last_ack_error:
            notes.append(f"ACK gagal: {last_ack_error}")
        suffix = f" ({'; '.join(notes)})" if notes else ""
        msg = f"Tarik {total_fetched} log (ack {total_acked}), {reproc['processed_days']} hari presensi diproses{suffix}"
        await db.settings.update_one({"_id": "app"}, {"$set": {
            "fingerspot_last_sync_at": now_iso,
            "fingerspot_last_sync_status": "ok",
            "fingerspot_last_sync_message": msg,
        }}, upsert=True)
        return {"ok": True, "fetched": total_fetched + dev_fetched, "acked": total_acked, "skipped": total_skipped, "message": msg, **reproc}


async def _pull_developer_attlog(dev_token: str, cloud_ids: list[str], start_date: str, end_date: str) -> dict:
    """Pull historical or recent logs directly via developer.fingerspot.io/api/get_attlog."""
    token = (dev_token or "").strip()
    cids = [c.strip() for c in cloud_ids if c and c.strip()]
    if not token or not cids:
        return {"ok": False, "saved": 0, "error": "API Token & Cloud ID belum diisi"}

    now_iso = datetime.now(timezone.utc).isoformat()
    saved = 0
    errors = []
    headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json", "User-Agent": "Mozilla/5.0"}

    for cid in cids:
        resp_data = None
        last_err = ""
        for date_pair in ((start_date, end_date), (f"{start_date} 00:00:00", f"{end_date} 23:59:59")):
            body = {
                "trans_id": uuid.uuid4().hex[:12],
                "cloud_id": cid,
                "start_date": date_pair[0],
                "end_date": date_pair[1],
            }
            for base_url in ("https://developer.fingerspot.io/api/get_attlog", "http://developer.fingerspot.io/api/get_attlog"):
                try:
                    async with httpx.AsyncClient(timeout=25.0, follow_redirects=True) as hc:
                        r = await hc.post(base_url, json=body, headers=headers)
                    j = r.json()
                    if isinstance(j, dict):
                        if j.get("success") or isinstance(j.get("data"), list):
                            resp_data = j
                            last_err = ""
                            break
                        last_err = str(j.get("message") or j.get("error") or f"HTTP {r.status_code}")
                    else:
                        last_err = f"HTTP {r.status_code}"
                except Exception as ex:
                    last_err = str(ex)
            if resp_data is not None:
                break

        if resp_data is None:
            errors.append(f"{cid}: {last_err or 'gagal'}")
            continue

        rows = resp_data.get("data") or resp_data.get("attlog") or []
        if isinstance(rows, dict):
            rows = [rows]
        for item in rows:
            if not isinstance(item, dict):
                continue
            item_with_cloud = dict(item)
            if not item_with_cloud.get("cloud_id"):
                item_with_cloud["cloud_id"] = cid
            pin, attlog_str, dt, rec_cid = _extract_fps_item(item_with_cloud)
            if not pin or not dt:
                continue
            await db.fingerspot_logs.update_one(
                {"pin": pin, "attlog": attlog_str, "cloud_id": rec_cid},
                {
                    "$set": {
                        "tanggal": dt.date().isoformat(),
                        "jam": dt.strftime("%H:%M"),
                        "verify": item.get("verify"),
                        "status_scan": item.get("status_scan") if item.get("status_scan") is not None else item.get("status"),
                        "latitude": str(item.get("latitude") or ""),
                        "longitude": str(item.get("longitude") or ""),
                        "address": str(item.get("address") or ""),
                        "synced_at": now_iso,
                    },
                    "$setOnInsert": {"id": str(uuid.uuid4()), "matched": False, "pegawai_id": ""},
                },
                upsert=True,
            )
            saved += 1

    return {"ok": len(errors) == 0 or saved > 0, "saved": saved, "error": "; ".join(errors[:3]) if errors else ""}


async def _fingerspot_sync_loop():
    """Background loop to keep attendance synced in near real-time from Fingerspot Push Server."""
    await asyncio.sleep(5)
    while True:
        interval = 60
        try:
            st = await db.settings.find_one({"_id": "app"}) or {}
            interval = max(15, int(st.get("fingerspot_sync_interval") or 60))
            apikey = (st.get("fingerspot_api_key") or FINGERSPOT_API_KEY or "").strip()
            has_dev = bool((st.get("fingerspot_dev_api_token") or "").strip() and (st.get("fingerspot_dev_cloud_id") or "").strip())
            enabled = st.get("fingerspot_enabled", bool(apikey or has_dev))
            if enabled and (apikey or has_dev):
                await _fingerspot_sync_once()
        except asyncio.CancelledError:
            break
        except Exception as ex:
            logger.warning(f"Fingerspot background sync error: {ex}")
        await asyncio.sleep(interval)


@api_router.get("/presensi/fingerspot/config")
async def get_fingerspot_config(user: UserOut = Depends(require_admin_or_viewer)):
    st = await db.settings.find_one({"_id": "app"}) or {}
    apikey = (st.get("fingerspot_api_key") or FINGERSPOT_API_KEY or "").strip()
    total_logs = await db.fingerspot_logs.count_documents({})
    unmatched_logs = await db.fingerspot_logs.count_documents({"matched": False})
    unmatched_pins = await db.fingerspot_logs.distinct("pin", {"matched": False})
    gps_q = {"$or": [{"verify": 5}, {"verify": "5"}, {"latitude": {"$nin": ["", None]}}, {"longitude": {"$nin": ["", None]}}, {"address": {"$nin": ["", None]}}]}
    gps_logs_count = await db.fingerspot_logs.count_documents(gps_q)
    latest_gps_doc = await db.fingerspot_logs.find(gps_q, {"_id": 0, "attlog": 1}).sort("attlog", -1).limit(1).to_list(1)
    earliest_doc = await db.fingerspot_logs.find({}, {"_id": 0, "attlog": 1}).sort("attlog", 1).limit(1).to_list(1)
    latest_doc = await db.fingerspot_logs.find({}, {"_id": 0, "attlog": 1}).sort("attlog", -1).limit(1).to_list(1)
    skipped_nonempty_count = await db.fingerspot_skipped_logs.count_documents({"is_empty_packet": {"$ne": True}})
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
        "limit_push_server": int(st.get("fingerspot_limit_push_server") or 0),
        "limit_push_server_gps": int(st.get("fingerspot_limit_push_server_gps") or 0),
        "webhook_path": "/api/presensi/fingerspot/webhook",
        "last_sync_at": st.get("fingerspot_last_sync_at") or "",
        "last_sync_status": st.get("fingerspot_last_sync_status") or "",
        "last_sync_message": st.get("fingerspot_last_sync_message") or "",
        "last_webhook_at": st.get("fingerspot_last_webhook_at") or "",
        "last_webhook_info": st.get("fingerspot_last_webhook_info") or "",
        "last_skipped_sample": st.get("fingerspot_last_skipped_sample") or "",
        "last_skipped_quee_id": st.get("fingerspot_last_skipped_quee_id") or "",
        "last_skipped_payload_keys": st.get("fingerspot_last_skipped_payload_keys") or "",
        "last_ack_error": st.get("fingerspot_last_ack_error") or "",
        "dev_api_token": st.get("fingerspot_dev_api_token") or "",
        "dev_cloud_id": st.get("fingerspot_dev_cloud_id") or "",
        "total_logs": total_logs,
        "gps_logs_count": gps_logs_count,
        "latest_gps_attlog": latest_gps_doc[0].get("attlog") if latest_gps_doc else "",
        "earliest_attlog": earliest_doc[0].get("attlog") if earliest_doc else "",
        "latest_attlog": latest_doc[0].get("attlog") if latest_doc else "",
        "skipped_nonempty_count": skipped_nonempty_count,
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

    dev_token = (body.get("dev_api_token") or "").strip()
    dev_cloud = (body.get("dev_cloud_id") or "").strip()

    update = {
        "fingerspot_api_key": apikey,
        "fingerspot_enabled": enabled,
        "fingerspot_auto_ack": auto_ack,
        "fingerspot_sync_interval": interval,
        "fingerspot_jam_masuk_default": jam_default,
        "fingerspot_dev_api_token": dev_token,
        "fingerspot_dev_cloud_id": dev_cloud,
    }
    if apikey:
        info = await _fingerspot_check_apikey(apikey)
        update.update({
            "fingerspot_company_id": info["company_id"],
            "fingerspot_company_name": info["company_name"],
            "fingerspot_device_port": info["device_port"],
            "fingerspot_due_date": info["due_date"],
            "fingerspot_limit_push_server": info["limit_push_server"],
            "fingerspot_limit_push_server_gps": info["limit_push_server_gps"],
        })
    else:
        if not (dev_token and dev_cloud):
            update["fingerspot_enabled"] = False

    await db.settings.update_one({"_id": "app"}, {"$set": update}, upsert=True)
    return await get_fingerspot_config(user)


@api_router.post("/presensi/fingerspot/test-pull")
async def test_fingerspot_pull(user: UserOut = Depends(require_admin)):
    """Diagnostic check against fingerspot.io check_apikey_fps and fdevice.com/cronjob/fps without altering queue."""
    st = await db.settings.find_one({"_id": "app"}) or {}
    apikey = (st.get("fingerspot_api_key") or FINGERSPOT_API_KEY or "").strip()
    if not apikey:
        raise HTTPException(status_code=400, detail="API Key Fingerspot.io belum diisi")
    api_info = await _fingerspot_check_apikey(apikey)
    port = int(api_info.get("device_port") or st.get("fingerspot_device_port") or 8010)
    await db.settings.update_one({"_id": "app"}, {"$set": {
        "fingerspot_company_id": api_info.get("company_id") or "",
        "fingerspot_company_name": api_info.get("company_name") or "",
        "fingerspot_device_port": port,
        "fingerspot_due_date": api_info.get("due_date") or "",
        "fingerspot_limit_push_server": int(api_info.get("limit_push_server") or 0),
        "fingerspot_limit_push_server_gps": int(api_info.get("limit_push_server_gps") or 0),
    }}, upsert=True)
    payload, used_port, fetch_err, probes = await _fetch_fps_cronjob(apikey, port, return_probes=True)
    attlog = (payload or {}).get("attlog") if (payload or {}).get("attlog") is not None else ((payload or {}).get("data") or (payload or {}).get("result") or (payload or {}).get("rows") or [])
    attlog_list = attlog if isinstance(attlog, list) else ([attlog] if attlog else [])
    qids = _extract_fps_qids((payload or {}).get("quee_id"), payload=payload if isinstance(payload, dict) else None, items=attlog_list)
    if len(attlog_list) == 0 and payload is not None:
        await db.settings.update_one({"_id": "app"}, {"$set": {
            "fingerspot_last_skipped_sample": "",
            "fingerspot_last_skipped_quee_id": "",
            "fingerspot_last_skipped_payload_keys": "",
            "fingerspot_last_ack_error": "",
        }}, upsert=True)
    latest_saved = await db.fingerspot_logs.find({}, {"_id": 0, "attlog": 1, "pin": 1}).sort("attlog", -1).limit(1).to_list(1)
    return {
        "api_info": api_info,
        "used_port": used_port,
        "fetch_error": fetch_err,
        "probes": probes,
        "latest_saved_attlog": latest_saved[0].get("attlog") if latest_saved else "",
        "fps_success": (payload or {}).get("success") if payload else False,
        "fps_message": (payload or {}).get("message") if payload else (fetch_err or "Tidak ada respon"),
        "attlog_count": len(attlog_list),
        "quee_id": ",".join(qids) if qids else None,
        "sample_item": attlog_list[0] if attlog_list else None,
        "raw_payload_keys": sorted(list(payload.keys())) if isinstance(payload, dict) else [],
        "raw_payload": {k: v for k, v in (payload or {}).items() if k != "apikey"} if isinstance(payload, dict) else payload,
    }


@api_router.post("/presensi/fingerspot/ack-stuck")
async def ack_stuck_fingerspot_queue(body: dict, user: UserOut = Depends(require_admin)):
    """Explicitly ACK a stuck quee_id after inspection, then immediately run sync to drain subsequent items."""
    st = await db.settings.find_one({"_id": "app"}) or {}
    apikey = (st.get("fingerspot_api_key") or FINGERSPOT_API_KEY or "").strip()
    if not apikey:
        raise HTTPException(status_code=400, detail="API Key Fingerspot.io belum diisi")
    port = int(st.get("fingerspot_device_port") or 8010)
    qids = _extract_fps_qids(body.get("quee_id") or st.get("fingerspot_last_skipped_quee_id"))
    if not qids:
        raise HTTPException(status_code=400, detail="quee_id wajib diisi (Server Fingerspot tidak menyertakan quee_id)")
    acked = 0
    errors = []
    for qid in dict.fromkeys(qids):
        ok, detail = await _fingerspot_ack(apikey, port, qid)
        if ok:
            acked += 1
        else:
            errors.append(detail)
    if acked == 0:
        raise HTTPException(status_code=502, detail=f"Gagal mengirim ACK fps_response ke fdevice.com ({'; '.join(errors)})")
    await db.settings.update_one({"_id": "app"}, {"$set": {
        "fingerspot_last_skipped_sample": "",
        "fingerspot_last_skipped_quee_id": "",
        "fingerspot_last_skipped_payload_keys": "",
        "fingerspot_last_ack_error": "",
    }}, upsert=True)
    sync_res = await _fingerspot_sync_once()
    return {"acked": acked, "sync": sync_res}


@api_router.post("/presensi/fingerspot/pull-attlog")
async def pull_fingerspot_developer_attlog(body: dict, user: UserOut = Depends(require_admin)):
    """Backfill/pull attendance logs directly from developer.fingerspot.io/api/get_attlog for a date range."""
    st = await db.settings.find_one({"_id": "app"}) or {}
    token = (body.get("dev_api_token") or st.get("fingerspot_dev_api_token") or "").strip()
    cloud_raw = body.get("dev_cloud_id") or st.get("fingerspot_dev_cloud_id") or ""
    cids = [c.strip() for c in str(cloud_raw).split(",") if c.strip()]
    if not token or not cids:
        raise HTTPException(status_code=400, detail="API Token developer.fingerspot.io dan Cloud ID wajib diisi")
    wib_today = datetime.now(timezone(timedelta(hours=7))).date()
    start_date = (body.get("start_date") or (wib_today - timedelta(days=7)).isoformat()).strip()[:10]
    end_date = (body.get("end_date") or wib_today.isoformat()).strip()[:10]

    # Persist token & cloud_id if submitted directly from form
    await db.settings.update_one({"_id": "app"}, {"$set": {
        "fingerspot_dev_api_token": token,
        "fingerspot_dev_cloud_id": ", ".join(cids),
    }}, upsert=True)

    res = await _pull_developer_attlog(token, cids, start_date, end_date)
    if not res.get("ok") and not res.get("saved"):
        raise HTTPException(status_code=502, detail=f"Gagal tarik data dari developer.fingerspot.io: {res.get('error')}")
    reproc = await _reprocess_fingerspot_logs(st.get("fingerspot_jam_masuk_default") or "07:30")
    return {
        "ok": True,
        "saved": res.get("saved", 0),
        "error": res.get("error", ""),
        "start_date": start_date,
        "end_date": end_date,
        **reproc,
    }


@api_router.api_route("/presensi/fingerspot/webhook", methods=["GET", "HEAD"])
async def fingerspot_webhook_verify():
    """Health/verification endpoint when Fingerspot.io probes Webhook URL."""
    return {"ok": True, "service": "HRMS Fingerspot Webhook Ready"}


@api_router.post("/presensi/fingerspot/webhook")
async def fingerspot_webhook_receiver(request: Request, token: Optional[str] = Query(None)):
    """Receive real-time attlog webhooks from fingerspot.io / developer.fingerspot.io."""
    if CRON_SECRET and token and not hmac.compare_digest(token, CRON_SECRET):
        raise HTTPException(status_code=401, detail="Token webhook tidak valid")
    body = None
    try:
        body = await request.json()
    except Exception:
        try:
            form = await request.form()
            raw_form = dict(form)
            if isinstance(raw_form.get("data"), str):
                import json as _json
                body = _json.loads(raw_form["data"])
            elif isinstance(raw_form.get("payload"), str):
                import json as _json
                body = _json.loads(raw_form["payload"])
            elif raw_form:
                body = raw_form
        except Exception:
            body = None
    if body is None:
        raise HTTPException(status_code=400, detail="Payload JSON/Form webhook tidak valid")

    raw_items: list[dict] = []
    if isinstance(body, list):
        raw_items = [x for x in body if isinstance(x, dict)]
    elif isinstance(body, dict):
        if body.get("type") and str(body.get("type")).strip().lower() not in ("attlog", "gps", "attlog_gps", "scanlog") and isinstance(body.get("data"), dict):
            return {"ok": True, "ignored_type": body.get("type"), "saved": 0}
        cloud_parent = str(body.get("cloud_id") or body.get("sn") or "").strip()
        if isinstance(body.get("data"), dict):
            d_item = dict(body["data"])
            if cloud_parent and not d_item.get("cloud_id"):
                d_item["cloud_id"] = cloud_parent
            raw_items = [d_item]
        elif isinstance(body.get("data"), list):
            for x in body["data"]:
                if isinstance(x, dict):
                    d_item = dict(x)
                    if cloud_parent and not d_item.get("cloud_id"):
                        d_item["cloud_id"] = cloud_parent
                    raw_items.append(d_item)
        elif isinstance(body.get("attlog"), list):
            raw_items = [x for x in body["attlog"] if isinstance(x, dict)]
        elif body.get("pin") or body.get("PIN"):
            raw_items = [body]

    now_iso = datetime.now(timezone.utc).isoformat()
    saved = 0
    for item in raw_items:
        pin, attlog_str, dt, cloud_id = _extract_fps_item(item)
        if not pin or not dt:
            continue
        lat_val = str(item.get("latitude") or "").strip()
        lon_val = str(item.get("longitude") or "").strip()
        if (not lat_val or not lon_val) and item.get("lat_long") and "," in str(item.get("lat_long")):
            parts_ll = [p.strip() for p in str(item.get("lat_long")).split(",", 1)]
            if len(parts_ll) == 2:
                lat_val = lat_val or parts_ll[0]
                lon_val = lon_val or parts_ll[1]
        await db.fingerspot_logs.update_one(
            {"pin": pin, "attlog": attlog_str, "cloud_id": cloud_id},
            {
                "$set": {
                    "tanggal": dt.date().isoformat(),
                    "jam": dt.strftime("%H:%M"),
                    "verify": item.get("verify"),
                    "status_scan": item.get("status_scan") if item.get("status_scan") is not None else item.get("status"),
                    "latitude": lat_val,
                    "longitude": lon_val,
                    "address": str(item.get("address") or item.get("location") or "").strip(),
                    "synced_at": now_iso,
                },
                "$setOnInsert": {"id": str(uuid.uuid4()), "matched": False, "pegawai_id": ""},
            },
            upsert=True,
        )
        saved += 1

    st = await db.settings.find_one({"_id": "app"}) or {}
    reproc = await _reprocess_fingerspot_logs(st.get("fingerspot_jam_masuk_default") or "07:30") if saved else {"processed_days": 0}
    await db.settings.update_one({"_id": "app"}, {"$set": {
        "fingerspot_last_webhook_at": now_iso,
        "fingerspot_last_webhook_info": f"Tersimpan {saved} log scan, {reproc.get('processed_days', 0)} hari presensi diproses",
    }}, upsert=True)
    return {"ok": True, "saved": saved, **reproc}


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
async def list_fingerspot_logs(
    limit: int = Query(100, ge=1, le=500),
    source: str = Query("all"),
    user: UserOut = Depends(require_admin_or_viewer),
):
    q_log: dict = {}
    if source == "gps":
        q_log = {"$or": [{"verify": 5}, {"verify": "5"}, {"latitude": {"$nin": ["", None]}}, {"longitude": {"$nin": ["", None]}}, {"address": {"$nin": ["", None]}}]}
    elif source == "unmatched":
        q_log = {"matched": False}
    logs = await db.fingerspot_logs.find(q_log, {"_id": 0}).sort("attlog", -1).limit(limit).to_list(limit)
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
async def lateness_monthly(bulan: str, user: UserOut = Depends(require_admin_or_viewer)):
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
async def lateness_export(bulan: str, user: UserOut = Depends(require_admin_or_viewer)):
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


def _is_disiplin(nama: str, kategori: Optional[str] = None) -> bool:
    if str(kategori or "").strip().lower() == "khusus":
        return False
    s = re.sub(r"\s+", " ", (nama or "").strip().lower())
    if not s or "kesiapsiagaan" in s:
        return False
    if any(k in s for k in ("kehadiran", "keterlambatan")):
        return True
    return s in ("disiplin", "kedisiplinan", "disiplin pegawai", "kedisiplinan pegawai")


def _sync_tier2_disiplin_from_kabid(aspek_list: Optional[list], nilai_disiplin: float) -> list:
    if not aspek_list:
        return []
    out = []
    for a in aspek_list:
        if not isinstance(a, dict):
            continue
        item = {**a}
        if nilai_disiplin > 0 and _is_disiplin(item.get("nama", ""), item.get("kategori")):
            item["nilai"] = float(nilai_disiplin)
        out.append(item)
    return out


async def _aspek_nilai(given: Optional[list], allow_skip_disiplin: bool = False, jabatan: Optional[str] = None) -> list:
    st = await db.settings.find_one({"_id": "app"}) or {}
    umum, khusus = _aspek_for_jabatan(st, jabatan)
    nilai = {a.get("nama"): a.get("nilai") for a in (given or []) if isinstance(a, dict)}
    try:
        aspek = (
            [{"nama": n, "nilai": float(nilai.get(n) or 0), "kategori": "umum"} for n in umum]
            + [{"nama": n, "nilai": float(nilai.get(n) or 0), "kategori": "khusus"} for n in khusus]
        )
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="Nilai aspek harus angka")
    for a in aspek:
        if allow_skip_disiplin and _is_disiplin(a["nama"], a.get("kategori")) and a["nilai"] == 0:
            continue
        if not 1 <= a["nilai"] <= 10:
            raise HTTPException(status_code=400, detail=f"Aspek '{a['nama']}' wajib dinilai dengan skala 1-10")
    return aspek


def _weighted_eval_avg(v_map: dict, kat_map: dict, bobot_umum: float, bobot_khusus: float) -> float:
    u_vals = [v for k, v in v_map.items() if v > 0 and kat_map.get(k) != "khusus"]
    k_vals = [v for k, v in v_map.items() if v > 0 and kat_map.get(k) == "khusus"]
    if u_vals and k_vals:
        raw_u = sum(u_vals) / len(u_vals)
        raw_k = sum(k_vals) / len(k_vals)
        return round(raw_u * (bobot_umum / 100.0) + raw_k * (bobot_khusus / 100.0), 2)
    if u_vals:
        return round(sum(u_vals) / len(u_vals), 2)
    if k_vals:
        return round(sum(k_vals) / len(k_vals), 2)
    return 0


def _compute_penilaian_scores(
    doc: dict,
    nilai_kegiatan: Optional[float] = None,
    bobot_umum: float = 60.0,
    bobot_khusus: float = 40.0,
    bobot_tier1: float = 70.0,
    bobot_tier2: float = 30.0,
) -> dict:
    v1_map = {a["nama"]: float(a.get("nilai", 0) or 0) for a in (doc.get("aspek_atasan") or []) if isinstance(a, dict)}
    v2_map = {a["nama"]: float(a.get("nilai", 0) or 0) for a in (doc.get("aspek_atasan_tidak_langsung") or []) if isinstance(a, dict)}
    kat_map: dict[str, str] = {}
    for a in (doc.get("aspek_atasan") or []) + (doc.get("aspek_atasan_tidak_langsung") or []):
        if isinstance(a, dict) and a.get("nama") and a.get("kategori") and a["nama"] not in kat_map:
            kat_map[a["nama"]] = str(a["kategori"]).strip().lower()
    dk = float(doc.get("nilai_disiplin_kabid") or 0)

    rata_atasan = _weighted_eval_avg(v1_map, kat_map, bobot_umum, bobot_khusus)
    rata_2 = _weighted_eval_avg(v2_map, kat_map, bobot_umum, bobot_khusus)

    all_names = list(dict.fromkeys(list(v1_map.keys()) + list(v2_map.keys())))
    umum_scores: list[float] = []
    khusus_scores: list[float] = []
    has_kegiatan_aspect = False
    has_disiplin_aspect = False
    for n in all_names:
        v1 = v1_map.get(n, 0)
        v2 = v2_map.get(n, 0)
        eval_val: Optional[float] = None
        if v1 > 0 and v2 > 0:
            eval_val = v1 * (bobot_tier1 / 100.0) + v2 * (bobot_tier2 / 100.0)
        elif v1 > 0:
            eval_val = v1
        elif v2 > 0:
            eval_val = v2

        parts = []
        if eval_val is not None:
            parts.append(eval_val)
        if _is_disiplin(n, kat_map.get(n)) and dk > 0:
            parts.append(dk)
            has_disiplin_aspect = True
        if "kegiatan yayasan" in n.lower() and nilai_kegiatan is not None:
            parts.append(float(nilai_kegiatan))
            has_kegiatan_aspect = True
        if parts:
            avg_item = sum(parts) / len(parts)
            if kat_map.get(n) == "khusus":
                khusus_scores.append(avg_item)
            else:
                umum_scores.append(avg_item)
    if dk > 0 and not has_disiplin_aspect:
        umum_scores.append(float(dk))
    if nilai_kegiatan is not None and not has_kegiatan_aspect:
        umum_scores.append(float(nilai_kegiatan))

    rata_umum = round(sum(umum_scores) / len(umum_scores), 2) if umum_scores else 0
    rata_khusus = round(sum(khusus_scores) / len(khusus_scores), 2) if khusus_scores else 0
    if umum_scores and khusus_scores:
        raw_umum = sum(umum_scores) / len(umum_scores)
        raw_khusus = sum(khusus_scores) / len(khusus_scores)
        rata_akhir = round(raw_umum * (bobot_umum / 100.0) + raw_khusus * (bobot_khusus / 100.0), 2)
    elif umum_scores:
        rata_akhir = rata_umum
    elif khusus_scores:
        rata_akhir = rata_khusus
    else:
        rata_akhir = 0
    return {
        "rata_atasan": rata_atasan,
        "rata_atasan_tidak_langsung": rata_2,
        "rata_umum": rata_umum,
        "rata_khusus": rata_khusus,
        "bobot_umum": bobot_umum,
        "bobot_khusus": bobot_khusus,
        "bobot_tier1": bobot_tier1,
        "bobot_tier2": bobot_tier2,
        "rata_akhir": rata_akhir,
    }


async def _score_penilaian_doc(doc: dict) -> dict:
    st = await db.settings.find_one({"_id": "app"}) or {}
    b_u, b_k = _penilaian_weights(st)
    b_t1, b_t2 = _penilaian_tier_weights(st)
    yr = _penilaian_year_of(doc)
    keg_map = await _kegiatan_summary_by_year({yr})
    kinfo = _kegiatan_emp_info(doc.get("pegawai_id") or "", yr, keg_map)
    return _compute_penilaian_scores(doc, kinfo["nilai"], b_u, b_k, b_t1, b_t2)


# ==================== KEGIATAN YAYASAN (Kehadiran 1 Tahun) ====================
@api_router.get("/kegiatan-yayasan")
async def list_kegiatan_yayasan(tahun: Optional[int] = None, user: UserOut = Depends(current_user)):
    q = {"tahun": int(tahun)} if tahun else {}
    docs = await db.kegiatan_yayasan.find(q, {"_id": 0}).sort([("tanggal", 1), ("created_at", 1)]).to_list(1000)
    for d in docs:
        hadir_ids = list(dict.fromkeys(d.get("peserta_hadir") or []))
        d["peserta_hadir"] = hadir_ids
        d["total_hadir"] = len(hadir_ids)
    return docs


@api_router.post("/kegiatan-yayasan")
async def create_kegiatan_yayasan(body: dict, user: UserOut = Depends(require_admin)):
    nama = str(body.get("nama") or "").strip()
    tanggal = str(body.get("tanggal") or "").strip()
    if not nama:
        raise HTTPException(status_code=400, detail="Nama kegiatan wajib diisi")
    parsed = _parse_date_str(tanggal)
    if not parsed:
        raise HTTPException(status_code=400, detail="Tanggal kegiatan wajib diisi dengan format YYYY-MM-DD")
    tahun = int(body.get("tahun") or parsed.year)
    peserta = list(dict.fromkeys(str(x) for x in (body.get("peserta_hadir") or []) if x))
    doc = {
        "id": str(uuid.uuid4()),
        "nama": nama,
        "tanggal": parsed.isoformat(),
        "tahun": tahun,
        "keterangan": str(body.get("keterangan") or "").strip(),
        "peserta_hadir": peserta,
        "created_by": user.user_id,
        "created_by_name": user.name,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.kegiatan_yayasan.insert_one(doc)
    doc.pop("_id", None)
    doc["total_hadir"] = len(peserta)
    return doc


@api_router.put("/kegiatan-yayasan/{keg_id}")
async def update_kegiatan_yayasan(keg_id: str, body: dict, user: UserOut = Depends(require_admin)):
    existing = await db.kegiatan_yayasan.find_one({"id": keg_id}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Kegiatan tidak ditemukan")
    updates: dict = {"updated_at": datetime.now(timezone.utc).isoformat()}
    if "nama" in body:
        nama = str(body.get("nama") or "").strip()
        if not nama:
            raise HTTPException(status_code=400, detail="Nama kegiatan wajib diisi")
        updates["nama"] = nama
    if "tanggal" in body:
        parsed = _parse_date_str(body.get("tanggal"))
        if not parsed:
            raise HTTPException(status_code=400, detail="Format tanggal kegiatan tidak valid")
        updates["tanggal"] = parsed.isoformat()
    if "tahun" in body and body.get("tahun"):
        updates["tahun"] = int(body["tahun"])
    if "keterangan" in body:
        updates["keterangan"] = str(body.get("keterangan") or "").strip()
    if "peserta_hadir" in body:
        updates["peserta_hadir"] = list(dict.fromkeys(str(x) for x in (body.get("peserta_hadir") or []) if x))
    await db.kegiatan_yayasan.update_one({"id": keg_id}, {"$set": updates})
    merged = {**existing, **updates}
    merged["total_hadir"] = len(merged.get("peserta_hadir") or [])
    return merged


@api_router.put("/kegiatan-yayasan/{keg_id}/kehadiran")
async def save_kegiatan_kehadiran(keg_id: str, body: dict, user: UserOut = Depends(require_admin)):
    existing = await db.kegiatan_yayasan.find_one({"id": keg_id}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Kegiatan tidak ditemukan")
    peserta = list(dict.fromkeys(str(x) for x in (body.get("peserta_hadir") or []) if x))
    await db.kegiatan_yayasan.update_one(
        {"id": keg_id},
        {"$set": {
            "peserta_hadir": peserta,
            "attendance_updated_by": user.name,
            "attendance_updated_at": datetime.now(timezone.utc).isoformat(),
        }},
    )
    return {"ok": True, "id": keg_id, "peserta_hadir": peserta, "total_hadir": len(peserta)}


@api_router.delete("/kegiatan-yayasan/{keg_id}")
async def delete_kegiatan_yayasan(keg_id: str, user: UserOut = Depends(require_admin)):
    res = await db.kegiatan_yayasan.delete_one({"id": keg_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Kegiatan tidak ditemukan")
    return {"ok": True}


@api_router.get("/kegiatan-yayasan/rekap")
async def rekap_kegiatan_yayasan(tahun: Optional[int] = None, user: UserOut = Depends(current_user)):
    yr = int(tahun or datetime.now(timezone(timedelta(hours=7))).year)
    proj = {"_id": 0, "id": 1, "nama": 1, "nip": 1, "unit": 1, "jabatan": 1, "status_aktif": 1}
    if user.role in HR_ROLES:
        emps = await db.employees.find({"status_aktif": {"$ne": "resign"}}, proj).sort("nama", 1).to_list(5000)
    elif user.employee_id:
        direct_ids, indirect_ids, assigned_ids = await _penilaian_visible_emp_ids(user.employee_id)
        allowed_ids = sorted({user.employee_id} | set(direct_ids) | set(indirect_ids) | set(assigned_ids))
        emps = await db.employees.find({"id": {"$in": allowed_ids}}, proj).sort("nama", 1).to_list(5000)
    else:
        return {"tahun": yr, "total_kegiatan": 0, "data": []}
    keg_map = await _kegiatan_summary_by_year({yr})
    tot, counts = keg_map.get(yr, (0, {}))
    rows = []
    for e in emps:
        info = _kegiatan_emp_info(e["id"], yr, keg_map)
        rows.append({
            **e,
            "hadir_count": info["hadir"],
            "total_kegiatan": info["total"],
            "tidak_hadir_count": max(0, info["total"] - info["hadir"]),
            "persen": info["persen"],
            "nilai": info["nilai"],
        })
    return {"tahun": yr, "total_kegiatan": tot, "data": rows}


@api_router.post("/penilaian")
async def create_penilaian(body: dict, background: BackgroundTasks, user: UserOut = Depends(current_user)):
    pegawai_id = body.get("pegawai_id")
    if not pegawai_id: raise HTTPException(status_code=400, detail="Pegawai wajib diisi")
    emp = await db.employees.find_one({"id": pegawai_id}, {"_id": 0})
    if not emp: raise HTTPException(status_code=404, detail="Pegawai tidak ditemukan")
    if user.role != "kabid_sdm" and (not user.employee_id or emp.get("atasan_langsung") != user.employee_id):
        raise HTTPException(status_code=403, detail="Bukan atasan langsung pegawai ini")
    is_kabid = user.role == "kabid_sdm"
    raw_aspek = body.get("aspek") or []
    has_non_disc_input = any(
        isinstance(a, dict) and not _is_disiplin(a.get("nama", ""), a.get("kategori")) and float(a.get("nilai") or 0) > 0
        for a in raw_aspek
        if str(a.get("nilai") or "").strip() not in ("", "0", "0.0")
    )
    disiplin_only_mode = is_kabid and (body.get("mode") == "disiplin_only" or not has_non_disc_input)
    if disiplin_only_mode:
        try:
            explicit_disc = float(body.get("nilai_disiplin") or 0)
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail="Nilai kedisiplinan harus angka")
        aspek_disc = 0.0
        for a in raw_aspek:
            if isinstance(a, dict) and _is_disiplin(a.get("nama", ""), a.get("kategori")):
                try:
                    val = float(a.get("nilai") or 0)
                except (TypeError, ValueError):
                    raise HTTPException(status_code=400, detail="Nilai kedisiplinan harus angka")
                if val > 0:
                    aspek_disc = val
                    break
        disiplin_val = explicit_disc if explicit_disc > 0 else aspek_disc
        if not 1 <= disiplin_val <= 10:
            raise HTTPException(status_code=400, detail="Nilai Kedisiplinan & Kehadiran wajib diisi dengan skala 1-10")
        aspek = []
    else:
        aspek = await _aspek_nilai(raw_aspek, allow_skip_disiplin=not is_kabid, jabatan=emp.get("jabatan"))
        disiplin_val = next((float(a["nilai"]) for a in aspek if _is_disiplin(a["nama"], a.get("kategori")) and float(a["nilai"]) > 0), 0) if is_kabid else 0

    now_utc = datetime.now(timezone.utc)
    default_acad_year = now_utc.year if now_utc.month >= 7 else now_utc.year - 1
    tahun = int(body.get("tahun") or default_acad_year)
    triwulan = str(body.get("triwulan") or "").strip().upper()
    t_mulai = str(body.get("tanggal_mulai") or "").strip()
    t_selesai = str(body.get("tanggal_selesai") or "").strip()
    if triwulan in ("TW1", "TW2", "TW3", "TW4", "1", "2", "3", "4", "Q1", "Q2", "Q3", "Q4"):
        d1, d2 = _triwulan_dates(triwulan, tahun)
        if not t_mulai: t_mulai = d1
        if not t_selesai: t_selesai = d2
        triwulan = f"TW{triwulan[-1]}"
    if t_mulai and not re.match(r"^\d{4}-\d{2}-\d{2}$", t_mulai):
        raise HTTPException(status_code=400, detail="Format tanggal mulai penilaian harus YYYY-MM-DD")
    if t_selesai and not re.match(r"^\d{4}-\d{2}-\d{2}$", t_selesai):
        raise HTTPException(status_code=400, detail="Format tanggal selesai penilaian harus YYYY-MM-DD")
    if t_mulai and t_selesai and t_mulai > t_selesai:
        raise HTTPException(status_code=400, detail="Tanggal mulai penilaian tidak boleh melebihi tanggal akhir")

    default_periode = f"TA {tahun}/{tahun + 1} - {triwulan}" if triwulan in ("TW1", "TW2", "TW3", "TW4") else f"TA {tahun}/{tahun + 1}"
    periode = (str(body.get("periode") or "").strip()) or default_periode

    locked_periods = await _locked_period_keys()
    eff_tw = triwulan or "CUSTOM"
    if (tahun, eff_tw) in locked_periods:
        raise HTTPException(status_code=403, detail=f"Masa penilaian {periode} sudah dikunci oleh Kabid SDM")

    existing_any = await db.penilaian.find_one(
        {"pegawai_id": pegawai_id, "periode": periode},
        {"_id": 0},
    )
    if existing_any:
        if _is_penilaian_locked(existing_any, locked_periods):
            raise HTTPException(status_code=403, detail="Penilaian ini sudah dikunci oleh Kabid SDM")
        if _is_penilaian_approved(existing_any):
            raise HTTPException(status_code=403, detail="Penilaian sudah berstatus Approved/Disetujui. Batalkan persetujuan terlebih dahulu jika ingin mengubah nilai.")
        if disiplin_only_mode:
            catatan_disc = str(body.get("catatan_disiplin") or body.get("catatan") or "").strip()
            now_iso = datetime.now(timezone.utc).isoformat()
            synced_t2 = _sync_tier2_disiplin_from_kabid(existing_any.get("aspek_atasan_tidak_langsung"), disiplin_val)
            merged_doc = {
                **existing_any,
                "tahun": tahun,
                "triwulan": triwulan or existing_any.get("triwulan") or "CUSTOM",
                "tanggal_mulai": t_mulai or existing_any.get("tanggal_mulai", ""),
                "tanggal_selesai": t_selesai or existing_any.get("tanggal_selesai", ""),
                "nilai_disiplin_kabid": disiplin_val,
                "catatan_disiplin_kabid": catatan_disc,
                "disiplin_by": user.user_id,
                "disiplin_name": user.name,
                "disiplin_at": now_iso,
            }
            if synced_t2:
                merged_doc["aspek_atasan_tidak_langsung"] = synced_t2
            merged_doc.update(await _score_penilaian_doc(merged_doc))
            await db.penilaian.update_one({"id": existing_any["id"]}, {"$set": merged_doc})
            return merged_doc
        merged_doc = {
            **existing_any,
            "tahun": tahun,
            "triwulan": triwulan or existing_any.get("triwulan") or "CUSTOM",
            "tanggal_mulai": t_mulai or existing_any.get("tanggal_mulai", ""),
            "tanggal_selesai": t_selesai or existing_any.get("tanggal_selesai", ""),
            "aspek_atasan": aspek,
            "catatan_atasan": body.get("catatan", ""),
            "atasan_by": existing_any.get("atasan_by") or user.user_id,
            "atasan_name": existing_any.get("atasan_name") or user.name,
            "atasan_at": datetime.now(timezone.utc).isoformat(),
            "status": "selesai" if existing_any.get("aspek_atasan_tidak_langsung") else "penilaian_1_selesai",
        }
        if is_kabid and disiplin_val > 0:
            merged_doc["nilai_disiplin_kabid"] = disiplin_val
            merged_doc["catatan_disiplin_kabid"] = body.get("catatan_disiplin", "")
            merged_doc["disiplin_by"] = user.user_id
            merged_doc["disiplin_name"] = user.name
            merged_doc["disiplin_at"] = datetime.now(timezone.utc).isoformat()
            synced_t2 = _sync_tier2_disiplin_from_kabid(existing_any.get("aspek_atasan_tidak_langsung"), disiplin_val)
            if synced_t2:
                merged_doc["aspek_atasan_tidak_langsung"] = synced_t2
        merged_doc.update(await _score_penilaian_doc(merged_doc))
        await db.penilaian.update_one({"id": existing_any["id"]}, {"$set": merged_doc})
        return merged_doc

    if disiplin_only_mode:
        catatan_disc = str(body.get("catatan_disiplin") or body.get("catatan") or "").strip()
        now_iso = datetime.now(timezone.utc).isoformat()
        doc = {
            "id": str(uuid.uuid4()),
            "pegawai_id": pegawai_id,
            "periode": periode,
            "tahun": tahun,
            "triwulan": triwulan or "CUSTOM",
            "tanggal_mulai": t_mulai,
            "tanggal_selesai": t_selesai,
            "aspek_atasan": [],
            "rata_atasan": 0,
            "catatan_atasan": "",
            "atasan_by": "", "atasan_name": "", "atasan_at": "",
            "aspek_atasan_tidak_langsung": [],
            "rata_atasan_tidak_langsung": 0,
            "catatan_atasan_tidak_langsung": "",
            "nilai_disiplin_kabid": disiplin_val,
            "catatan_disiplin_kabid": catatan_disc,
            "disiplin_by": user.user_id,
            "disiplin_name": user.name,
            "disiplin_at": now_iso,
            "rata_akhir": 0,
            "status": "menunggu_tier_1",
            "created_at": now_iso,
        }
        doc.update(await _score_penilaian_doc(doc))
        await db.penilaian.insert_one(doc)
        doc.pop("_id", None)
        return doc

    doc = {
        "id": str(uuid.uuid4()),
        "pegawai_id": pegawai_id,
        "periode": periode,
        "tahun": tahun,
        "triwulan": triwulan or "CUSTOM",
        "tanggal_mulai": t_mulai,
        "tanggal_selesai": t_selesai,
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
    doc.update(await _score_penilaian_doc(doc))
    await db.penilaian.insert_one(doc)
    doc.pop("_id", None)
    background.add_task(_notify_tier2, emp, doc)
    return doc


async def _notify_tier2(emp: dict, pen: dict):
    """Email the assigned Tier-2 evaluator (or indirect boss) that a penilaian awaits them."""
    if not await _email_configured():
        return
    target_id = (emp.get("penilai_tier2") or "") or await _indirect_boss_id(emp)
    if not target_id:
        return
    t = await db.employees.find_one({"id": target_id}, {"_id": 0})
    to_email = await _resolve_emp_email(t) if t else ""
    if not t or not to_email:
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
    await send_email(to=to_email, subject=subject, html=html)


@api_router.get("/reports/penilaian-recap")
async def penilaian_recap(periode: Optional[str] = None, tahun: Optional[int] = None,
                          triwulan: Optional[str] = None, user: UserOut = Depends(current_user)):
    """Rekap penilaian: Kabid SDM melihat seluruh pegawai; penilai hanya melihat bawahan langsung & tidak langsung yang ditetapkan."""
    proj = {"_id": 0, "id": 1, "nama": 1, "nip": 1, "unit": 1, "jabatan": 1}
    if user.role in ("kabid_sdm", "viewer"):
        emps = await db.employees.find({}, proj).sort("nama", 1).to_list(5000)
        scope = "all"
    elif user.employee_id:
        direct_ids, indirect_ids, assigned_ids = await _penilaian_visible_emp_ids(user.employee_id)
        allowed_ids = sorted(set(direct_ids) | set(indirect_ids) | set(assigned_ids))
        if not allowed_ids:
            return {"scope": "none", "data": []}
        emps = await db.employees.find({"id": {"$in": allowed_ids}}, proj).sort("nama", 1).to_list(5000)
        scope = "bawahan"
    else:
        return {"scope": "none", "data": []}
    ids = [e["id"] for e in emps]
    q = {"pegawai_id": {"$in": ids}}
    if periode:
        q["periode"] = periode
    if tahun:
        q["tahun"] = int(tahun)
    if triwulan:
        q["triwulan"] = triwulan.strip().upper()
    pens = await db.penilaian.find(q, {"_id": 0}).sort("created_at", -1).to_list(20000)
    if user.role != "kabid_sdm" and user.employee_id:
        pens = [p for p in pens if not (p.get("pegawai_id") == user.employee_id and not _is_penilaian_approved(p))]
    latest: dict = {}
    for p in pens:
        latest.setdefault(p["pegawai_id"], p)
    now_yr = datetime.now(timezone(timedelta(hours=7))).year
    keg_years = {int(tahun) if tahun else _penilaian_year_of(p) for p in latest.values()} | {int(tahun) if tahun else now_yr}
    keg_map = await _kegiatan_summary_by_year(keg_years)
    st_app = await db.settings.find_one({"_id": "app"}) or {}
    b_u, b_k = _penilaian_weights(st_app)
    b_t1, b_t2 = _penilaian_tier_weights(st_app)
    data = []
    for e in emps:
        p = latest.get(e["id"])
        yr_num = _penilaian_year_of(p) if p else (int(tahun) if tahun else now_yr)
        kinfo = _kegiatan_emp_info(e["id"], yr_num, keg_map)
        sc = _compute_penilaian_scores(p, kinfo["nilai"], b_u, b_k, b_t1, b_t2) if p else None
        data.append({**e,
                     "periode": p.get("periode") if p else None,
                     "rata_atasan": sc["rata_atasan"] if sc else None,
                     "rata_atasan_tidak_langsung": sc["rata_atasan_tidak_langsung"] if sc else None,
                     "nilai_disiplin_kabid": p.get("nilai_disiplin_kabid") if p else None,
                     "kegiatan_yayasan": kinfo,
                     "rata_umum": sc["rata_umum"] if sc else None,
                     "rata_khusus": sc["rata_khusus"] if sc else None,
                     "bobot_umum": b_u,
                     "bobot_khusus": b_k,
                     "bobot_tier1": b_t1,
                     "bobot_tier2": b_t2,
                     "rata_akhir": sc["rata_akhir"] if sc else None,
                     "is_approved": _is_penilaian_approved(p) if p else False,
                     "status": p.get("status") if p else None})
    data.sort(key=lambda x: (x["rata_akhir"] is None, -(x["rata_akhir"] or 0)))
    return {"scope": scope, "data": data}


@api_router.post("/penilaian/tier2")
async def create_or_fill_penilaian_tier2(body: dict, user: UserOut = Depends(current_user)):
    """Penilai Tier 2 dapat langsung menilai pegawai target Tier 2 (melanjutkan Tier 1 jika ada, atau membuat baru menunggu Tier 1)."""
    pegawai_id = body.get("pegawai_id")
    if not pegawai_id:
        raise HTTPException(status_code=400, detail="Pegawai wajib diisi")
    emp = await db.employees.find_one({"id": pegawai_id}, {"_id": 0})
    if not emp:
        raise HTTPException(status_code=404, detail="Pegawai tidak ditemukan")
    indirect = await _indirect_boss_id(emp)
    tier2_target = (emp.get("penilai_tier2") or "") or indirect
    if user.role != "kabid_sdm" and not (user.employee_id and tier2_target == user.employee_id):
        raise HTTPException(status_code=403, detail="Hanya penilai Tier 2 yang ditunjuk/atasan tidak langsung/Kabid SDM")

    is_kabid = user.role == "kabid_sdm"
    now_utc = datetime.now(timezone.utc)
    default_acad_year = now_utc.year if now_utc.month >= 7 else now_utc.year - 1
    tahun = int(body.get("tahun") or default_acad_year)
    triwulan = str(body.get("triwulan") or "").strip().upper()
    t_mulai = str(body.get("tanggal_mulai") or "").strip()
    t_selesai = str(body.get("tanggal_selesai") or "").strip()
    if triwulan in ("TW1", "TW2", "TW3", "TW4", "1", "2", "3", "4", "Q1", "Q2", "Q3", "Q4"):
        d1, d2 = _triwulan_dates(triwulan, tahun)
        if not t_mulai: t_mulai = d1
        if not t_selesai: t_selesai = d2
        triwulan = f"TW{triwulan[-1]}"
    if t_mulai and not re.match(r"^\d{4}-\d{2}-\d{2}$", t_mulai):
        raise HTTPException(status_code=400, detail="Format tanggal mulai penilaian harus YYYY-MM-DD")
    if t_selesai and not re.match(r"^\d{4}-\d{2}-\d{2}$", t_selesai):
        raise HTTPException(status_code=400, detail="Format tanggal selesai penilaian harus YYYY-MM-DD")
    if t_mulai and t_selesai and t_mulai > t_selesai:
        raise HTTPException(status_code=400, detail="Tanggal mulai penilaian tidak boleh melebihi tanggal akhir")

    default_periode = f"TA {tahun}/{tahun + 1} - {triwulan}" if triwulan in ("TW1", "TW2", "TW3", "TW4") else f"TA {tahun}/{tahun + 1}"
    periode = (str(body.get("periode") or "").strip()) or default_periode

    locked_periods = await _locked_period_keys()
    eff_tw = triwulan or "CUSTOM"
    if (tahun, eff_tw) in locked_periods:
        raise HTTPException(status_code=403, detail=f"Masa penilaian {periode} sudah dikunci oleh Kabid SDM")

    existing = None
    if body.get("penilaian_id"):
        existing = await db.penilaian.find_one({"id": body["penilaian_id"]}, {"_id": 0})
    if not existing:
        existing = await db.penilaian.find_one(
            {"pegawai_id": pegawai_id, "periode": periode, "status": {"$ne": "selesai"}},
            {"_id": 0},
        )
    dk_existing = float((existing or {}).get("nilai_disiplin_kabid") or 0)
    aspek = await _aspek_nilai(
        body.get("aspek"),
        allow_skip_disiplin=(not is_kabid) or (dk_existing > 0),
        jabatan=emp.get("jabatan"),
    )
    if dk_existing > 0:
        aspek = _sync_tier2_disiplin_from_kabid(aspek, dk_existing)
    if existing:
        if _is_penilaian_locked(existing, locked_periods):
            raise HTTPException(status_code=403, detail="Penilaian ini sudah dikunci oleh Kabid SDM")
        if _is_penilaian_approved(existing):
            raise HTTPException(status_code=403, detail="Penilaian sudah berstatus Approved/Disetujui. Batalkan persetujuan terlebih dahulu jika ingin mengubah nilai.")
        has_t1 = bool(existing.get("aspek_atasan"))
        merged_doc = {
            **existing,
            "aspek_atasan_tidak_langsung": aspek,
            "catatan_atasan_tidak_langsung": body.get("catatan", ""),
            "atasan_tidak_langsung_by": user.user_id,
            "atasan_tidak_langsung_name": user.name,
            "atasan_tidak_langsung_at": datetime.now(timezone.utc).isoformat(),
            "status": "selesai" if has_t1 else "menunggu_tier_1",
        }
        if is_kabid:
            disiplin_val = next((float(a["nilai"]) for a in aspek if _is_disiplin(a["nama"]) and float(a["nilai"]) > 0), 0)
            if disiplin_val > 0 and not existing.get("nilai_disiplin_kabid"):
                merged_doc["nilai_disiplin_kabid"] = disiplin_val
                merged_doc["disiplin_by"] = user.user_id
                merged_doc["disiplin_name"] = user.name
                merged_doc["disiplin_at"] = datetime.now(timezone.utc).isoformat()
        merged_doc.update(await _score_penilaian_doc(merged_doc))
        await db.penilaian.update_one({"id": existing["id"]}, {"$set": merged_doc})
        return merged_doc

    disiplin_val = next((float(a["nilai"]) for a in aspek if _is_disiplin(a["nama"], a.get("kategori")) and float(a["nilai"]) > 0), 0) if is_kabid else 0
    doc = {
        "id": str(uuid.uuid4()),
        "pegawai_id": pegawai_id,
        "periode": periode,
        "tahun": tahun,
        "triwulan": triwulan or "CUSTOM",
        "tanggal_mulai": t_mulai,
        "tanggal_selesai": t_selesai,
        "aspek_atasan": [],
        "rata_atasan": 0,
        "catatan_atasan": "",
        "atasan_by": "", "atasan_name": "", "atasan_at": "",
        "aspek_atasan_tidak_langsung": aspek,
        "rata_atasan_tidak_langsung": 0,
        "catatan_atasan_tidak_langsung": body.get("catatan", ""),
        "atasan_tidak_langsung_by": user.user_id,
        "atasan_tidak_langsung_name": user.name,
        "atasan_tidak_langsung_at": datetime.now(timezone.utc).isoformat(),
        "nilai_disiplin_kabid": disiplin_val,
        "catatan_disiplin_kabid": "",
        "disiplin_by": user.user_id if disiplin_val > 0 else "",
        "disiplin_name": user.name if disiplin_val > 0 else "",
        "disiplin_at": datetime.now(timezone.utc).isoformat() if disiplin_val > 0 else "",
        "rata_akhir": 0,
        "status": "menunggu_tier_1",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    doc.update(await _score_penilaian_doc(doc))
    await db.penilaian.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api_router.put("/penilaian/{pid}/atasan")
async def update_penilaian_1(pid: str, body: dict, user: UserOut = Depends(current_user)):
    """Edit Tier 1 scores while the appraisal period is not locked by Kabid SDM."""
    p = await db.penilaian.find_one({"id": pid}, {"_id": 0})
    if not p:
        raise HTTPException(status_code=404, detail="Tidak ditemukan")
    if _is_penilaian_locked(p, await _locked_period_keys()):
        raise HTTPException(status_code=403, detail="Masa penilaian sudah dikunci oleh Kabid SDM, nilai tidak dapat diubah")
    if _is_penilaian_approved(p):
        raise HTTPException(status_code=403, detail="Penilaian sudah berstatus Approved/Disetujui. Batalkan persetujuan terlebih dahulu jika ingin mengubah nilai.")
    emp = await db.employees.find_one({"id": p["pegawai_id"]}, {"_id": 0}) or {}
    is_allowed = (
        user.role == "kabid_sdm"
        or p.get("atasan_by") == user.user_id
        or (bool(user.employee_id) and emp.get("atasan_langsung") == user.employee_id)
    )
    if not is_allowed:
        raise HTTPException(status_code=403, detail="Hanya atasan langsung penilai atau Kabid SDM yang dapat mengubah nilai Tier 1")
    is_kabid = user.role == "kabid_sdm"
    aspek = await _aspek_nilai(body.get("aspek"), allow_skip_disiplin=not is_kabid, jabatan=emp.get("jabatan"))
    has_t2 = bool(p.get("aspek_atasan_tidak_langsung"))
    merged_doc = {
        **p,
        "aspek_atasan": aspek,
        "catatan_atasan": body.get("catatan", p.get("catatan_atasan", "")),
        "atasan_by": p.get("atasan_by") or user.user_id,
        "atasan_name": p.get("atasan_name") or user.name,
        "atasan_at": datetime.now(timezone.utc).isoformat(),
        "status": "selesai" if has_t2 else "penilaian_1_selesai",
    }
    if is_kabid:
        disiplin_val = next((float(a["nilai"]) for a in aspek if _is_disiplin(a["nama"], a.get("kategori")) and float(a["nilai"]) > 0), 0)
        if disiplin_val > 0 and not p.get("nilai_disiplin_kabid"):
            merged_doc["nilai_disiplin_kabid"] = disiplin_val
            merged_doc["disiplin_by"] = user.user_id
            merged_doc["disiplin_name"] = user.name
            merged_doc["disiplin_at"] = datetime.now(timezone.utc).isoformat()
    scores = await _score_penilaian_doc(merged_doc)
    merged_doc.update(scores)
    await db.penilaian.update_one({"id": pid}, {"$set": {
        "aspek_atasan": merged_doc["aspek_atasan"],
        "rata_atasan": merged_doc["rata_atasan"],
        "catatan_atasan": merged_doc["catatan_atasan"],
        "atasan_by": merged_doc["atasan_by"],
        "atasan_name": merged_doc["atasan_name"],
        "atasan_at": merged_doc["atasan_at"],
        "rata_umum": merged_doc.get("rata_umum", 0),
        "rata_khusus": merged_doc.get("rata_khusus", 0),
        "rata_akhir": merged_doc["rata_akhir"],
        "status": merged_doc["status"],
    }})
    return {"ok": True, "rata_atasan": merged_doc["rata_atasan"], "rata_akhir": merged_doc["rata_akhir"]}


@api_router.put("/penilaian/{pid}/atasan-tidak-langsung")
async def update_penilaian_2(pid: str, body: dict, user: UserOut = Depends(current_user)):
    p = await db.penilaian.find_one({"id": pid}, {"_id": 0})
    if not p: raise HTTPException(status_code=404, detail="Tidak ditemukan")
    if _is_penilaian_locked(p, await _locked_period_keys()):
        raise HTTPException(status_code=403, detail="Masa penilaian sudah dikunci oleh Kabid SDM, nilai tidak dapat diubah")
    if _is_penilaian_approved(p):
        raise HTTPException(status_code=403, detail="Penilaian sudah berstatus Approved/Disetujui. Batalkan persetujuan terlebih dahulu jika ingin mengubah nilai.")
    emp = await db.employees.find_one({"id": p["pegawai_id"]}, {"_id": 0}) or {}
    indirect = await _indirect_boss_id(emp)
    tier2_target = (emp.get("penilai_tier2") or "") or indirect
    if user.role != "kabid_sdm" and p.get("atasan_tidak_langsung_by") != user.user_id and not (user.employee_id and tier2_target == user.employee_id):
        raise HTTPException(status_code=403, detail="Hanya penilai Tier 2 yang ditunjuk/atasan tidak langsung/Kabid SDM")
    is_kabid = user.role == "kabid_sdm"
    dk_existing = float(p.get("nilai_disiplin_kabid") or 0)
    aspek = await _aspek_nilai(
        body.get("aspek"),
        allow_skip_disiplin=(not is_kabid) or (dk_existing > 0),
        jabatan=emp.get("jabatan"),
    )
    if dk_existing > 0:
        aspek = _sync_tier2_disiplin_from_kabid(aspek, dk_existing)
    has_t1 = bool(p.get("aspek_atasan"))
    merged_doc = {
        **p,
        "aspek_atasan_tidak_langsung": aspek,
        "catatan_atasan_tidak_langsung": body.get("catatan", ""),
        "atasan_tidak_langsung_by": user.user_id,
        "atasan_tidak_langsung_name": user.name,
        "atasan_tidak_langsung_at": datetime.now(timezone.utc).isoformat(),
        "status": "selesai" if has_t1 else "menunggu_tier_1",
    }
    if is_kabid:
        disiplin_val = next((float(a["nilai"]) for a in aspek if _is_disiplin(a["nama"], a.get("kategori")) and float(a["nilai"]) > 0), 0)
        if disiplin_val > 0 and not p.get("nilai_disiplin_kabid"):
            merged_doc["nilai_disiplin_kabid"] = disiplin_val
            merged_doc["disiplin_by"] = user.user_id
            merged_doc["disiplin_name"] = user.name
            merged_doc["disiplin_at"] = datetime.now(timezone.utc).isoformat()
    scores = await _score_penilaian_doc(merged_doc)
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
        "rata_umum": merged_doc.get("rata_umum", 0),
        "rata_khusus": merged_doc.get("rata_khusus", 0),
        "rata_akhir": merged_doc["rata_akhir"],
        "status": merged_doc["status"],
    }})
    return {"ok": True, "rata_akhir": merged_doc["rata_akhir"]}


@api_router.put("/penilaian/{pid}/disiplin-kabid")
async def update_penilaian_disiplin_kabid(pid: str, body: dict, user: UserOut = Depends(require_superadmin)):
    """Kabid SDM scores discipline & attendance/lateness aspect on an employee's appraisal."""
    p = await db.penilaian.find_one({"id": pid}, {"_id": 0})
    if not p:
        raise HTTPException(status_code=404, detail="Penilaian tidak ditemukan")
    if _is_penilaian_locked(p, await _locked_period_keys()):
        raise HTTPException(status_code=403, detail="Penilaian sedang dikunci. Buka kunci terlebih dahulu untuk mengubah nilai.")
    if _is_penilaian_approved(p):
        raise HTTPException(status_code=403, detail="Penilaian sudah berstatus Approved/Disetujui. Batalkan persetujuan terlebih dahulu jika ingin mengubah nilai.")
    try:
        nilai = float(body.get("nilai_disiplin") or 0)
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="Nilai kedisiplinan harus angka")
    if not 1 <= nilai <= 10:
        raise HTTPException(status_code=400, detail="Nilai kedisiplinan wajib dalam skala 1-10")

    synced_t2 = _sync_tier2_disiplin_from_kabid(p.get("aspek_atasan_tidak_langsung"), nilai)
    merged_doc = {
        **p,
        "nilai_disiplin_kabid": nilai,
        "catatan_disiplin_kabid": (body.get("catatan") or "").strip(),
        "disiplin_by": user.user_id,
        "disiplin_name": user.name,
        "disiplin_at": datetime.now(timezone.utc).isoformat(),
    }
    if synced_t2:
        merged_doc["aspek_atasan_tidak_langsung"] = synced_t2
    scores = await _score_penilaian_doc(merged_doc)
    update_fields = {
        "nilai_disiplin_kabid": nilai,
        "catatan_disiplin_kabid": merged_doc["catatan_disiplin_kabid"],
        "disiplin_by": merged_doc["disiplin_by"],
        "disiplin_name": merged_doc["disiplin_name"],
        "disiplin_at": merged_doc["disiplin_at"],
        "rata_atasan_tidak_langsung": scores.get("rata_atasan_tidak_langsung", p.get("rata_atasan_tidak_langsung", 0)),
        "rata_umum": scores.get("rata_umum", 0),
        "rata_khusus": scores.get("rata_khusus", 0),
        "rata_akhir": scores["rata_akhir"],
    }
    if synced_t2:
        update_fields["aspek_atasan_tidak_langsung"] = synced_t2
    await db.penilaian.update_one({"id": pid}, {"$set": update_fields})
    return {"ok": True, "nilai_disiplin_kabid": nilai, "rata_akhir": scores["rata_akhir"]}


def _resolve_penilaian_period(tahun: int, triwulan: str, t_mulai: str = "", t_selesai: str = "", periode: str = ""):
    tw = str(triwulan or "TW1").strip().upper()
    if tw in ("1", "2", "3", "4", "Q1", "Q2", "Q3", "Q4"):
        tw = f"TW{tw[-1]}"
    if tw in ("TW1", "TW2", "TW3", "TW4"):
        d1, d2 = _triwulan_dates(tw, tahun)
        if not t_mulai:
            t_mulai = d1
        if not t_selesai:
            t_selesai = d2
        default_periode = f"TA {tahun}/{tahun + 1} - {tw}"
    else:
        tw = "CUSTOM"
        default_periode = f"TA {tahun}/{tahun + 1}"
    eff_periode = (str(periode or "").strip()) or default_periode
    return tw, t_mulai, t_selesai, eff_periode


@api_router.get("/penilaian/grid")
async def get_penilaian_grid(
    tahun: Optional[int] = None,
    triwulan: str = "TW1",
    mode: str = "tier1",
    user: UserOut = Depends(current_user),
):
    now_utc = datetime.now(timezone.utc)
    default_acad_year = now_utc.year if now_utc.month >= 7 else now_utc.year - 1
    yr = int(tahun or default_acad_year)
    tw, t_mulai, t_selesai, periode = _resolve_penilaian_period(yr, triwulan)
    mode_norm = (mode or "tier1").strip().lower()
    if mode_norm not in ("tier1", "tier2", "disiplin"):
        raise HTTPException(status_code=400, detail="Mode grid harus tier1, tier2, atau disiplin")
    if mode_norm == "disiplin" and user.role not in ("kabid_sdm", "viewer"):
        raise HTTPException(status_code=403, detail="Mode Kedisiplinan Grid khusus Kabid SDM / Viewer")

    st = await db.settings.find_one({"_id": "app"}) or {}
    aspek_umum = st.get("aspek_penilaian") or DEFAULT_ASPEK
    aspek_khusus_jabatan = st.get("aspek_khusus_jabatan") or {}
    b_u, b_k = _penilaian_weights(st)
    b_t1, b_t2 = _penilaian_tier_weights(st)
    locked_periods = await _locked_period_keys()
    period_locked = (yr, tw) in locked_periods

    proj = {
        "_id": 0, "id": 1, "nama": 1, "nip": 1, "jabatan": 1, "unit": 1,
        "atasan_langsung": 1, "penilai_tier2": 1, "status_aktif": 1,
    }
    if user.role in ("kabid_sdm", "viewer"):
        emp_docs = await db.employees.find({}, proj).sort("nama", 1).to_list(2000)
        for d in emp_docs:
            d["is_direct"] = bool(user.employee_id and d.get("atasan_langsung") == user.employee_id)
            d["is_tier2"] = True
    elif user.employee_id:
        direct, indirect, assigned = await _penilaian_visible_emp_ids(user.employee_id)
        direct_set = set(direct)
        tier2_set = set(indirect) | set(assigned)
        target_ids = sorted(direct_set if mode_norm == "tier1" else tier2_set)
        emp_docs = await db.employees.find({"id": {"$in": target_ids}}, proj).sort("nama", 1).to_list(2000) if target_ids else []
        for d in emp_docs:
            d["is_direct"] = d["id"] in direct_set
            d["is_tier2"] = d["id"] in tier2_set
    else:
        emp_docs = []

    pen_docs = await db.penilaian.find({"periode": periode}, {"_id": 0}).to_list(3000)
    pen_by_emp = {p.get("pegawai_id"): p for p in pen_docs if p.get("pegawai_id")}

    is_viewer = user.role == "viewer"
    is_kabid = user.role == "kabid_sdm"
    rows = []
    units_set = set()
    jabatans_set = set()
    for emp in emp_docs:
        eid = emp.get("id")
        p = pen_by_emp.get(eid)
        if emp.get("status_aktif") == "resign" and not p:
            continue
        jab = (emp.get("jabatan") or "Lainnya").strip() or "Lainnya"
        unit = (emp.get("unit") or "-").strip() or "-"
        units_set.add(unit)
        jabatans_set.add(jab)

        row_locked = period_locked or (bool(p) and _is_penilaian_locked(p, locked_periods))
        row_approved = bool(p) and _is_penilaian_approved(p)
        if is_viewer or row_locked or row_approved:
            can_edit = False
        elif mode_norm == "tier1":
            can_edit = is_kabid or bool(emp.get("is_direct"))
        elif mode_norm == "tier2":
            can_edit = is_kabid or bool(emp.get("is_tier2"))
        else:
            can_edit = is_kabid

        rows.append({
            "pegawai_id": eid,
            "nama": emp.get("nama") or "-",
            "nip": emp.get("nip") or "-",
            "unit": unit,
            "jabatan": jab,
            "is_direct": bool(emp.get("is_direct")),
            "is_tier2": bool(emp.get("is_tier2")),
            "penilaian_id": p.get("id") if p else None,
            "status": (p.get("status") if p else "") or "belum_dinilai",
            "is_approved": row_approved,
            "is_locked": row_locked,
            "can_edit": can_edit,
            "aspek_atasan": (p.get("aspek_atasan") if p else None) or [],
            "aspek_atasan_tidak_langsung": (p.get("aspek_atasan_tidak_langsung") if p else None) or [],
            "nilai_disiplin_kabid": float(p.get("nilai_disiplin_kabid") or 0) if p else 0.0,
            "catatan_atasan": (p.get("catatan_atasan") if p else "") or "",
            "catatan_atasan_tidak_langsung": (p.get("catatan_atasan_tidak_langsung") if p else "") or "",
            "catatan_disiplin_kabid": (p.get("catatan_disiplin_kabid") if p else "") or "",
            "rata_umum": float(p.get("rata_umum") or 0) if p else 0.0,
            "rata_khusus": float(p.get("rata_khusus") or 0) if p else 0.0,
            "rata_akhir": float(p.get("rata_akhir") or 0) if p else 0.0,
        })

    return {
        "periode": periode,
        "tahun": yr,
        "triwulan": tw,
        "tanggal_mulai": t_mulai,
        "tanggal_selesai": t_selesai,
        "mode": mode_norm,
        "is_period_locked": period_locked,
        "aspek_umum": aspek_umum,
        "aspek_khusus_jabatan": aspek_khusus_jabatan,
        "bobot_umum": b_u,
        "bobot_khusus": b_k,
        "bobot_tier1": b_t1,
        "bobot_tier2": b_t2,
        "units": sorted(u for u in units_set if u and u != "-"),
        "jabatans": sorted(jabatans_set),
        "rows": rows,
    }


@api_router.post("/penilaian/batch")
async def save_penilaian_batch(body: dict, user: UserOut = Depends(current_user)):
    if user.role == "viewer":
        raise HTTPException(status_code=403, detail="Akun Pengurus Yayasan hanya memiliki akses lihat saja")

    mode_norm = str(body.get("mode") or "tier1").strip().lower()
    if mode_norm not in ("tier1", "tier2", "disiplin"):
        raise HTTPException(status_code=400, detail="Mode batch harus tier1, tier2, atau disiplin")
    if mode_norm == "disiplin" and user.role != "kabid_sdm":
        raise HTTPException(status_code=403, detail="Mode Kedisiplinan Grid khusus Kabid SDM")

    now_utc = datetime.now(timezone.utc)
    default_acad_year = now_utc.year if now_utc.month >= 7 else now_utc.year - 1
    yr = int(body.get("tahun") or default_acad_year)
    tw, t_mulai, t_selesai, periode = _resolve_penilaian_period(
        yr,
        body.get("triwulan") or "TW1",
        str(body.get("tanggal_mulai") or "").strip(),
        str(body.get("tanggal_selesai") or "").strip(),
        str(body.get("periode") or "").strip(),
    )

    locked_periods = await _locked_period_keys()
    if (yr, tw) in locked_periods:
        raise HTTPException(status_code=403, detail=f"Masa penilaian {periode} sudah dikunci oleh Kabid SDM")

    items = body.get("items") or []
    if not isinstance(items, list) or not items:
        raise HTTPException(status_code=400, detail="Daftar item penilaian kosong")

    is_kabid = user.role == "kabid_sdm"
    saved = 0
    errors: list[dict] = []

    for it in items:
        if not isinstance(it, dict):
            continue
        pid_emp = it.get("pegawai_id")
        if not pid_emp:
            continue
        emp = await db.employees.find_one({"id": pid_emp}, {"_id": 0})
        if not emp:
            errors.append({"pegawai_id": pid_emp, "detail": "Pegawai tidak ditemukan"})
            continue
        emp_name = emp.get("nama") or pid_emp
        try:
            existing = await db.penilaian.find_one({"pegawai_id": pid_emp, "periode": periode}, {"_id": 0})
            if existing:
                if _is_penilaian_locked(existing, locked_periods):
                    raise HTTPException(status_code=403, detail="Penilaian terkunci")
                if _is_penilaian_approved(existing):
                    raise HTTPException(status_code=403, detail="Penilaian sudah Approved")

            if mode_norm == "disiplin":
                try:
                    disc_val = float(it.get("nilai_disiplin") or 0)
                except (TypeError, ValueError):
                    raise HTTPException(status_code=400, detail="Nilai kedisiplinan harus angka")
                if not 1 <= disc_val <= 10:
                    raise HTTPException(status_code=400, detail="Nilai kedisiplinan wajib skala 1-10")
                cat_disc = str(it.get("catatan") or "").strip()
                now_iso = datetime.now(timezone.utc).isoformat()
                if existing:
                    synced_t2 = _sync_tier2_disiplin_from_kabid(existing.get("aspek_atasan_tidak_langsung"), disc_val)
                    merged = {
                        **existing,
                        "nilai_disiplin_kabid": disc_val,
                        "catatan_disiplin_kabid": cat_disc,
                        "disiplin_by": user.user_id,
                        "disiplin_name": user.name,
                        "disiplin_at": now_iso,
                    }
                    if synced_t2:
                        merged["aspek_atasan_tidak_langsung"] = synced_t2
                    merged.update(await _score_penilaian_doc(merged))
                    await db.penilaian.update_one({"id": existing["id"]}, {"$set": merged})
                else:
                    doc = {
                        "id": str(uuid.uuid4()),
                        "pegawai_id": pid_emp,
                        "periode": periode,
                        "tahun": yr,
                        "triwulan": tw,
                        "tanggal_mulai": t_mulai,
                        "tanggal_selesai": t_selesai,
                        "aspek_atasan": [],
                        "rata_atasan": 0,
                        "catatan_atasan": "",
                        "atasan_by": "", "atasan_name": "", "atasan_at": "",
                        "aspek_atasan_tidak_langsung": [],
                        "rata_atasan_tidak_langsung": 0,
                        "catatan_atasan_tidak_langsung": "",
                        "atasan_tidak_langsung_by": "", "atasan_tidak_langsung_name": "", "atasan_tidak_langsung_at": "",
                        "nilai_disiplin_kabid": disc_val,
                        "catatan_disiplin_kabid": cat_disc,
                        "disiplin_by": user.user_id,
                        "disiplin_name": user.name,
                        "disiplin_at": now_iso,
                        "rata_akhir": 0,
                        "status": "menunggu_tier_2",
                        "created_at": now_iso,
                    }
                    doc.update(await _score_penilaian_doc(doc))
                    await db.penilaian.insert_one(doc)
                saved += 1
                continue

            if mode_norm == "tier1":
                if not is_kabid and (not user.employee_id or emp.get("atasan_langsung") != user.employee_id):
                    raise HTTPException(status_code=403, detail="Bukan atasan langsung pegawai ini")
                aspek = await _aspek_nilai(it.get("aspek"), allow_skip_disiplin=not is_kabid, jabatan=emp.get("jabatan"))
                disiplin_val = next((float(a["nilai"]) for a in aspek if _is_disiplin(a["nama"], a.get("kategori")) and float(a["nilai"]) > 0), 0) if is_kabid else 0
                now_iso = datetime.now(timezone.utc).isoformat()
                if existing:
                    has_t2 = bool(existing.get("aspek_atasan_tidak_langsung"))
                    merged = {
                        **existing,
                        "aspek_atasan": aspek,
                        "catatan_atasan": str(it.get("catatan") or ""),
                        "atasan_by": existing.get("atasan_by") or user.user_id,
                        "atasan_name": existing.get("atasan_name") or user.name,
                        "atasan_at": now_iso,
                        "status": "selesai" if has_t2 else "menunggu_tier_2",
                    }
                    if is_kabid and disiplin_val > 0 and not existing.get("nilai_disiplin_kabid"):
                        merged["nilai_disiplin_kabid"] = disiplin_val
                        merged["disiplin_by"] = user.user_id
                        merged["disiplin_name"] = user.name
                        merged["disiplin_at"] = now_iso
                        synced_t2 = _sync_tier2_disiplin_from_kabid(existing.get("aspek_atasan_tidak_langsung"), disiplin_val)
                        if synced_t2:
                            merged["aspek_atasan_tidak_langsung"] = synced_t2
                    merged.update(await _score_penilaian_doc(merged))
                    await db.penilaian.update_one({"id": existing["id"]}, {"$set": merged})
                else:
                    doc = {
                        "id": str(uuid.uuid4()),
                        "pegawai_id": pid_emp,
                        "periode": periode,
                        "tahun": yr,
                        "triwulan": tw,
                        "tanggal_mulai": t_mulai,
                        "tanggal_selesai": t_selesai,
                        "aspek_atasan": aspek,
                        "rata_atasan": 0,
                        "catatan_atasan": str(it.get("catatan") or ""),
                        "atasan_by": user.user_id,
                        "atasan_name": user.name,
                        "atasan_at": now_iso,
                        "aspek_atasan_tidak_langsung": [],
                        "rata_atasan_tidak_langsung": 0,
                        "catatan_atasan_tidak_langsung": "",
                        "atasan_tidak_langsung_by": "", "atasan_tidak_langsung_name": "", "atasan_tidak_langsung_at": "",
                        "nilai_disiplin_kabid": disiplin_val,
                        "catatan_disiplin_kabid": "",
                        "disiplin_by": user.user_id if disiplin_val > 0 else "",
                        "disiplin_name": user.name if disiplin_val > 0 else "",
                        "disiplin_at": now_iso if disiplin_val > 0 else "",
                        "rata_akhir": 0,
                        "status": "menunggu_tier_2",
                        "created_at": now_iso,
                    }
                    doc.update(await _score_penilaian_doc(doc))
                    await db.penilaian.insert_one(doc)
                saved += 1
                continue

            # mode_norm == "tier2"
            indirect = await _indirect_boss_id(emp)
            tier2_target = (emp.get("penilai_tier2") or "") or indirect
            if not is_kabid and not (user.employee_id and tier2_target == user.employee_id):
                raise HTTPException(status_code=403, detail="Bukan penilai Tier 2 pegawai ini")
            dk_existing = float((existing or {}).get("nilai_disiplin_kabid") or 0)
            aspek = await _aspek_nilai(
                it.get("aspek"),
                allow_skip_disiplin=(not is_kabid) or (dk_existing > 0),
                jabatan=emp.get("jabatan"),
            )
            if dk_existing > 0:
                aspek = _sync_tier2_disiplin_from_kabid(aspek, dk_existing)
            now_iso = datetime.now(timezone.utc).isoformat()
            if existing:
                has_t1 = bool(existing.get("aspek_atasan"))
                merged = {
                    **existing,
                    "aspek_atasan_tidak_langsung": aspek,
                    "catatan_atasan_tidak_langsung": str(it.get("catatan") or ""),
                    "atasan_tidak_langsung_by": user.user_id,
                    "atasan_tidak_langsung_name": user.name,
                    "atasan_tidak_langsung_at": now_iso,
                    "status": "selesai" if has_t1 else "menunggu_tier_1",
                }
                if is_kabid and not existing.get("nilai_disiplin_kabid"):
                    disiplin_val = next((float(a["nilai"]) for a in aspek if _is_disiplin(a["nama"], a.get("kategori")) and float(a["nilai"]) > 0), 0)
                    if disiplin_val > 0:
                        merged["nilai_disiplin_kabid"] = disiplin_val
                        merged["disiplin_by"] = user.user_id
                        merged["disiplin_name"] = user.name
                        merged["disiplin_at"] = now_iso
                merged.update(await _score_penilaian_doc(merged))
                await db.penilaian.update_one({"id": existing["id"]}, {"$set": merged})
            else:
                disiplin_val = next((float(a["nilai"]) for a in aspek if _is_disiplin(a["nama"], a.get("kategori")) and float(a["nilai"]) > 0), 0) if is_kabid else 0
                doc = {
                    "id": str(uuid.uuid4()),
                    "pegawai_id": pid_emp,
                    "periode": periode,
                    "tahun": yr,
                    "triwulan": tw,
                    "tanggal_mulai": t_mulai,
                    "tanggal_selesai": t_selesai,
                    "aspek_atasan": [],
                    "rata_atasan": 0,
                    "catatan_atasan": "",
                    "atasan_by": "", "atasan_name": "", "atasan_at": "",
                    "aspek_atasan_tidak_langsung": aspek,
                    "rata_atasan_tidak_langsung": 0,
                    "catatan_atasan_tidak_langsung": str(it.get("catatan") or ""),
                    "atasan_tidak_langsung_by": user.user_id,
                    "atasan_tidak_langsung_name": user.name,
                    "atasan_tidak_langsung_at": now_iso,
                    "nilai_disiplin_kabid": disiplin_val,
                    "catatan_disiplin_kabid": "",
                    "disiplin_by": user.user_id if disiplin_val > 0 else "",
                    "disiplin_name": user.name if disiplin_val > 0 else "",
                    "disiplin_at": now_iso if disiplin_val > 0 else "",
                    "rata_akhir": 0,
                    "status": "menunggu_tier_1",
                    "created_at": now_iso,
                }
                doc.update(await _score_penilaian_doc(doc))
                await db.penilaian.insert_one(doc)
            saved += 1
        except HTTPException as he:
            errors.append({"pegawai_id": pid_emp, "nama": emp_name, "detail": he.detail})

    return {"ok": saved > 0 or not errors, "saved": saved, "errors": errors, "periode": periode}


# ==================== ANALYTICS SDM ====================
@api_router.get("/analytics/hr")
async def analytics_hr(user: UserOut = Depends(current_user)):
    if not user.can_view_analytics:
        raise HTTPException(status_code=403, detail="Tidak berhak")
    now = datetime.now(timezone.utc)
    emp_q: dict = {"status_aktif": {"$ne": "resign"}}
    if user.dashboard_scope == "unit":
        emp_q["unit"] = user.unit or "__none__"
    emps = await db.employees.find(emp_q, {"_id": 0}).to_list(5000)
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
        "scope": user.dashboard_scope,
        "unit_name": user.unit if user.dashboard_scope == "unit" else "",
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
    from reportlab.lib.units import mm
    from reportlab.lib import colors
    from reportlab.pdfgen import canvas
    from reportlab.platypus import Table, TableStyle
    _normalize_gaji(gaji)
    slip_title = _gaji_jenis_label(gaji)
    buf = io.BytesIO()
    folio = (215 * mm, 330 * mm)  # Ukuran kertas Folio / F4 (215 x 330 mm)
    c = canvas.Canvas(buf, pagesize=folio)
    W, H = folio
    m_x = 14 * mm
    c_w = W - 2 * m_x  # 187 mm

    # Header bar
    c.setFillColor(colors.HexColor("#047857"))
    c.rect(0, H - 12 * mm, W, 12 * mm, fill=1, stroke=0)
    c.setFillColor(colors.white)
    c.setFont("Helvetica-Bold", 13)
    c.drawString(m_x, H - 8 * mm, f"{inst.get('institution_name') or 'HRMS'} — {slip_title}")
    _draw_pdf_image(c, inst.get("logo_path"), W - m_x - 11 * mm, H - 25 * mm, 11 * mm, 11 * mm)

    y = H - 20 * mm
    c.setFillColor(colors.black)
    c.setFont("Helvetica-Bold", 12)
    c.drawString(m_x, y, f"{BULAN_ID[gaji['bulan']-1]} {gaji['tahun']}")
    c.setFont("Helvetica", 8)
    y -= 4.5 * mm
    c.setFillColor(colors.HexColor("#64748B"))
    meta_txt = f"No. Slip: {gaji['id'][:8].upper()} | Status: {gaji.get('status','draft').upper()}"
    if gaji.get("periode_awal") and gaji.get("periode_akhir"):
        meta_txt += f" | Periode: {gaji['periode_awal']} s/d {gaji['periode_akhir']}"
    c.drawString(m_x, y, meta_txt)

    # Employee info (compact 2-column grid)
    y -= 7 * mm
    c.setStrokeColor(colors.HexColor("#E4E4E7"))
    c.line(m_x, y + 3 * mm, W - m_x, y + 3 * mm)
    c.setFillColor(colors.black)
    c.setFont("Helvetica-Bold", 9)
    c.drawString(m_x, y, "Informasi Pegawai")
    y -= 4.5 * mm
    c.setFont("Helvetica", 8.5)
    c.drawString(m_x, y, f"Nama: {emp.get('nama', '-')}")
    c.drawString(m_x + 96 * mm, y, f"NIP: {emp.get('nip', '-')}")
    y -= 4.5 * mm
    c.drawString(m_x, y, f"Jabatan: {emp.get('jabatan', '-')}")
    c.drawString(m_x + 96 * mm, y, f"Unit: {emp.get('unit', '-')}")
    y -= 3.5 * mm
    c.line(m_x, y, W - m_x, y)
    y -= 4.5 * mm

    _normalize_gaji(gaji)
    col_gap = 7 * mm
    half_w = (c_w - col_gap) / 2  # 90 mm per column
    col_widths = [57 * mm, half_w - 57 * mm]

    # Pendapatan table (left column)
    rows = [["Pendapatan", "Jumlah"]]
    if not (gaji.get("label_pokok") == "Freelance" and float(gaji.get("gaji_pokok", 0) or 0) == 0):
        rows.append([gaji.get("label_pokok") or "Gaji/Tunjangan Pokok", f"Rp {int(gaji.get('gaji_pokok',0)):,}".replace(",", ".")])
    for rm in (gaji.get("rincian_mengajar") or []):
        jm = int(rm["jam_mengajar"]) if float(rm.get("jam_mengajar") or 0).is_integer() else rm.get("jam_mengajar", 0)
        rows.append([f"  • {rm.get('unit','-')} ({jm}j x Rp {int(rm.get('tarif_jam',0)):,})".replace(",", "."), f"Rp {int(rm.get('jumlah',0)):,}".replace(",", ".")])
    for label, val in _tetap_breakdown_rows(gaji):
        rows.append([label, f"Rp {int(val):,}".replace(",", ".")])
    for k in (gaji.get("pendapatan_lain") or []):
        k_nama = k.get("nama", "")
        if k.get("qty") and k.get("tarif"):
            k_nama = f"{k_nama} ({int(k['qty']) if float(k['qty']).is_integer() else k['qty']}x)"
        rows.append([k_nama, f"Rp {int(k.get('jumlah',0)):,}".replace(",", ".")])
        if str(k.get("nama", "")).startswith(TRANSPORT_PREFIX):
            for rm in (gaji.get("rincian_mengajar") or []):
                if float(rm.get("hari_hadir") or 0) > 0:
                    hr = int(rm["hari_hadir"]) if float(rm["hari_hadir"]).is_integer() else rm["hari_hadir"]
                    tr_u = int(rm.get("transport_harian") or gaji.get("transport_harian") or 0)
                    rows.append([f"  • {rm.get('unit','-')} ({hr}h x Rp {tr_u:,})".replace(",", "."), f"Rp {int(rm.get('jumlah_transport',0)):,}".replace(",", ".")])
    rows.append(["TOTAL PENDAPATAN", f"Rp {int(gaji['total_pendapatan']):,}".replace(",", ".")])
    t = Table(rows, colWidths=col_widths)
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#047857")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTNAME", (0, -1), (-1, -1), "Helvetica-Bold"),
        ("BACKGROUND", (0, -1), (-1, -1), colors.HexColor("#F4F4F5")),
        ("GRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#E4E4E7")),
        ("ALIGN", (1, 0), (1, -1), "RIGHT"),
        ("FONTSIZE", (0, 0), (-1, -1), 8),
        ("TOPPADDING", (0, 0), (-1, -1), 3),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ]))
    _, h1 = t.wrapOn(c, half_w, H)

    # Potongan table (right column)
    rows2 = [["Potongan", "Jumlah"]]
    for k in (gaji.get("potongan") or []):
        rows2.append([k.get("nama", ""), f"Rp {int(k.get('jumlah',0)):,}".replace(",", ".")])
    if len(rows2) == 1:
        rows2.append(["(tidak ada potongan)", "-"])
    rows2.append(["TOTAL POTONGAN", f"Rp {int(gaji['total_potongan']):,}".replace(",", ".")])
    t2 = Table(rows2, colWidths=col_widths)
    t2.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#DC2626")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTNAME", (0, -1), (-1, -1), "Helvetica-Bold"),
        ("BACKGROUND", (0, -1), (-1, -1), colors.HexColor("#F4F4F5")),
        ("GRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#E4E4E7")),
        ("ALIGN", (1, 0), (1, -1), "RIGHT"),
        ("FONTSIZE", (0, 0), (-1, -1), 8),
        ("TOPPADDING", (0, 0), (-1, -1), 3),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ]))
    _, h2 = t2.wrapOn(c, half_w, H)

    t.drawOn(c, m_x, y - h1)
    t2.drawOn(c, m_x + half_w + col_gap, y - h2)
    y = y - max(h1, h2) - 6 * mm

    # Gaji Bersih
    c.setFillColor(colors.HexColor("#047857"))
    c.rect(m_x, y - 12 * mm, c_w, 12 * mm, fill=1, stroke=0)
    c.setFillColor(colors.white)
    c.setFont("Helvetica", 7.5)
    c.drawString(m_x + 4 * mm, y - 4.2 * mm, "GAJI BERSIH DITERIMA")
    c.setFont("Helvetica-Bold", 14)
    c.drawRightString(W - m_x - 4 * mm, y - 9 * mm, f"Rp {int(gaji['gaji_bersih']):,}".replace(",", "."))
    y -= 16 * mm

    catatan = (gaji.get("catatan") or "").strip()
    if catatan:
        c.setFillColor(colors.HexColor("#475569"))
        c.setFont("Helvetica", 8)
        c.drawString(m_x, y, f"Catatan: {catatan[:110]}")
        y -= 7 * mm

    # Signature & QR positioned cleanly below content on the same 1 Folio page
    sig_top = min(y - 3 * mm, 44 * mm)
    if sig_top < 28 * mm:
        sig_top = 28 * mm
    if inst.get("qris_path"):
        _draw_pdf_image(c, inst.get("qris_path"), W - m_x - 24 * mm, sig_top - 24 * mm, 24 * mm, 24 * mm)
        c.setFillColor(colors.HexColor("#64748B"))
        c.setFont("Helvetica", 6)
        c.drawCentredString(W - m_x - 12 * mm, sig_top - 27 * mm, "Pengesahan (scan QR)")
    if approver:
        c.setFillColor(colors.HexColor("#334155"))
        c.setFont("Helvetica", 8)
        c.drawString(m_x, sig_top - 3 * mm, "Disetujui & disahkan oleh,")
        c.setStrokeColor(colors.HexColor("#94A3B8"))
        c.line(m_x, sig_top - 18 * mm, m_x + 55 * mm, sig_top - 18 * mm)
        c.setFont("Helvetica-Bold", 9)
        c.setFillColor(colors.black)
        c.drawString(m_x, sig_top - 22 * mm, approver.get("nama", ""))
        c.setFont("Helvetica", 8)
        c.setFillColor(colors.HexColor("#64748B"))
        c.drawString(m_x, sig_top - 26 * mm, approver.get("jabatan", ""))

    c.setFillColor(colors.HexColor("#64748B"))
    c.setFont("Helvetica", 7)
    c.drawString(m_x, 10 * mm, f"Dokumen dibuat otomatis oleh sistem {inst.get('institution_name','HRMS')} — {datetime.now(timezone.utc).strftime('%d %b %Y %H:%M UTC')}")
    c.showPage(); c.save(); buf.seek(0)
    return buf.getvalue()


@api_router.get("/gaji/{gaji_id}/pdf")
async def gaji_pdf(gaji_id: str, user: UserOut = Depends(current_user)):
    g = await db.gaji.find_one({"id": gaji_id}, {"_id": 0})
    if not g: raise HTTPException(status_code=404, detail="Tidak ditemukan")
    if user.role not in GAJI_VIEW_ROLES and (g["pegawai_id"] != user.employee_id or g.get("status") != "approved"):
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


# ==================== KALENDER AKADEMIK & GOOGLE CALENDAR ====================
CALENDAR_CATEGORIES = {"libur_nasional", "libur_akademik", "libur_semester", "jadwal_akademik"}


def _ics_unescape(val: str) -> str:
    return val.replace("\\n", "\n").replace("\\N", "\n").replace("\\,", ",").replace("\\;", ";").replace("\\\\", "\\").strip()


def _parse_ics_dt(raw: str) -> tuple[str, bool]:
    """Return (YYYY-MM-DD, is_all_day) from ICS DTSTART/DTEND value."""
    s = (raw or "").strip()
    m_date = re.match(r"^(\d{4})(\d{2})(\d{2})$", s)
    if m_date:
        return f"{m_date.group(1)}-{m_date.group(2)}-{m_date.group(3)}", True
    m_dt = re.match(r"^(\d{4})(\d{2})(\d{2})T", s)
    if m_dt:
        return f"{m_dt.group(1)}-{m_dt.group(2)}-{m_dt.group(3)}", False
    return "", False


def _infer_calendar_category(title: str, default_cat: str) -> str:
    low = (title or "").lower()
    if any(k in low for k in ("libur semester", "kenaikan kelas", "libur kenaikan", "pembagian rapor", "akhir tahun pelajaran")):
        return "libur_semester"
    return default_cat


def _normalize_hex_color(raw: Optional[str]) -> str:
    s = str(raw or "").strip()
    if re.match(r"^#[0-9a-fA-F]{6}$", s):
        return s.upper()
    if re.match(r"^#[0-9a-fA-F]{3}$", s):
        return ("#" + "".join(c * 2 for c in s[1:])).upper()
    return ""


def _parse_ics_events(ics_text: str, default_cat: str, cal_id: str, cal_name: str, default_color: str = "") -> list[dict]:
    unfolded = re.sub(r"\r?\n[ \t]", "", ics_text or "")
    events = []
    cur = None
    cal_color = ""
    fallback_color = _normalize_hex_color(default_color)
    for raw_line in unfolded.splitlines():
        line = raw_line.strip()
        if line == "BEGIN:VEVENT":
            cur = {}
        elif line == "END:VEVENT":
            if cur and cur.get("title") and cur.get("start_date"):
                s_date = cur["start_date"]
                e_date = cur.get("end_date") or s_date
                if cur.get("all_day") and e_date > s_date:
                    try:
                        e_date = (datetime.fromisoformat(e_date).date() - timedelta(days=1)).isoformat()
                    except Exception:
                        pass
                if e_date < s_date:
                    e_date = s_date
                cat = _infer_calendar_category(cur["title"], default_cat)
                events.append({
                    "external_uid": cur.get("uid") or hashlib.sha1(f"{cal_id}:{s_date}:{cur['title']}".encode()).hexdigest()[:16],
                    "calendar_id": cal_id,
                    "calendar_name": cal_name,
                    "title": cur["title"],
                    "description": cur.get("description", ""),
                    "start_date": s_date,
                    "end_date": e_date,
                    "category": cat,
                    "color": cur.get("color") or cal_color or fallback_color,
                    "source": "google_ical",
                    "all_day": bool(cur.get("all_day", True)),
                })
            cur = None
        elif cur is None and ":" in line:
            k_part, v_part = line.split(":", 1)
            k_name = k_part.split(";", 1)[0].upper()
            if k_name in ("COLOR", "X-APPLE-CALENDAR-COLOR"):
                c = _normalize_hex_color(v_part)
                if c:
                    cal_color = c
        elif cur is not None and ":" in line:
            k_part, v_part = line.split(":", 1)
            k_name = k_part.split(";", 1)[0].upper()
            if k_name == "UID":
                cur["uid"] = v_part.strip()
            elif k_name == "SUMMARY":
                cur["title"] = _ics_unescape(v_part)
            elif k_name == "DESCRIPTION":
                cur["description"] = _ics_unescape(v_part)[:500]
            elif k_name in ("COLOR", "X-APPLE-CALENDAR-COLOR"):
                c = _normalize_hex_color(v_part)
                if c:
                    cur["color"] = c
            elif k_name == "DTSTART":
                d_str, is_all = _parse_ics_dt(v_part)
                if d_str:
                    cur["start_date"] = d_str
                    cur["all_day"] = is_all or ("VALUE=DATE" in k_part.upper())
            elif k_name == "DTEND":
                d_str, _ = _parse_ics_dt(v_part)
                if d_str:
                    cur["end_date"] = d_str
    return events


async def _fetch_google_calendar_events(cal: dict, api_key: str) -> list[dict]:
    cal_id = str(cal.get("id") or uuid.uuid4().hex[:8])
    cal_name = str(cal.get("name") or "Google Calendar").strip()
    target = str(cal.get("url_or_id") or "").strip()
    default_cat = cal.get("category") if cal.get("category") in CALENDAR_CATEGORIES else "jadwal_akademik"
    cal_color = _normalize_hex_color(cal.get("color"))
    if not target:
        return []

    # Support Google Calendar embed URLs cleanly by extracting ?src=
    if "calendar.google.com/calendar/embed" in target and "src=" in target:
        from urllib.parse import parse_qs
        qs = parse_qs(urlparse(target).query)
        if qs.get("src"):
            target = qs["src"][0]

    # Case 1: Direct .ics URL (Public or Secret Google iCal URL)
    if target.lower().startswith(("http://", "https://")):
        async with httpx.AsyncClient(timeout=20, follow_redirects=True) as hc:
            r = await hc.get(target)
        r.raise_for_status()
        return _parse_ics_events(r.text, default_cat, cal_id, cal_name, cal_color)

    # Case 2: Google Calendar ID + optional API Key (ignore invalid URL-shaped values stored as API key)
    valid_key = (api_key or "").strip()
    if valid_key.lower().startswith(("http://", "https://")) or ".ics" in valid_key.lower():
        valid_key = ""
    if valid_key:
        now_utc = datetime.now(timezone.utc)
        t_min = (now_utc - timedelta(days=365)).strftime("%Y-%m-%dT00:00:00Z")
        t_max = (now_utc + timedelta(days=540)).strftime("%Y-%m-%dT23:59:59Z")
        url = f"https://www.googleapis.com/calendar/v3/calendars/{quote(target, safe='')}/events"
        event_colors: dict = {}
        api_cal_bg = ""
        async with httpx.AsyncClient(timeout=20) as hc:
            r = await hc.get(url, params={"key": valid_key, "singleEvents": "true", "maxResults": 500, "timeMin": t_min, "timeMax": t_max})
            try:
                cr = await hc.get("https://www.googleapis.com/calendar/v3/colors", params={"key": valid_key})
                if cr.status_code == 200:
                    event_colors = {k: (v.get("background") or "") for k, v in (cr.json().get("event") or {}).items()}
            except Exception:
                pass
            try:
                mr = await hc.get(f"https://www.googleapis.com/calendar/v3/calendars/{quote(target, safe='')}", params={"key": valid_key})
                if mr.status_code == 200:
                    api_cal_bg = _normalize_hex_color(mr.json().get("backgroundColor"))
            except Exception:
                pass
        r.raise_for_status()
        items = r.json().get("items") or []
        out = []
        for it in items:
            s_obj = it.get("start") or {}
            e_obj = it.get("end") or {}
            s_date = (s_obj.get("date") or (s_obj.get("dateTime") or "")[:10])
            e_date = (e_obj.get("date") or (e_obj.get("dateTime") or "")[:10]) or s_date
            all_day = bool(s_obj.get("date"))
            if all_day and e_date > s_date:
                try:
                    e_date = (datetime.fromisoformat(e_date).date() - timedelta(days=1)).isoformat()
                except Exception:
                    pass
            title = (it.get("summary") or "").strip()
            if title and s_date:
                cid = str(it.get("colorId") or "").strip()
                ev_color = _normalize_hex_color(event_colors.get(cid)) or cal_color or api_cal_bg
                out.append({
                    "external_uid": it.get("id") or uuid.uuid4().hex[:12],
                    "calendar_id": cal_id,
                    "calendar_name": cal_name,
                    "title": title,
                    "description": (it.get("description") or "")[:500],
                    "start_date": s_date,
                    "end_date": e_date if e_date >= s_date else s_date,
                    "category": _infer_calendar_category(title, default_cat),
                    "color": ev_color,
                    "source": "google_api",
                    "all_day": all_day,
                })
        return out

    # Case 3: Public Google Calendar ID without API key -> try public iCal feed
    pub_ics = f"https://calendar.google.com/calendar/ical/{quote(target, safe='')}/public/basic.ics"
    async with httpx.AsyncClient(timeout=20, follow_redirects=True) as hc:
        r = await hc.get(pub_ics)
    r.raise_for_status()
    return _parse_ics_events(r.text, default_cat, cal_id, cal_name, cal_color)


@api_router.get("/calendar/sources")
async def get_calendar_sources(user: UserOut = Depends(require_admin)):
    st = await db.settings.find_one({"_id": "app"}) or {}
    key = (st.get("google_calendar_api_key") or "").strip()
    valid_key_set = bool(key and not key.lower().startswith(("http://", "https://")) and ".ics" not in key.lower())
    return {
        "google_calendars": st.get("google_calendars") or [],
        "google_calendar_api_key_set": valid_key_set,
    }


@api_router.put("/calendar/sources")
async def put_calendar_sources(body: dict, user: UserOut = Depends(require_admin)):
    cals = []
    for raw in (body.get("google_calendars") or []):
        if not isinstance(raw, dict):
            continue
        url_or_id = str(raw.get("url_or_id") or "").strip()
        if not url_or_id:
            continue
        cat = raw.get("category") if raw.get("category") in CALENDAR_CATEGORIES else "jadwal_akademik"
        cals.append({
            "id": str(raw.get("id") or uuid.uuid4().hex[:8]),
            "name": str(raw.get("name") or "Kalender Sekolah").strip(),
            "url_or_id": url_or_id,
            "category": cat,
            "color": _normalize_hex_color(raw.get("color")),
            "enabled": bool(raw.get("enabled", True)),
        })
    update: dict = {"google_calendars": cals}
    if body.get("clear_api_key"):
        update["google_calendar_api_key"] = ""
    elif "google_calendar_api_key" in body and body["google_calendar_api_key"] not in (None, "********"):
        raw_k = str(body["google_calendar_api_key"]).strip()
        if raw_k.lower().startswith(("http://", "https://")) or ".ics" in raw_k.lower():
            raise HTTPException(status_code=400, detail="Kolom API Key tidak boleh diisi URL iCal (.ics). Tempelkan URL iCal (.ics) pada kolom 'URL iCal (.ics) / Calendar ID'.")
        update["google_calendar_api_key"] = raw_k
    else:
        # Auto-clean legacy invalid URL accidentally saved into google_calendar_api_key
        st_cur = await db.settings.find_one({"_id": "app"}) or {}
        old_k = (st_cur.get("google_calendar_api_key") or "").strip()
        if old_k.lower().startswith(("http://", "https://")) or ".ics" in old_k.lower():
            update["google_calendar_api_key"] = ""
    await db.settings.update_one({"_id": "app"}, {"$set": update}, upsert=True)
    return {"google_calendars": cals, "ok": True}


@api_router.post("/calendar/sync")
async def sync_google_calendars(body: dict = None, user: UserOut = Depends(require_admin)):
    st = await db.settings.find_one({"_id": "app"}) or {}
    cals = st.get("google_calendars") or []
    api_key = (st.get("google_calendar_api_key") or "").strip()
    target_id = (body or {}).get("calendar_id")
    selected = [c for c in cals if c.get("enabled", True) and (not target_id or c.get("id") == target_id)]
    if not selected:
        raise HTTPException(status_code=400, detail="Belum ada sumber Google Calendar aktif. Tambahkan URL iCal / Calendar ID terlebih dahulu.")

    now_iso = datetime.now(timezone.utc).isoformat()
    synced_count = 0
    errors = []
    for cal in selected:
        try:
            evs = await _fetch_google_calendar_events(cal, api_key)
            for ev in evs:
                await db.calendar_events.update_one(
                    {"calendar_id": cal["id"], "external_uid": ev["external_uid"]},
                    {"$set": {**ev, "synced_at": now_iso}, "$setOnInsert": {"id": str(uuid.uuid4()), "created_at": now_iso}},
                    upsert=True,
                )
                synced_count += 1
        except Exception as ex:
            logger.error(f"Google Calendar sync error ({cal.get('name')}): {ex}")
            errors.append(f"{cal.get('name')}: {ex}")

    return {"synced_events": synced_count, "calendars": len(selected), "errors": errors}


@api_router.get("/calendar/events")
async def list_calendar_events(
    bulan: Optional[int] = None,
    tahun: Optional[int] = None,
    category: Optional[str] = None,
    tanggal_mulai: Optional[str] = None,
    tanggal_selesai: Optional[str] = None,
    user: UserOut = Depends(current_user),
):
    q: dict = {}
    if category and category in CALENDAR_CATEGORIES:
        q["category"] = category
    if tanggal_mulai and tanggal_selesai:
        q["start_date"] = {"$lte": tanggal_selesai}
        q["end_date"] = {"$gte": tanggal_mulai}
    elif tahun and bulan:
        last_d = calendar.monthrange(int(tahun), int(bulan))[1]
        s_str = f"{int(tahun)}-{int(bulan):02d}-01"
        e_str = f"{int(tahun)}-{int(bulan):02d}-{last_d:02d}"
        q["start_date"] = {"$lte": e_str}
        q["end_date"] = {"$gte": s_str}
    elif tahun:
        q["start_date"] = {"$lte": f"{int(tahun)}-12-31"}
        q["end_date"] = {"$gte": f"{int(tahun)}-01-01"}
    return await db.calendar_events.find(q, {"_id": 0}).sort("start_date", 1).to_list(2000)


@api_router.post("/calendar/events")
async def create_calendar_event(body: dict, user: UserOut = Depends(require_admin)):
    title = (body.get("title") or "").strip()
    s_date = (body.get("start_date") or "").strip()
    e_date = (body.get("end_date") or s_date).strip()
    cat = body.get("category") if body.get("category") in CALENDAR_CATEGORIES else "jadwal_akademik"
    if not title or not re.match(r"^\d{4}-\d{2}-\d{2}$", s_date) or not re.match(r"^\d{4}-\d{2}-\d{2}$", e_date):
        raise HTTPException(status_code=400, detail="Judul & format tanggal (YYYY-MM-DD) wajib diisi")
    if e_date < s_date:
        raise HTTPException(status_code=400, detail="Tanggal selesai tidak boleh sebelum tanggal mulai")
    doc = {
        "id": str(uuid.uuid4()),
        "external_uid": "",
        "calendar_id": "manual",
        "calendar_name": "Kalender Sekolah",
        "title": title,
        "description": (body.get("description") or "").strip(),
        "start_date": s_date,
        "end_date": e_date,
        "category": cat,
        "color": _normalize_hex_color(body.get("color")),
        "source": "manual",
        "all_day": True,
        "created_by": user.user_id,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.calendar_events.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api_router.delete("/calendar/events/{ev_id}")
async def delete_calendar_event(ev_id: str, user: UserOut = Depends(require_admin)):
    res = await db.calendar_events.delete_one({"id": ev_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Agenda kalender tidak ditemukan")
    return {"ok": True}


@api_router.post("/backups/run-now")
async def run_backup_now(background: BackgroundTasks, user: UserOut = Depends(require_admin)):
    run_id = str(uuid.uuid4())
    await db.backup_log.insert_one({"run_id": run_id, "started_at": datetime.now(timezone.utc).isoformat(),
                                      "status": "queued", "manual_by": user.user_id})
    background.add_task(_do_weekly_backup, run_id)
    return {"ok": True, "run_id": run_id}



# ==================== USER ACTIVITY LOGS (KABID SDM) ====================
def _client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for", "")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else ""


def _describe_activity(method: str, path: str) -> tuple[str, str]:
    p = path.lower()
    verb = {"POST": "Menambah/memproses", "PUT": "Memperbarui", "PATCH": "Mengubah", "DELETE": "Menghapus"}.get(method, method)
    if "/auth/logout" in p:
        return "auth", "Logout dari aplikasi"
    if "/auth/login" in p or "/auth/google" in p or "/auth/session" in p:
        return "auth", "Login ke aplikasi"
    if "/auth/" in p or "/2fa" in p:
        return "auth", f"{verb} keamanan akun / autentikasi"
    if "/employees" in p:
        if "/resign" in p:
            return "pegawai", "Memproses resign pegawai"
        if "/activate" in p:
            return "pegawai", "Mengaktifkan kembali pegawai"
        if "/bulk-status" in p:
            return "pegawai", "Mengubah status kepegawaian massal"
        if "/import" in p:
            return "pegawai", "Mengimport data pegawai"
        if "/photo" in p:
            return "pegawai", "Mengunggah foto pegawai"
        return "pegawai", f"{verb} data pegawai"
    if "/gaji" in p:
        if "/approve" in p or "/bulk-approve" in p:
            return "gaji", "Menyetujui slip gaji"
        if "/unapprove" in p:
            return "gaji", "Membatalkan persetujuan slip gaji"
        if "/bulk" in p:
            return "gaji", "Generate gaji/bonus massal"
        if "/email" in p:
            return "gaji", "Mengirim email slip gaji"
        if "/periode" in p:
            return "gaji", "Mengatur periode penggajian"
        return "gaji", f"{verb} data slip gaji / komponen"
    if "/presensi" in p:
        if "/fingerspot/sync" in p:
            return "presensi", "Sinkronisasi Push Server Fingerspot"
        if "/fingerspot/ack-stuck" in p:
            return "presensi", "Melewati & ACK antrean macet Fingerspot"
        if "/fingerspot/reprocess" in p:
            return "presensi", "Memproses ulang log Fingerspot"
        if "/fingerspot/config" in p:
            return "presensi", "Mengubah konfigurasi Push Server Fingerspot"
        if "/aturan" in p or "/jam-masuk" in p:
            return "presensi", "Menyimpan aturan jam masuk / pulang jabatan"
        if "/import" in p:
            return "presensi", "Mengimport file presensi"
        if "/pins" in p:
            return "presensi", "Mengubah pemetaan PIN presensi"
        return "presensi", f"{verb} data presensi"
    if "/upa" in p:
        if "/managers" in p:
            return "upa", "Mengubah penunjukan Pengelola UPA"
        if "/indikator" in p:
            return "upa", "Memperbarui indikator Mu'asyirot UPA"
        if "/sessions" in p:
            return "upa", f"{verb} presensi / capaian Mu'asyirot UPA"
        if "/groups" in p:
            return "upa", f"{verb} kelompok pembinaan / anggota UPA"
        return "upa", f"{verb} data Halaqoh / UPA"
    if "/penilaian" in p or "/kegiatan-yayasan" in p:
        if "/kegiatan-yayasan" in p and "/kehadiran" in p:
            return "penilaian", "Menyimpan checklist kehadiran kegiatan Yayasan"
        if "/kegiatan-yayasan" in p:
            return "penilaian", f"{verb} kegiatan Yayasan"
        if "/locks" in p or "/lock" in p:
            return "penilaian", "Mengubah status kunci masa penilaian"
        if "/approve" in p or "/bulk-approve" in p:
            return "penilaian", "Menyetujui/mengubah status persetujuan penilaian"
        if "/atasan-tidak-langsung" in p or "/tier2" in p:
            return "penilaian", "Menyimpan/mengedit penilaian Tier 2"
        if "/disiplin-kabid" in p:
            return "penilaian", "Menyimpan nilai kedisiplinan Kabid SDM"
        if "/atasan" in p:
            return "penilaian", "Mengedit nilai penilaian Tier 1"
        return "penilaian", f"{verb} penilaian kinerja pegawai"
    if "/cuti" in p:
        return "cuti", f"{verb} pengajuan/aturan cuti"
    if "/users" in p:
        return "pengguna", f"{verb} akun pengguna / role"
    if "/integrations/dms" in p:
        if "/test" in p:
            return "integrasi", "Menguji koneksi THI-Connect"
        if "/sync" in p or "/push-all" in p:
            return "integrasi", "Menjalankan batch sync data ke THI-Connect"
        if "/config" in p:
            return "integrasi", "Memperbarui konfigurasi integrasi THI-Connect"
        return "integrasi", f"{verb} integrasi THI-Connect"
    if "/master" in p or "/settings" in p or "/penilaian-aspek" in p or "/gaji-presets" in p:
        return "master", f"{verb} data master / pengaturan sistem"
    if "/announcements" in p:
        return "pengumuman", f"{verb} pengumuman"
    if "/calendar" in p:
        return "kalender", f"{verb} agenda kalender"
    if "/backups" in p:
        return "backup", "Menjalankan/mengelola backup data"
    return "lainnya", f"{verb} ({path})"


async def _record_activity_log(
    user_doc: dict,
    category: str,
    method: str,
    path: str,
    summary: str,
    status_code: int = 200,
    ip: str = "",
) -> None:
    try:
        doc = {
            "id": str(uuid.uuid4()),
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "user_id": user_doc.get("user_id") or "",
            "user_name": user_doc.get("name") or "-",
            "user_email": user_doc.get("email") or "-",
            "user_role": user_doc.get("role") or "-",
            "category": category,
            "method": method,
            "path": path,
            "summary": summary,
            "status_code": int(status_code or 200),
            "ip": ip or "",
        }
        await db.activity_logs.insert_one(doc)
    except Exception as ex:
        logger.warning(f"Failed recording activity log: {ex}")


async def _resolve_user_doc_for_audit(request: Request) -> Optional[dict]:
    token = request.cookies.get("session_token")
    auth_hdr = request.headers.get("authorization") or ""
    if not token and auth_hdr.startswith("Bearer "):
        token = auth_hdr.split(" ", 1)[1]
    if not token:
        return None
    sess = await db.user_sessions.find_one({"session_token": token}, {"_id": 0, "user_id": 1})
    if not sess:
        return None
    return await db.users.find_one({"user_id": sess["user_id"]}, {"_id": 0, "user_id": 1, "name": 1, "email": 1, "role": 1})


@api_router.get("/activity-logs")
async def list_activity_logs(
    user_id: Optional[str] = None,
    role: Optional[str] = None,
    category: Optional[str] = None,
    q: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    limit: int = Query(150, ge=1, le=500),
    user: UserOut = Depends(require_superadmin_or_viewer),
):
    flt: dict = {}
    if user_id and user_id != "all":
        flt["user_id"] = user_id
    if role and role != "all":
        flt["user_role"] = role
    if category and category != "all":
        flt["category"] = category
    if date_from:
        flt.setdefault("timestamp", {})["$gte"] = f"{date_from.strip()}T00:00:00"
    if date_to:
        flt.setdefault("timestamp", {})["$lte"] = f"{date_to.strip()}T23:59:59.999999+99:99"
    if q and q.strip():
        rx = {"$regex": re.escape(q.strip()), "$options": "i"}
        flt["$or"] = [
            {"user_name": rx},
            {"user_email": rx},
            {"summary": rx},
            {"path": rx},
            {"category": rx},
        ]
    total = await db.activity_logs.count_documents(flt)
    items = await db.activity_logs.find(flt, {"_id": 0}).sort("timestamp", -1).limit(limit).to_list(limit)
    today_wib = datetime.now(timezone(timedelta(hours=7))).date().isoformat()
    today_count = await db.activity_logs.count_documents({"timestamp": {"$gte": f"{today_wib}T00:00:00"}})
    users_list = await db.users.find({}, {"_id": 0, "user_id": 1, "name": 1, "email": 1, "role": 1}).sort("name", 1).to_list(1000)
    return {"total": total, "today_count": today_count, "items": items, "users": users_list}


@api_router.get("/activity-logs/export")
async def export_activity_logs(
    user_id: Optional[str] = None,
    role: Optional[str] = None,
    category: Optional[str] = None,
    q: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    user: UserOut = Depends(require_superadmin_or_viewer),
):
    flt: dict = {}
    if user_id and user_id != "all":
        flt["user_id"] = user_id
    if role and role != "all":
        flt["user_role"] = role
    if category and category != "all":
        flt["category"] = category
    if date_from:
        flt.setdefault("timestamp", {})["$gte"] = f"{date_from.strip()}T00:00:00"
    if date_to:
        flt.setdefault("timestamp", {})["$lte"] = f"{date_to.strip()}T23:59:59.999999+99:99"
    if q and q.strip():
        rx = {"$regex": re.escape(q.strip()), "$options": "i"}
        flt["$or"] = [{"user_name": rx}, {"user_email": rx}, {"summary": rx}, {"path": rx}]
    items = await db.activity_logs.find(flt, {"_id": 0}).sort("timestamp", -1).limit(2000).to_list(2000)
    wb = Workbook()
    ws = wb.active
    ws.title = "Log Aktivitas User"
    headers = ["Waktu (UTC)", "Nama User", "Email", "Role", "Kategori", "Ringkasan Aktivitas", "Method", "Endpoint", "Status", "IP"]
    ws.append(headers)
    for cell in ws[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="047857")
    for it in items:
        ws.append([
            it.get("timestamp", ""),
            it.get("user_name", ""),
            it.get("user_email", ""),
            it.get("user_role", ""),
            it.get("category", ""),
            it.get("summary", ""),
            it.get("method", ""),
            it.get("path", ""),
            it.get("status_code", 200),
            it.get("ip", ""),
        ])
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=log_aktivitas_user.xlsx"},
    )


# ==================== HALAQOH / PEMBINAAN UPA ====================
UPA_JENJANG = ["Muda", "Pratama", "Madya", "Dewasa"]

DEFAULT_UPA_INDIKATOR_JENJANG: dict[str, list[str]] = {
    "Muda": [
        "Tilawah Al-Qur'an (Min. 30 Ayat/Hari)",
        "Shalat Berjamaah & Dhuha",
        "Al-Ma'tsurat / Dzikir Harian",
        "Puasa Sunnah",
        "Hafalan / Tsaqofah Dasar",
    ],
    "Pratama": [
        "Tilawah Al-Qur'an (Min. 1/2 Juz/Hari)",
        "Shalat Berjamaah, Dhuha & Rawatib",
        "Qiyamullail / Tahajjud",
        "Al-Ma'tsurat Pagi & Petang",
        "Infaq & Kajian Pekanan",
    ],
    "Madya": [
        "Tilawah Al-Qur'an (Min. 1 Juz/Hari)",
        "Shalat Berjamaah & Qiyamullail Rutin",
        "Al-Ma'tsurat Pagi & Petang",
        "Puasa Sunnah Senin-Kamis & Infaq",
        "Hafalan, Tadabbur & Pelayanan Dakwah",
    ],
    "Dewasa": [
        "Tilawah & Tadabbur Al-Qur'an Harian",
        "Qiyamullail, Dhuha & Sunnah Rawatib",
        "Al-Ma'tsurat & Istighfar Harian",
        "Puasa Sunnah, Ziswaf & Keteladanan",
        "Pembinaan, Dakwah & Penguasaan Tsaqofah",
    ],
}

DEFAULT_UPA_INDIKATOR = list(DEFAULT_UPA_INDIKATOR_JENJANG["Muda"])


def _normalize_upa_jenjang(val: Optional[str], default: str = "Muda") -> str:
    s = str(val or "").strip().lower()
    for j in UPA_JENJANG:
        if s == j.lower():
            return j
    return default


def _clean_upa_indikator(raw) -> list[str]:
    out = []
    seen = set()
    for x in (raw or []):
        s = str(x or "").strip()
        if not s:
            continue
        low = s.lower()
        if low in seen:
            continue
        seen.add(low)
        out.append(s)
    return out


async def _get_upa_indikator_by_jenjang() -> dict[str, list[str]]:
    st = await db.settings.find_one({"_id": "app"}, {"_id": 0, "upa_indikator": 1, "upa_indikator_jenjang": 1}) or {}
    raw_map = st.get("upa_indikator_jenjang") if isinstance(st.get("upa_indikator_jenjang"), dict) else {}
    raw_ci = {str(k or "").strip().lower(): v for k, v in raw_map.items()}
    legacy = _clean_upa_indikator(st.get("upa_indikator") or [])
    result: dict[str, list[str]] = {}
    for j in UPA_JENJANG:
        cleaned = _clean_upa_indikator(raw_ci.get(j.lower()) or [])
        if cleaned:
            result[j] = cleaned
        elif j == "Muda" and legacy:
            result[j] = legacy
        else:
            result[j] = list(DEFAULT_UPA_INDIKATOR_JENJANG[j])
    return result


async def _get_upa_indikator_list() -> list[str]:
    by_j = await _get_upa_indikator_by_jenjang()
    return by_j.get("Muda", list(DEFAULT_UPA_INDIKATOR))


def _clean_anggota_jenjang(raw, allowed_ids: set[str], group_jenjang: str) -> dict[str, str]:
    if not isinstance(raw, dict):
        return {}
    out: dict[str, str] = {}
    for eid, val in raw.items():
        clean_eid = str(eid or "").strip()
        if not clean_eid or clean_eid not in allowed_ids:
            continue
        norm = _normalize_upa_jenjang(val, default="")
        if norm and norm != group_jenjang:
            out[clean_eid] = norm
    return out


def _sanitize_capaian_anggota(raw, allowed_emp_ids: set[str]) -> dict:
    if not isinstance(raw, dict):
        return {}
    out = {}
    for eid, entry in raw.items():
        clean_eid = str(eid or "").strip()
        if not clean_eid or clean_eid not in allowed_emp_ids or not isinstance(entry, dict):
            continue
        ind_in = entry.get("indikator")
        ind_clean = {}
        if isinstance(ind_in, dict):
            for k, v in ind_in.items():
                kn = str(k or "").strip()
                if not kn:
                    continue
                if isinstance(v, bool):
                    if v:
                        ind_clean[kn] = "Ya"
                else:
                    sv = str(v or "").strip()
                    if sv:
                        ind_clean[kn] = sv
        cat = str(entry.get("catatan") or "").strip()
        if ind_clean or cat:
            out[clean_eid] = {"indikator": ind_clean, "catatan": cat}
    return out


def _enrich_upa_group_for_user(g: dict, emp_map: dict, user: UserOut) -> dict:
    is_mgr = _is_upa_manager(user)
    emp_id = user.employee_id or ""
    p_ids = list(dict.fromkeys(g.get("pembina_ids") or []))
    a_ids = list(dict.fromkeys(g.get("anggota_ids") or []))
    group_jenjang = _normalize_upa_jenjang(g.get("jenjang"), "Muda")
    raw_aj = g.get("anggota_jenjang") if isinstance(g.get("anggota_jenjang"), dict) else {}
    is_pembina = bool(emp_id and emp_id in p_ids)
    is_anggota = bool(emp_id and emp_id in a_ids)
    can_manage_group = is_mgr
    can_input_presensi = is_mgr or is_pembina
    can_view_muasyirot = is_mgr or is_pembina or user.role == "viewer"
    can_view_members = can_input_presensi or user.role == "viewer"

    def _brief(eid: str, include_jenjang: bool = False) -> dict:
        e = emp_map.get(eid) or {}
        d = {
            "id": eid,
            "nama": e.get("nama") or "(Pegawai)",
            "nip": e.get("nip") or "",
            "jabatan": e.get("jabatan") or "",
            "unit": e.get("unit") or "",
        }
        if include_jenjang:
            d["jenjang"] = _normalize_upa_jenjang(raw_aj.get(eid), group_jenjang)
        return d

    anggota_out = [_brief(x, True) for x in a_ids] if can_view_members else ([_brief(emp_id, True)] if is_anggota else [])
    anggota_jenjang_out = (
        {eid: _normalize_upa_jenjang(val, group_jenjang) for eid, val in raw_aj.items() if eid in a_ids}
        if can_view_members
        else {}
    )
    return {
        "id": g["id"],
        "kode_upa": g.get("kode_upa") or "",
        "nama_upa": g.get("nama_upa") or "",
        "jenjang": group_jenjang,
        "aktif": bool(g.get("aktif", True)),
        "pembina_ids": p_ids,
        "pembina": [_brief(x) for x in p_ids],
        "anggota_ids": a_ids if can_view_members else ([emp_id] if is_anggota else []),
        "anggota": anggota_out,
        "anggota_jenjang": anggota_jenjang_out,
        "jumlah_anggota": len(a_ids),
        "can_manage_group": can_manage_group,
        "can_input_presensi": can_input_presensi,
        "can_view_muasyirot": can_view_muasyirot,
        "my_role": "pengelola" if is_mgr else ("pembina" if is_pembina else ("viewer" if user.role == "viewer" else ("anggota" if is_anggota else "none"))),
        "created_at": g.get("created_at") or "",
        "updated_at": g.get("updated_at") or "",
    }


async def _load_visible_upa_groups(user: UserOut) -> tuple[list[dict], dict]:
    is_mgr = _is_upa_manager(user)
    emp_id = user.employee_id or ""
    if is_mgr or user.role == "viewer":
        raw_groups = await db.upa_groups.find({}, {"_id": 0}).sort("kode_upa", 1).to_list(1000)
    elif emp_id:
        raw_groups = await db.upa_groups.find(
            {"$or": [{"pembina_ids": emp_id}, {"anggota_ids": emp_id}]},
            {"_id": 0},
        ).sort("kode_upa", 1).to_list(1000)
    else:
        raw_groups = []
    emp_ids_needed = set()
    for g in raw_groups:
        emp_ids_needed.update(g.get("pembina_ids") or [])
        emp_ids_needed.update(g.get("anggota_ids") or [])
    emps = await db.employees.find(
        {"id": {"$in": list(emp_ids_needed)}},
        {"_id": 0, "id": 1, "nama": 1, "nip": 1, "jabatan": 1, "unit": 1, "status_aktif": 1},
    ).to_list(5000) if emp_ids_needed else []
    emp_map = {e["id"]: e for e in emps}
    return [_enrich_upa_group_for_user(g, emp_map, user) for g in raw_groups], {g["id"]: g for g in raw_groups}


@api_router.get("/upa/context")
async def get_upa_context(user: UserOut = Depends(current_user)):
    is_mgr = _is_upa_manager(user)
    groups, _ = await _load_visible_upa_groups(user)
    is_pembina = any(g.get("can_input_presensi") and not is_mgr for g in groups) or bool(user.is_upa_pembina)
    is_anggota = any(g.get("my_role") == "anggota" for g in groups) or bool(user.is_upa_anggota)
    can_see_indikator = is_mgr or is_pembina or user.role == "viewer"
    indikator_by_jenjang = await _get_upa_indikator_by_jenjang() if can_see_indikator else {}
    indikator = indikator_by_jenjang.get("Muda", []) if can_see_indikator else []
    employees_list = []
    if is_mgr:
        employees_list = await db.employees.find(
            {"status_aktif": {"$ne": "resign"}},
            {"_id": 0, "id": 1, "nama": 1, "nip": 1, "jabatan": 1, "unit": 1},
        ).sort("nama", 1).to_list(5000)
    return {
        "is_manager": is_mgr,
        "is_kabid_sdm": user.role == "kabid_sdm",
        "is_pembina": is_pembina,
        "is_anggota": is_anggota,
        "jenjang_options": list(UPA_JENJANG),
        "indikator": indikator,
        "indikator_by_jenjang": indikator_by_jenjang,
        "employees": employees_list,
        "groups": groups,
    }


@api_router.get("/upa/managers")
async def list_upa_managers(user: UserOut = Depends(require_superadmin)):
    """Kabid SDM views all users and who is designated as Pengelola UPA."""
    users_docs = await db.users.find(
        {"role": {"$ne": "kabid_sdm"}},
        {"_id": 0, "user_id": 1, "name": 1, "email": 1, "role": 1, "employee_id": 1, "is_pengelola_upa": 1},
    ).sort("name", 1).to_list(1000)
    for u in users_docs:
        u["is_pengelola_upa"] = bool(u.get("is_pengelola_upa", False))
    return users_docs


@api_router.patch("/upa/managers/{user_id}")
async def set_upa_manager(user_id: str, body: dict, user: UserOut = Depends(require_superadmin)):
    """Kabid SDM designates/removes another user as Pengelola UPA (same UPA management authority)."""
    target = await db.users.find_one({"user_id": user_id}, {"_id": 0, "user_id": 1, "role": 1})
    if not target:
        raise HTTPException(status_code=404, detail="Pengguna tidak ditemukan")
    val = bool(body.get("is_pengelola_upa", False))
    await db.users.update_one({"user_id": user_id}, {"$set": {"is_pengelola_upa": val}})
    return {"ok": True, "user_id": user_id, "is_pengelola_upa": val}


@api_router.get("/upa/indikator")
async def get_upa_indikator(user: UserOut = Depends(current_user)):
    if not (_is_upa_manager(user) or user.is_upa_pembina):
        raise HTTPException(status_code=403, detail="Indikator Mu'asyirot hanya dapat diakses oleh Kabid SDM, Pengelola UPA, atau Pembina UPA")
    by_j = await _get_upa_indikator_by_jenjang()
    return {
        "jenjang_options": list(UPA_JENJANG),
        "indikator_by_jenjang": by_j,
        "indikator": by_j.get("Muda", []),
    }


@api_router.put("/upa/indikator")
async def put_upa_indikator(body: dict, user: UserOut = Depends(require_upa_manager)):
    current_by_j = await _get_upa_indikator_by_jenjang()
    if isinstance(body.get("indikator_by_jenjang"), dict):
        raw_map = {str(k or "").strip().lower(): v for k, v in body["indikator_by_jenjang"].items()}
        next_map: dict[str, list[str]] = {}
        for j in UPA_JENJANG:
            cleaned = _clean_upa_indikator(raw_map.get(j.lower()) if j.lower() in raw_map else current_by_j[j])
            if not cleaned:
                raise HTTPException(status_code=400, detail=f"Minimal 1 indikator Mu'asyirot wajib diisi untuk jenjang {j}")
            next_map[j] = cleaned
    elif body.get("jenjang"):
        target_j = _normalize_upa_jenjang(body.get("jenjang"), default="")
        if not target_j:
            raise HTTPException(status_code=400, detail="Jenjang UPA tidak valid (pilih Muda, Pratama, Madya, atau Dewasa)")
        items = _clean_upa_indikator(body.get("indikator") or [])
        if not items:
            raise HTTPException(status_code=400, detail=f"Minimal 1 indikator capaian / Mu'asyirot wajib diisi untuk jenjang {target_j}")
        next_map = {**current_by_j, target_j: items}
    else:
        items = _clean_upa_indikator(body.get("indikator") or [])
        if not items:
            raise HTTPException(status_code=400, detail="Minimal 1 indikator capaian / Mu'asyirot wajib diisi")
        next_map = {**current_by_j, "Muda": items}
    await db.settings.update_one(
        {"_id": "app"},
        {"$set": {"upa_indikator_jenjang": next_map, "upa_indikator": next_map["Muda"]}},
        upsert=True,
    )
    return {
        "jenjang_options": list(UPA_JENJANG),
        "indikator_by_jenjang": next_map,
        "indikator": next_map["Muda"],
    }


@api_router.get("/upa/groups")
async def list_upa_groups(user: UserOut = Depends(current_user)):
    groups, _ = await _load_visible_upa_groups(user)
    return groups


@api_router.post("/upa/groups")
async def create_upa_group(body: dict, user: UserOut = Depends(require_upa_manager)):
    kode = str(body.get("kode_upa") or "").strip().upper()
    if not kode:
        raise HTTPException(status_code=400, detail="Kode UPA wajib diisi")
    dup = await db.upa_groups.find_one({"kode_upa": {"$regex": f"^{re.escape(kode)}$", "$options": "i"}}, {"_id": 0, "id": 1})
    if dup:
        raise HTTPException(status_code=400, detail=f"Kode UPA '{kode}' sudah digunakan")
    pembina_ids = list(dict.fromkeys([str(x).strip() for x in (body.get("pembina_ids") or []) if str(x).strip()]))
    p_set = set(pembina_ids)
    anggota_ids = list(dict.fromkeys([str(x).strip() for x in (body.get("anggota_ids") or []) if str(x).strip() and str(x).strip() not in p_set]))
    if not pembina_ids:
        raise HTTPException(status_code=400, detail="Minimal 1 Pembina UPA wajib dipilih")
    all_eids = list(set(pembina_ids) | set(anggota_ids))
    valid_eids = {e["id"] for e in await db.employees.find({"id": {"$in": all_eids}}, {"_id": 0, "id": 1}).to_list(5000)}
    pembina_ids = [x for x in pembina_ids if x in valid_eids]
    anggota_ids = [x for x in anggota_ids if x in valid_eids]
    if not pembina_ids:
        raise HTTPException(status_code=400, detail="Data pegawai pembina tidak ditemukan")
    group_jenjang = _normalize_upa_jenjang(body.get("jenjang"), "Muda")
    anggota_jenjang = _clean_anggota_jenjang(body.get("anggota_jenjang"), set(anggota_ids), group_jenjang)
    now_iso = datetime.now(timezone.utc).isoformat()
    doc = {
        "id": str(uuid.uuid4()),
        "kode_upa": kode,
        "nama_upa": str(body.get("nama_upa") or "").strip(),
        "jenjang": group_jenjang,
        "pembina_ids": pembina_ids,
        "anggota_ids": anggota_ids,
        "anggota_jenjang": anggota_jenjang,
        "aktif": bool(body.get("aktif", True)),
        "created_by": user.user_id,
        "created_by_name": user.name,
        "created_at": now_iso,
        "updated_at": now_iso,
        "updated_by": user.name,
    }
    await db.upa_groups.insert_one(doc)
    doc.pop("_id", None)
    emps = await db.employees.find({"id": {"$in": all_eids}}, {"_id": 0, "id": 1, "nama": 1, "nip": 1, "jabatan": 1, "unit": 1}).to_list(5000)
    return _enrich_upa_group_for_user(doc, {e["id"]: e for e in emps}, user)


@api_router.put("/upa/groups/{upa_id}")
async def update_upa_group(upa_id: str, body: dict, user: UserOut = Depends(require_upa_manager)):
    existing = await db.upa_groups.find_one({"id": upa_id}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Kelompok UPA tidak ditemukan")
    kode = str(body.get("kode_upa") if "kode_upa" in body else existing.get("kode_upa") or "").strip().upper()
    if not kode:
        raise HTTPException(status_code=400, detail="Kode UPA wajib diisi")
    dup = await db.upa_groups.find_one(
        {"id": {"$ne": upa_id}, "kode_upa": {"$regex": f"^{re.escape(kode)}$", "$options": "i"}},
        {"_id": 0, "id": 1},
    )
    if dup:
        raise HTTPException(status_code=400, detail=f"Kode UPA '{kode}' sudah dipakai kelompok lain")
    pembina_ids = list(dict.fromkeys([
        str(x).strip()
        for x in (body.get("pembina_ids") if "pembina_ids" in body else existing.get("pembina_ids") or [])
        if str(x).strip()
    ]))
    p_set = set(pembina_ids)
    anggota_ids = list(dict.fromkeys([
        str(x).strip()
        for x in (body.get("anggota_ids") if "anggota_ids" in body else existing.get("anggota_ids") or [])
        if str(x).strip() and str(x).strip() not in p_set
    ]))
    if not pembina_ids:
        raise HTTPException(status_code=400, detail="Minimal 1 Pembina UPA wajib dipilih")
    all_eids = list(set(pembina_ids) | set(anggota_ids))
    valid_eids = {e["id"] for e in await db.employees.find({"id": {"$in": all_eids}}, {"_id": 0, "id": 1}).to_list(5000)}
    pembina_ids = [x for x in pembina_ids if x in valid_eids]
    anggota_ids = [x for x in anggota_ids if x in valid_eids]
    if not pembina_ids:
        raise HTTPException(status_code=400, detail="Data pegawai pembina tidak ditemukan")
    group_jenjang = _normalize_upa_jenjang(
        body.get("jenjang") if "jenjang" in body else existing.get("jenjang"),
        "Muda",
    )
    raw_aj = body.get("anggota_jenjang") if "anggota_jenjang" in body else existing.get("anggota_jenjang")
    anggota_jenjang = _clean_anggota_jenjang(raw_aj, set(anggota_ids), group_jenjang)
    updates = {
        "kode_upa": kode,
        "nama_upa": str(body.get("nama_upa") if "nama_upa" in body else existing.get("nama_upa") or "").strip(),
        "jenjang": group_jenjang,
        "pembina_ids": pembina_ids,
        "anggota_ids": anggota_ids,
        "anggota_jenjang": anggota_jenjang,
        "aktif": bool(body.get("aktif", existing.get("aktif", True))),
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "updated_by": user.name,
    }
    await db.upa_groups.update_one({"id": upa_id}, {"$set": updates})
    merged = {**existing, **updates}
    emps = await db.employees.find({"id": {"$in": all_eids}}, {"_id": 0, "id": 1, "nama": 1, "nip": 1, "jabatan": 1, "unit": 1}).to_list(5000)
    return _enrich_upa_group_for_user(merged, {e["id"]: e for e in emps}, user)


@api_router.delete("/upa/groups/{upa_id}")
async def delete_upa_group(upa_id: str, user: UserOut = Depends(require_upa_manager)):
    res = await db.upa_groups.delete_one({"id": upa_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Kelompok UPA tidak ditemukan")
    await db.upa_sessions.delete_many({"upa_id": upa_id})
    return {"ok": True}


def _session_view_for_user(s: dict, group: dict, user: UserOut) -> dict:
    is_mgr = _is_upa_manager(user)
    emp_id = user.employee_id or ""
    is_pembina = bool(emp_id and emp_id in (group.get("pembina_ids") or []))
    can_view_muasyirot = is_mgr or is_pembina
    hadir_ids = list(dict.fromkeys(s.get("hadir_ids") or []))
    total_anggota = len(group.get("anggota_ids") or [])
    base = {
        "id": s["id"],
        "upa_id": s["upa_id"],
        "kode_upa": group.get("kode_upa") or "",
        "nama_upa": group.get("nama_upa") or "",
        "jenjang": _normalize_upa_jenjang(group.get("jenjang"), "Muda"),
        "tanggal": s.get("tanggal") or "",
        "materi": s.get("materi") or "",
        "catatan": s.get("catatan") or "",
        "total_hadir": len(hadir_ids),
        "total_anggota": total_anggota,
        "my_hadir": bool(emp_id and emp_id in hadir_ids),
        "can_edit": can_view_muasyirot,
        "can_view_muasyirot": can_view_muasyirot,
        "created_by_name": s.get("created_by_name") or "",
        "updated_by_name": s.get("updated_by_name") or "",
        "created_at": s.get("created_at") or "",
        "updated_at": s.get("updated_at") or "",
    }
    if can_view_muasyirot:
        base["hadir_ids"] = hadir_ids
        base["capaian_anggota"] = s.get("capaian_anggota") or {}
    else:
        # Strict isolation: Anggota UPA hanya bisa melihat progress kehadiran dirinya saja, tanpa capaian mu'asyirot
        base["hadir_ids"] = [emp_id] if base["my_hadir"] else []
    return base


@api_router.get("/upa/sessions")
async def list_upa_sessions(
    upa_id: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    user: UserOut = Depends(current_user),
):
    _, raw_group_map = await _load_visible_upa_groups(user)
    if not raw_group_map:
        return []
    allowed_ids = list(raw_group_map.keys())
    if upa_id and upa_id != "all":
        if upa_id not in raw_group_map:
            raise HTTPException(status_code=403, detail="Tidak berhak mengakses kelompok UPA ini")
        allowed_ids = [upa_id]
    q: dict = {"upa_id": {"$in": allowed_ids}}
    if date_from:
        q.setdefault("tanggal", {})["$gte"] = date_from.strip()[:10]
    if date_to:
        q.setdefault("tanggal", {})["$lte"] = date_to.strip()[:10]
    docs = await db.upa_sessions.find(q, {"_id": 0}).sort([("tanggal", -1), ("created_at", -1)]).to_list(1000)
    return [_session_view_for_user(d, raw_group_map[d["upa_id"]], user) for d in docs if d.get("upa_id") in raw_group_map]


@api_router.post("/upa/sessions")
async def create_upa_session(body: dict, user: UserOut = Depends(current_user)):
    upa_id = str(body.get("upa_id") or "").strip()
    if not upa_id:
        raise HTTPException(status_code=400, detail="Kelompok UPA wajib dipilih")
    group = await db.upa_groups.find_one({"id": upa_id}, {"_id": 0})
    if not group:
        raise HTTPException(status_code=404, detail="Kelompok UPA tidak ditemukan")
    is_mgr = _is_upa_manager(user)
    is_pembina = bool(user.employee_id and user.employee_id in (group.get("pembina_ids") or []))
    if not (is_mgr or is_pembina):
        raise HTTPException(status_code=403, detail="Hanya Pembina UPA kelompok ini, Pengelola UPA, atau Kabid SDM yang dapat mengisi presensi")

    parsed = _parse_date_str(body.get("tanggal"))
    if not parsed:
        raise HTTPException(status_code=400, detail="Tanggal pertemuan UPA wajib diisi dengan format YYYY-MM-DD")
    tgl_iso = parsed.isoformat()

    dup = await db.upa_sessions.find_one({"upa_id": upa_id, "tanggal": tgl_iso}, {"_id": 0, "id": 1})
    if dup:
        raise HTTPException(status_code=400, detail=f"Pertemuan UPA pada tanggal {tgl_iso} sudah tercatat. Silakan edit data yang sudah ada.")

    anggota_set = set(group.get("anggota_ids") or [])
    hadir_ids = list(dict.fromkeys([str(x).strip() for x in (body.get("hadir_ids") or []) if str(x).strip() in anggota_set]))
    capaian = _sanitize_capaian_anggota(body.get("capaian_anggota"), anggota_set)
    now_iso = datetime.now(timezone.utc).isoformat()
    doc = {
        "id": str(uuid.uuid4()),
        "upa_id": upa_id,
        "tanggal": tgl_iso,
        "materi": str(body.get("materi") or "").strip(),
        "catatan": str(body.get("catatan") or "").strip(),
        "hadir_ids": hadir_ids,
        "capaian_anggota": capaian,
        "created_by": user.user_id,
        "created_by_name": user.name,
        "created_at": now_iso,
        "updated_at": now_iso,
        "updated_by_name": user.name,
    }
    await db.upa_sessions.insert_one(doc)
    doc.pop("_id", None)
    return _session_view_for_user(doc, group, user)


@api_router.put("/upa/sessions/{sid}")
async def update_upa_session(sid: str, body: dict, user: UserOut = Depends(current_user)):
    existing = await db.upa_sessions.find_one({"id": sid}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Pertemuan UPA tidak ditemukan")
    group = await db.upa_groups.find_one({"id": existing["upa_id"]}, {"_id": 0})
    if not group:
        raise HTTPException(status_code=404, detail="Kelompok UPA tidak ditemukan")
    is_mgr = _is_upa_manager(user)
    is_pembina = bool(user.employee_id and user.employee_id in (group.get("pembina_ids") or []))
    if not (is_mgr or is_pembina):
        raise HTTPException(status_code=403, detail="Hanya Pembina UPA kelompok ini, Pengelola UPA, atau Kabid SDM yang dapat mengubah pertemuan UPA")

    updates: dict = {
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "updated_by_name": user.name,
    }
    if "tanggal" in body:
        parsed = _parse_date_str(body.get("tanggal"))
        if not parsed:
            raise HTTPException(status_code=400, detail="Format tanggal pertemuan tidak valid (YYYY-MM-DD)")
        tgl_iso = parsed.isoformat()
        if tgl_iso != existing.get("tanggal"):
            dup = await db.upa_sessions.find_one({"id": {"$ne": sid}, "upa_id": existing["upa_id"], "tanggal": tgl_iso}, {"_id": 0, "id": 1})
            if dup:
                raise HTTPException(status_code=400, detail=f"Pertemuan UPA tanggal {tgl_iso} sudah ada")
        updates["tanggal"] = tgl_iso
    if "materi" in body:
        updates["materi"] = str(body.get("materi") or "").strip()
    if "catatan" in body:
        updates["catatan"] = str(body.get("catatan") or "").strip()
    anggota_set = set(group.get("anggota_ids") or [])
    if "hadir_ids" in body:
        updates["hadir_ids"] = list(dict.fromkeys([str(x).strip() for x in (body.get("hadir_ids") or []) if str(x).strip() in anggota_set]))
    if "capaian_anggota" in body:
        updates["capaian_anggota"] = _sanitize_capaian_anggota(body.get("capaian_anggota"), anggota_set)
    await db.upa_sessions.update_one({"id": sid}, {"$set": updates})
    merged = {**existing, **updates}
    return _session_view_for_user(merged, group, user)


@api_router.delete("/upa/sessions/{sid}")
async def delete_upa_session(sid: str, user: UserOut = Depends(current_user)):
    existing = await db.upa_sessions.find_one({"id": sid}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Pertemuan UPA tidak ditemukan")
    group = await db.upa_groups.find_one({"id": existing["upa_id"]}, {"_id": 0})
    is_mgr = _is_upa_manager(user)
    is_pembina = bool(group and user.employee_id and user.employee_id in (group.get("pembina_ids") or []))
    if not (is_mgr or is_pembina):
        raise HTTPException(status_code=403, detail="Tidak berhak menghapus pertemuan UPA ini")
    await db.upa_sessions.delete_one({"id": sid})
    return {"ok": True}


@api_router.get("/upa/rekap")
async def get_upa_rekap(
    upa_id: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    user: UserOut = Depends(current_user),
):
    groups, raw_group_map = await _load_visible_upa_groups(user)
    if not raw_group_map:
        return {"groups": []}
    if upa_id and upa_id != "all":
        if upa_id not in raw_group_map:
            raise HTTPException(status_code=403, detail="Tidak berhak mengakses kelompok UPA ini")
        groups = [g for g in groups if g["id"] == upa_id]

    target_ids = [g["id"] for g in groups]
    sq: dict = {"upa_id": {"$in": target_ids}}
    if date_from:
        sq.setdefault("tanggal", {})["$gte"] = date_from.strip()[:10]
    if date_to:
        sq.setdefault("tanggal", {})["$lte"] = date_to.strip()[:10]
    sessions = await db.upa_sessions.find(sq, {"_id": 0}).sort([("tanggal", -1), ("created_at", -1)]).to_list(5000)

    sessions_by_upa: dict[str, list[dict]] = {}
    for s in sessions:
        sessions_by_upa.setdefault(s["upa_id"], []).append(s)

    is_mgr = _is_upa_manager(user)
    emp_id = user.employee_id or ""
    result_groups = []
    for g in groups:
        raw_g = raw_group_map[g["id"]]
        is_pembina = bool(emp_id and emp_id in (raw_g.get("pembina_ids") or []))
        can_view_muasyirot = is_mgr or is_pembina
        g_sessions = sessions_by_upa.get(g["id"], [])
        total_pertemuan = len(g_sessions)

        members_src = g["anggota"] if can_view_muasyirot else [a for a in g["anggota"] if a["id"] == emp_id]
        member_rows = []
        for mem in members_src:
            mid = mem["id"]
            hadir_cnt = 0
            muasyirot_cnt = 0
            latest_muasyirot = None
            history = []
            for sess in g_sessions:
                hadir = mid in (sess.get("hadir_ids") or [])
                if hadir:
                    hadir_cnt += 1
                history.append({
                    "session_id": sess["id"],
                    "tanggal": sess.get("tanggal") or "",
                    "materi": sess.get("materi") or "",
                    "hadir": hadir,
                })
                if can_view_muasyirot:
                    cap = (sess.get("capaian_anggota") or {}).get(mid)
                    if cap and (cap.get("indikator") or cap.get("catatan")):
                        muasyirot_cnt += 1
                        if latest_muasyirot is None:
                            latest_muasyirot = {
                                "tanggal": sess.get("tanggal") or "",
                                "indikator": cap.get("indikator") or {},
                                "catatan": cap.get("catatan") or "",
                            }
            row = {
                **mem,
                "hadir_count": hadir_cnt,
                "tidak_hadir_count": max(0, total_pertemuan - hadir_cnt),
                "total_pertemuan": total_pertemuan,
                "persentase": round((hadir_cnt / total_pertemuan) * 100, 1) if total_pertemuan else 0.0,
                "history": history[:12],
            }
            if can_view_muasyirot:
                row["muasyirot_count"] = muasyirot_cnt
                row["latest_muasyirot"] = latest_muasyirot
            member_rows.append(row)

        result_groups.append({
            "id": g["id"],
            "kode_upa": g["kode_upa"],
            "nama_upa": g["nama_upa"],
            "jenjang": g["jenjang"],
            "pembina": g["pembina"],
            "total_pertemuan": total_pertemuan,
            "jumlah_anggota": g["jumlah_anggota"],
            "can_view_muasyirot": can_view_muasyirot,
            "can_input_presensi": can_view_muasyirot,
            "members": member_rows,
        })
    return {"groups": result_groups}


from dms_sync import create_dms_router, trigger_dms_webhook, build_dms_unit_payload, build_dms_user_payload
app.include_router(api_router)
app.include_router(create_dms_router(
    db,
    require_superadmin=require_superadmin,
    require_superadmin_or_viewer=require_superadmin_or_viewer,
    get_current_user=current_user,
    check_emp_view_access=_check_emp_view_access,
))


@app.middleware("http")
async def activity_audit_middleware(request: Request, call_next):
    method = request.method.upper()
    path = request.url.path or ""
    track = (
        method in ("POST", "PUT", "PATCH", "DELETE")
        and path.startswith("/api/")
        and not path.endswith("/webhook")
        and "/auth/login" not in path
        and "/auth/google" not in path
        and "/auth/session" not in path
    )
    pre_user = await _resolve_user_doc_for_audit(request) if track else None
    response = await call_next(request)
    if track and response.status_code < 500:
        audit_user = pre_user or (await _resolve_user_doc_for_audit(request) if "/auth/logout" not in path else None)
        if audit_user:
            cat, summary = _describe_activity(method, path)
            await _record_activity_log(
                user_doc=audit_user,
                category=cat,
                method=method,
                path=path,
                summary=summary,
                status_code=response.status_code,
                ip=_client_ip(request),
            )
    return response
