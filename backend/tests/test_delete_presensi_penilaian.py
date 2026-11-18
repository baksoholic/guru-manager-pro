# Iteration 2: cuti/penilaian delete permissions, presensi Fingerspot CSV import, kehadiran export columns
import io
import os
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/")
if not BASE_URL:
    with open("/app/frontend/.env") as f:
        for line in f:
            if line.startswith("REACT_APP_BACKEND_URL="):
                BASE_URL = line.split("=", 1)[1].strip().rstrip("/")
API = f"{BASE_URL}/api"
PW = "Demo#Hrms2026"
DEWI = "900c1c1c-83a2-433d-a281-800e5e84d054"
DONI = "0d8b178b-7abd-4e0f-a481-e43ac8c000b4"
MAYA = "f8c42a72-371b-4fb6-82d1-a4fc5c5144a9"
RATNA = "c3c5c610-6ca7-4e2f-8030-cfb9c3a70383"
DEWI_NIP = "198809102012032004"
DONI_NIP = "199408222015031007"

_sessions = {}


def sess(role):
    if role not in _sessions:
        s = requests.Session()
        r = s.post(f"{API}/auth/login", json={"email": f"{role}.demo@hrms.demo", "password": PW})
        if r.status_code != 200:
            pytest.skip(f"login {role} failed {r.status_code}")
        _sessions[role] = s
    return _sessions[role]


ASPEK = [
    {"nama": "Disiplin & Kehadiran", "nilai": 8},
    {"nama": "Kualitas Kerja", "nilai": 7},
    {"nama": "Tanggung Jawab", "nilai": 8},
    {"nama": "Kerjasama Tim", "nilai": 8},
    {"nama": "Inisiatif & Kreativitas", "nilai": 7},
]


# ---------- Penilaian create permission + delete ----------
class TestPenilaian:
    def test_kabid_can_create_for_any_and_delete(self):
        k = sess("kabid")
        r = k.post(f"{API}/penilaian", json={"pegawai_id": RATNA, "periode": "TEST_2099", "aspek": ASPEK})
        assert r.status_code == 200, r.text
        pid = r.json()["id"]
        lst = k.get(f"{API}/penilaian").json()
        row = next(p for p in lst if p["id"] == pid)
        assert row["can_delete"] is True
        d = k.delete(f"{API}/penilaian/{pid}")
        assert d.status_code == 200
        assert all(p["id"] != pid for p in k.get(f"{API}/penilaian").json())

    def test_admin_can_create(self):
        a = sess("admin")
        r = a.post(f"{API}/penilaian", json={"pegawai_id": DONI, "periode": "TEST_2099", "aspek": ASPEK})
        assert r.status_code == 200, r.text
        assert a.delete(f"{API}/penilaian/{r.json()['id']}").status_code == 200

    def test_atasan_subordinate_only(self):
        s = sess("atasan")
        bad = s.post(f"{API}/penilaian", json={"pegawai_id": RATNA, "periode": "TEST_2099", "aspek": ASPEK})
        assert bad.status_code == 403
        r = s.post(f"{API}/penilaian", json={"pegawai_id": DEWI, "periode": "TEST_2099", "aspek": ASPEK})
        assert r.status_code == 200, r.text
        pid = r.json()["id"]
        try:
            row = next(p for p in s.get(f"{API}/penilaian").json() if p["id"] == pid)
            assert row["can_delete"] is True
            # Dewi (pegawai) sees it but cannot delete
            dw = sess("pegawai")
            row_d = next(p for p in dw.get(f"{API}/penilaian").json() if p["id"] == pid)
            assert row_d["can_delete"] is False
            assert dw.delete(f"{API}/penilaian/{pid}").status_code == 403
            # pegawai cannot create
            assert dw.post(f"{API}/penilaian", json={"pegawai_id": DONI, "aspek": ASPEK}).status_code == 403
            # creator can delete
            assert s.delete(f"{API}/penilaian/{pid}").status_code == 200
        finally:
            sess("kabid").delete(f"{API}/penilaian/{pid}")

    def test_creator_cannot_delete_after_selesai(self):
        s, k = sess("atasan"), sess("kabid")
        pid = s.post(f"{API}/penilaian", json={"pegawai_id": MAYA, "periode": "TEST_2099", "aspek": ASPEK}).json()["id"]
        try:
            t2 = k.put(f"{API}/penilaian/{pid}/atasan-tidak-langsung", json={"aspek": ASPEK})
            assert t2.status_code == 200
            row = next(p for p in s.get(f"{API}/penilaian").json() if p["id"] == pid)
            assert row["status"] == "selesai" and row["can_delete"] is False
            assert s.delete(f"{API}/penilaian/{pid}").status_code == 403
        finally:
            assert k.delete(f"{API}/penilaian/{pid}").status_code == 200

    def test_out_of_range_nilai(self):
        r = sess("kabid").post(f"{API}/penilaian", json={"pegawai_id": RATNA, "aspek": [{"nama": "Disiplin & Kehadiran", "nilai": 11}]})
        assert r.status_code == 400

    def test_delete_nonexistent_404(self):
        assert sess("kabid").delete(f"{API}/penilaian/nope-123").status_code == 404


# ---------- Cuti cancel / delete ----------
class TestCutiDelete:
    def _create(self, mulai="2099-03-02", selesai="2099-03-03"):
        r = sess("pegawai").post(f"{API}/cuti", json={"jenis": "Izin Lainnya", "tanggal_mulai": mulai,
                                                      "tanggal_selesai": selesai, "alasan": "TEST_cuti"})
        assert r.status_code == 200, r.text
        return r.json()

    def test_own_pending_cancel(self):
        c = self._create()
        assert c["status"] == "pending_atasan"
        assert sess("pegawai").delete(f"{API}/cuti/{c['id']}").status_code == 200
        assert all(x["id"] != c["id"] for x in sess("kabid").get(f"{API}/cuti").json())

    def test_cannot_cancel_after_approval_and_kabid_can_delete(self):
        c = self._create("2099-04-06", "2099-04-06")
        try:
            assert sess("atasan").post(f"{API}/cuti/{c['id']}/approve-atasan", json={"approved": True}).status_code == 200
            assert sess("kabid").post(f"{API}/cuti/{c['id']}/approve-kabid", json={"approved": True}).status_code == 200
            r = sess("pegawai").delete(f"{API}/cuti/{c['id']}")
            assert r.status_code == 403
        finally:
            assert sess("kabid").delete(f"{API}/cuti/{c['id']}").status_code == 200

    def test_other_user_cannot_delete(self):
        c = self._create("2099-05-04", "2099-05-04")
        try:
            assert sess("atasan").delete(f"{API}/cuti/{c['id']}").status_code == 403
            assert sess("viewer").delete(f"{API}/cuti/{c['id']}").status_code == 403
        finally:
            sess("kabid").delete(f"{API}/cuti/{c['id']}")

    def test_admin_delete_404(self):
        assert sess("admin").delete(f"{API}/cuti/nope-xyz").status_code == 404


# ---------- Presensi import ----------
@pytest.fixture(scope="module")
def dewi_pin():
    a = sess("admin")
    emp = a.get(f"{API}/employees/{DEWI}").json()
    orig = emp.get("pin_presensi") or ""
    emp["pin_presensi"] = "TEST9901"
    r = a.put(f"{API}/employees/{DEWI}", json=emp)
    assert r.status_code == 200, r.text
    yield "TEST9901"
    emp = a.get(f"{API}/employees/{DEWI}").json()
    emp["pin_presensi"] = orig
    a.put(f"{API}/employees/{DEWI}", json=emp)


def _upload(s, content, jam="07:30"):
    return s.post(f"{API}/presensi/import", params={"jam_masuk": jam},
                  files={"file": ("fp.csv", io.BytesIO(content.encode()), "text/csv")})


class TestPresensi:
    created = []

    def test_scanlog_format_grouping(self, dewi_pin):
        csv_txt = ("PIN,Nama,Scan Date\n"
                   f"{dewi_pin},Whatever,2099-01-05 07:45:10\n"
                   f"{dewi_pin},Whatever,2099-01-05 12:00:00\n"
                   f"{dewi_pin},Whatever,2099-01-05 16:30:00\n"
                   f"{dewi_pin},Whatever,2099-01-06 07:10:00\n"
                   "99999,Orang Asing,2099-01-05 07:00:00\n")
        r = _upload(sess("kabid"), csv_txt)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["imported"] == 2
        assert any("Orang Asing" in u for u in d["unmatched"])
        rows = sess("kabid").get(f"{API}/presensi", params={"bulan": "2099-01"}).json()
        r5 = next(x for x in rows if x["tanggal"] == "2099-01-05" and x["pegawai_id"] == DEWI)
        assert r5["jam_masuk"] == "07:45" and r5["jam_pulang"] == "16:30" and r5["terlambat"] is True
        r6 = next(x for x in rows if x["tanggal"] == "2099-01-06" and x["pegawai_id"] == DEWI)
        assert r6["jam_masuk"] == "07:10" and r6["jam_pulang"] == "" and r6["terlambat"] is False
        TestPresensi.created += [r5["id"], r6["id"]]

    def test_semicolon_format_nip_and_name_match(self):
        csv_txt = ("PIN;Nama;Tanggal;Jam Masuk;Jam Pulang\n"
                   f"{DONI_NIP};X;07/01/2099;7:20;16:00\n"
                   "000;Maya Anggraini;08/01/2099;08:05;16:10\n"
                   "000;Doni Kurniawan;notadate;08:00;16:00\n")
        r = _upload(sess("admin"), csv_txt)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["imported"] == 2, d
        assert len(d["errors"]) == 1
        rows = sess("admin").get(f"{API}/presensi", params={"bulan": "2099-01"}).json()
        doni = next(x for x in rows if x["pegawai_id"] == DONI and x["tanggal"] == "2099-01-07")
        assert doni["jam_masuk"] == "07:20" and doni["jam_pulang"] == "16:00" and doni["terlambat"] is False
        maya = next(x for x in rows if x["pegawai_id"] == MAYA and x["tanggal"] == "2099-01-08")
        assert maya["terlambat"] is True
        TestPresensi.created += [doni["id"], maya["id"]]

    def test_pegawai_sees_only_own(self):
        rows = sess("pegawai").get(f"{API}/presensi", params={"bulan": "2099-01"}).json()
        assert len(rows) >= 1 and all(x["pegawai_id"] == DEWI for x in rows)

    def test_import_forbidden(self):
        for role in ("pegawai", "viewer"):
            assert _upload(sess(role), "PIN,Nama,Scan Date\n").status_code == 403

    def test_delete_forbidden_for_pegawai(self):
        if not TestPresensi.created:
            pytest.skip("nothing")
        assert sess("pegawai").delete(f"{API}/presensi/{TestPresensi.created[0]}").status_code == 403

    def test_export_kehadiran_columns(self):
        from openpyxl import load_workbook
        r = sess("kabid").get(f"{API}/reports/kehadiran/export", params={"tahun": 2099})
        assert r.status_code == 200
        ws = load_workbook(io.BytesIO(r.content)).active
        hdr = [c.value for c in ws[2]]
        assert "Hari Hadir" in hdr and "Terlambat (kali)" in hdr
        hi, ti, ni = hdr.index("Hari Hadir"), hdr.index("Terlambat (kali)"), hdr.index("Nama")
        rows = {r[ni]: r for r in ws.iter_rows(min_row=3, values_only=True)}
        assert rows["Dewi Lestari"][hi] == 2 and rows["Dewi Lestari"][ti] == 1
        assert rows["Maya Anggraini"][hi] == 1 and rows["Maya Anggraini"][ti] == 1

    def test_zz_cleanup_delete(self):
        k = sess("kabid")
        for pid in TestPresensi.created:
            assert k.delete(f"{API}/presensi/{pid}").status_code == 200
        rows = k.get(f"{API}/presensi", params={"bulan": "2099-01"}).json()
        assert all(x["id"] not in TestPresensi.created for x in rows)
