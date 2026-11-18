# Regression tests: demo password login, 2-step cuti approval, pending badge, kehadiran export,
# struktur organisasi (cycle check), penilaian radar & can_tier2
import os
import io
import pytest
import requests
from pymongo import MongoClient
from dotenv import load_dotenv

load_dotenv("/app/frontend/.env")
load_dotenv("/app/backend/.env")
BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
PWD = "Demo#Hrms2026"
ACCOUNTS = {
    "admin": "admin.demo@hrms.demo", "kabid_sdm": "kabid.demo@hrms.demo",
    "keuangan": "keuangan.demo@hrms.demo", "viewer": "viewer.demo@hrms.demo",
    "atasan": "atasan.demo@hrms.demo", "pegawai": "pegawai.demo@hrms.demo",
}
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
CREATED = {"cuti": [], "penilaian": []}


def login(key):
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/auth/login", json={"email": ACCOUNTS[key], "password": PWD})
    if r.status_code != 200:
        pytest.skip(f"login failed for {key}: {r.status_code} {r.text}")
    return s


@pytest.fixture(scope="module")
def S():
    return {k: login(k) for k in ACCOUNTS}


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    if CREATED["cuti"]:
        mdb.cuti.delete_many({"id": {"$in": CREATED["cuti"]}})
    if CREATED["penilaian"]:
        mdb.penilaian.delete_many({"id": {"$in": CREATED["penilaian"]}})


@pytest.fixture(scope="module")
def emps(S):
    lst = S["admin"].get(f"{BASE_URL}/api/employees").json()
    by = {e["nama"]: e for e in lst}
    return by


# --- Auth ---
class TestAuth:
    @pytest.mark.parametrize("key,role", [("admin", "admin"), ("kabid_sdm", "kabid_sdm"), ("keuangan", "keuangan"),
                                          ("viewer", "viewer"), ("atasan", "pegawai"), ("pegawai", "pegawai")])
    def test_login_roles(self, key, role):
        s = requests.Session()
        r = s.post(f"{BASE_URL}/api/auth/login", json={"email": ACCOUNTS[key], "password": PWD})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["role"] == role and "password_hash" not in d
        assert "session_token" in s.cookies.get_dict()
        assert "httponly" in r.headers.get("set-cookie", "").lower()
        me = s.get(f"{BASE_URL}/api/auth/me").json()
        assert me["email"] == ACCOUNTS[key]

    def test_wrong_password(self):
        r = requests.post(f"{BASE_URL}/api/auth/login", json={"email": "viewer.demo@hrms.demo", "password": "nope"})
        assert r.status_code == 401
        # reset counter by successful login
        requests.post(f"{BASE_URL}/api/auth/login", json={"email": "viewer.demo@hrms.demo", "password": PWD})

    def test_bcrypt_hash(self):
        u = mdb.users.find_one({"email": "admin.demo@hrms.demo"})
        assert u["password_hash"].startswith("$2b$")


# --- Struktur ---
class TestStruktur:
    def test_siti_struktur(self, S, emps):
        siti = emps["Siti Nurhaliza"]
        d = S["admin"].get(f"{BASE_URL}/api/employees/{siti['id']}/struktur").json()
        names = {b["nama"] for b in d["bawahan"]}
        assert {"Dewi Lestari", "Doni Kurniawan", "Maya Anggraini"} <= names

    def test_dewi_struktur(self, S, emps):
        dewi = emps["Dewi Lestari"]
        d = S["pegawai"].get(f"{BASE_URL}/api/employees/{dewi['id']}/struktur").json()
        assert d["atasan_langsung"]["nama"] == "Siti Nurhaliza"

    def test_cycle_rejected(self, S, emps):
        siti, dewi = emps["Siti Nurhaliza"], emps["Dewi Lestari"]
        body = {k: v for k, v in siti.items() if k not in ("id", "created_at", "updated_at")}
        orig = siti.get("atasan_langsung", "")
        body["atasan_langsung"] = dewi["id"]
        r = S["admin"].put(f"{BASE_URL}/api/employees/{siti['id']}", json=body)
        try:
            assert r.status_code == 400, r.text
        finally:
            cur = mdb.employees.find_one({"id": siti["id"]})
            if cur.get("atasan_langsung") != orig:
                mdb.employees.update_one({"id": siti["id"]}, {"$set": {"atasan_langsung": orig}})

    def test_self_atasan_rejected(self, S, emps):
        siti = emps["Siti Nurhaliza"]
        body = {k: v for k, v in siti.items() if k not in ("id", "created_at", "updated_at")}
        orig = siti.get("atasan_langsung", "")
        body["atasan_langsung"] = siti["id"]
        r = S["admin"].put(f"{BASE_URL}/api/employees/{siti['id']}", json=body)
        mdb.employees.update_one({"id": siti["id"]}, {"$set": {"atasan_langsung": orig}})
        assert r.status_code == 400


# --- Cuti 2-step flow ---
class TestCuti:
    def test_flow(self, S, emps):
        dewi = emps["Dewi Lestari"]
        before = S["atasan"].get(f"{BASE_URL}/api/cuti/pending-count").json()["atasan"]
        r = S["pegawai"].post(f"{BASE_URL}/api/cuti", json={
            "jenis": "Izin Keperluan Pribadi", "tanggal_mulai": "2026-03-02", "tanggal_selesai": "2026-03-03",
            "jumlah_hari": 2, "alasan": "TEST_cuti"})
        assert r.status_code == 200, r.text
        c = r.json(); CREATED["cuti"].append(c["id"])
        assert c["status"] == "pending_atasan" and c["pegawai_id"] == dewi["id"]
        pc = S["atasan"].get(f"{BASE_URL}/api/cuti/pending-count").json()
        assert pc["atasan"] == before + 1
        pa = S["atasan"].get(f"{BASE_URL}/api/cuti/pending-atasan").json()
        assert c["id"] in [x["id"] for x in pa]
        # kabid can't skip step 1
        r = S["kabid_sdm"].post(f"{BASE_URL}/api/cuti/{c['id']}/approve-kabid", json={"approved": True})
        assert r.status_code == 400
        # non-atasan cannot approve step 1
        for k in ("kabid_sdm", "pegawai", "viewer"):
            r = S[k].post(f"{BASE_URL}/api/cuti/{c['id']}/approve-atasan", json={"approved": True})
            assert r.status_code == 403, (k, r.status_code)
        hr_before = S["kabid_sdm"].get(f"{BASE_URL}/api/cuti/pending-count").json()["hr"]
        r = S["atasan"].post(f"{BASE_URL}/api/cuti/{c['id']}/approve-atasan", json={"approved": True})
        assert r.status_code == 200
        assert mdb.cuti.find_one({"id": c["id"]})["status"] == "pending_kabid"
        assert S["kabid_sdm"].get(f"{BASE_URL}/api/cuti/pending-count").json()["hr"] == hr_before + 1
        # atasan approving again -> 400
        assert S["atasan"].post(f"{BASE_URL}/api/cuti/{c['id']}/approve-atasan", json={}).status_code == 400
        # pegawai cannot approve-kabid
        assert S["atasan"].post(f"{BASE_URL}/api/cuti/{c['id']}/approve-kabid", json={}).status_code == 403
        r = S["kabid_sdm"].post(f"{BASE_URL}/api/cuti/{c['id']}/approve-kabid", json={"approved": True})
        assert r.status_code == 200
        lst = S["pegawai"].get(f"{BASE_URL}/api/cuti").json()
        assert [x for x in lst if x["id"] == c["id"]][0]["status"] == "approved"
        k = S["pegawai"].get(f"{BASE_URL}/api/employees/{dewi['id']}/kehadiran?tahun=2026").json()
        assert k["per_bulan"][2]["izin"] >= 2

    def test_reject_atasan(self, S):
        r = S["pegawai"].post(f"{BASE_URL}/api/cuti", json={
            "jenis": "Izin Lainnya", "tanggal_mulai": "2026-04-06", "tanggal_selesai": "2026-04-06",
            "jumlah_hari": 1, "alasan": "TEST_reject"})
        c = r.json(); CREATED["cuti"].append(c["id"])
        r = S["atasan"].post(f"{BASE_URL}/api/cuti/{c['id']}/approve-atasan", json={"approved": False, "note": "no"})
        assert r.status_code == 200
        assert mdb.cuti.find_one({"id": c["id"]})["status"] == "rejected"

    def test_pegawai_cannot_submit_for_others(self, S, emps):
        # Security: pegawai should not be able to create cuti on behalf of another employee
        doni = emps["Doni Kurniawan"]
        r = S["pegawai"].post(f"{BASE_URL}/api/cuti", json={
            "pegawai_id": doni["id"], "jenis": "Izin Lainnya", "tanggal_mulai": "2026-05-04",
            "tanggal_selesai": "2026-05-04", "jumlah_hari": 1, "alasan": "TEST_spoof"})
        if r.status_code == 200:
            CREATED["cuti"].append(r.json()["id"])
        assert r.status_code in (400, 403) or r.json().get("pegawai_id") != doni["id"], "pegawai can spoof pegawai_id"


# --- Export kehadiran ---
class TestExport:
    @pytest.mark.parametrize("key", ["admin", "kabid_sdm"])
    def test_export_ok(self, S, key):
        from openpyxl import load_workbook
        r = S[key].get(f"{BASE_URL}/api/reports/kehadiran/export?tahun=2026")
        assert r.status_code == 200
        assert "spreadsheetml" in r.headers["content-type"]
        wb = load_workbook(io.BytesIO(r.content))
        ws = wb.active
        hdr = [c.value for c in ws[2]]
        assert "Sisa Kuota" in hdr and "Cuti Tahunan" in hdr and ws.max_row > 2

    @pytest.mark.parametrize("key", ["viewer", "pegawai", "atasan", "keuangan"])
    def test_export_forbidden(self, S, key):
        assert S[key].get(f"{BASE_URL}/api/reports/kehadiran/export?tahun=2026").status_code == 403


# --- Penilaian radar ---
class TestPenilaian:
    def test_radar_and_tier2(self, S, emps):
        dewi = emps["Dewi Lestari"]
        aspek = [{"nama": "Disiplin", "nilai": 8}, {"nama": "Kerjasama", "nilai": 6}, {"nama": "Inisiatif", "nilai": 9}]
        r = S["atasan"].post(f"{BASE_URL}/api/penilaian", json={"pegawai_id": dewi["id"], "periode": "TEST_2026", "aspek": aspek})
        assert r.status_code == 200, r.text
        p = r.json(); CREATED["penilaian"].append(p["id"])
        assert p["rata_atasan"] == round(23 / 3, 2)
        rd = S["pegawai"].get(f"{BASE_URL}/api/employees/{dewi['id']}/penilaian/radar").json()
        assert rd["available"] and rd["target_min"] == 7 and rd["di_bawah_target"] == ["Kerjasama"]
        lk = S["kabid_sdm"].get(f"{BASE_URL}/api/penilaian").json()
        assert [x for x in lk if x["id"] == p["id"]][0]["can_tier2"] is True
        la = S["atasan"].get(f"{BASE_URL}/api/penilaian").json()
        assert [x for x in la if x["id"] == p["id"]][0]["can_tier2"] is False
        # pegawai can't create penilaian for self
        assert S["pegawai"].post(f"{BASE_URL}/api/penilaian", json={"pegawai_id": dewi["id"], "aspek": aspek}).status_code == 403
        # pegawai can't see other's radar
        doni = emps["Doni Kurniawan"]
        assert S["pegawai"].get(f"{BASE_URL}/api/employees/{doni['id']}/penilaian/radar").status_code == 403


# --- Regression gaji badge ---
def test_gaji_pending_count(S):
    r = S["kabid_sdm"].get(f"{BASE_URL}/api/gaji/pending-count")
    assert r.status_code == 200 and "count" in r.json()
