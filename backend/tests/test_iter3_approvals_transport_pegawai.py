"""Iteration 3 backend tests.

Covers:
- Login for all 7 demo accounts (incl. kabidkeu.demo new role kabid_keuangan)
- Pegawai scoping on /employees, /stats/dashboard, exports, /employees/{other}
- Gaji approve permission matrix (kabid_keuangan=OK, keuangan=403, kabid_sdm=403)
- Bulk approve as kabid_keuangan + badge pending-count by role
- PUT /penilaian-aspek permissions (non-HR 403)
- PUT /kehadiran-bulanan permissions (keuangan 403)
- list_cuti / list_penilaian scoping for keuangan with no employee_id
- /gaji-prefill returns template + hari/jam
- Transport x hari hadir applied on slip
- PTTY: gaji_pokok = jam mengajar * tarif_jam
- Fingerspot .xlsx import groups masuk/pulang per day
- Jam masuk per status affects terlambat flag
"""
from __future__ import annotations

import io
import os
import time
import uuid
import pytest
import requests
from datetime import datetime
from openpyxl import Workbook

def _read_frontend_backend_url() -> str:
    try:
        for line in open("/app/frontend/.env", "r"):
            if line.strip().startswith("REACT_APP_BACKEND_URL="):
                return line.split("=", 1)[1].strip()
    except Exception:
        pass
    return os.environ["REACT_APP_BACKEND_URL"]


BASE_URL = _read_frontend_backend_url().rstrip("/")
API = f"{BASE_URL}/api"
PASS = "Demo#Hrms2026"

USERS = {
    "admin": "admin.demo@hrms.demo",
    "kabid_sdm": "kabid.demo@hrms.demo",
    "keuangan": "keuangan.demo@hrms.demo",
    "viewer": "viewer.demo@hrms.demo",
    "kabid_keuangan": "kabidkeu.demo@hrms.demo",
    "atasan": "atasan.demo@hrms.demo",
    "pegawai": "pegawai.demo@hrms.demo",
}


def _login(email: str) -> requests.Session:
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json={"email": email, "password": PASS}, timeout=20)
    assert r.status_code == 200, f"Login {email} failed: {r.status_code} {r.text}"
    assert "session_token" in s.cookies or r.cookies.get("session_token"), "no session_token cookie"
    return s


@pytest.fixture(scope="module")
def sessions():
    out = {}
    for role, email in USERS.items():
        out[role] = _login(email)
    return out


EXPECTED_ROLES = {
    "admin": "admin", "kabid_sdm": "kabid_sdm", "keuangan": "keuangan",
    "viewer": "viewer", "kabid_keuangan": "kabid_keuangan",
    "atasan": "pegawai",  # atasan.demo is role pegawai with linked employee Siti
    "pegawai": "pegawai",
}


class TestAuthDemoAccounts:
    @pytest.mark.parametrize("role,email", list(USERS.items()))
    def test_login(self, role, email):
        s = _login(email)
        me = s.get(f"{API}/auth/me", timeout=15)
        assert me.status_code == 200
        data = me.json()
        assert data.get("email") == email
        assert data.get("role") == EXPECTED_ROLES[role], \
            f"{email} expected role {EXPECTED_ROLES[role]}, got {data.get('role')}"


class TestPegawaiScoping:
    def test_employees_scoped(self, sessions):
        r = sessions["pegawai"].get(f"{API}/employees", timeout=15)
        assert r.status_code == 200
        docs = r.json()
        # pegawai.demo is Dewi (no subordinates) -> should get 1 doc (self)
        assert isinstance(docs, list)
        assert len(docs) <= 2, f"pegawai returned {len(docs)} employees"
        assert all(isinstance(d, dict) for d in docs)

    def test_stats_dashboard_forbidden(self, sessions):
        r = sessions["pegawai"].get(f"{API}/stats/dashboard", timeout=15)
        assert r.status_code == 403, r.text

    def test_export_csv_forbidden(self, sessions):
        r = sessions["pegawai"].get(f"{API}/employees/export/csv", timeout=15)
        assert r.status_code == 403

    def test_export_xlsx_forbidden(self, sessions):
        r = sessions["pegawai"].get(f"{API}/employees/export/xlsx", timeout=15)
        assert r.status_code == 403

    def test_other_employee_forbidden(self, sessions):
        # Pick any employee id other than self (atasan.demo -> Siti Nurhaliza)
        atasan_me = sessions["atasan"].get(f"{API}/auth/me").json()
        other_id = atasan_me.get("employee_id")
        assert other_id
        r = sessions["pegawai"].get(f"{API}/employees/{other_id}", timeout=15)
        assert r.status_code == 403


class TestGajiApprovalMatrix:
    @pytest.fixture(scope="class")
    def test_emp(self, sessions):
        # Create a TEST employee with no email so approve doesn't send email
        payload = {
            "nip": f"TEST{int(time.time())%100000}",
            "nama": f"TEST Pegawai {uuid.uuid4().hex[:6]}",
            "gender": "L",
            "status_kepegawaian": "PTY",
            "tanggal_masuk": "2031-01-01",
            "email": "",
            "jabatan": "Staff", "unit": "TEST_UNIT",
        }
        r = sessions["admin"].post(f"{API}/employees", json=payload, timeout=15)
        assert r.status_code == 200, r.text
        emp = r.json()
        yield emp
        sessions["admin"].delete(f"{API}/employees/{emp['id']}")

    @pytest.fixture(scope="class")
    def draft_slip(self, sessions, test_emp):
        payload = {"pegawai_id": test_emp["id"], "bulan": 7, "tahun": 2031,
                    "gaji_pokok": 1000000, "tunjangan_tetap": 0,
                    "pendapatan_lain": [], "potongan": []}
        r = sessions["keuangan"].post(f"{API}/gaji", json=payload, timeout=15)
        assert r.status_code == 200, r.text
        g = r.json()
        yield g
        # cleanup
        sessions["keuangan"].delete(f"{API}/gaji/{g['id']}")

    def test_keuangan_cannot_approve(self, sessions, draft_slip):
        r = sessions["keuangan"].post(f"{API}/gaji/{draft_slip['id']}/approve", timeout=15)
        assert r.status_code == 403, r.text

    def test_kabid_sdm_cannot_approve(self, sessions, draft_slip):
        r = sessions["kabid_sdm"].post(f"{API}/gaji/{draft_slip['id']}/approve", timeout=15)
        assert r.status_code == 403, r.text

    def test_kabid_keuangan_can_approve_and_unapprove(self, sessions, draft_slip):
        r = sessions["kabid_keuangan"].post(f"{API}/gaji/{draft_slip['id']}/approve", timeout=15)
        assert r.status_code == 200, r.text
        assert r.json()["status"] == "approved"
        # verify via GET
        g = sessions["kabid_keuangan"].get(f"{API}/gaji/{draft_slip['id']}").json()
        assert g["status"] == "approved"
        # unapprove
        r = sessions["kabid_keuangan"].post(f"{API}/gaji/{draft_slip['id']}/unapprove", timeout=15)
        assert r.status_code == 200
        g = sessions["kabid_keuangan"].get(f"{API}/gaji/{draft_slip['id']}").json()
        assert g["status"] == "draft"

    def test_bulk_approve_kabid_keuangan(self, sessions, draft_slip):
        r = sessions["kabid_keuangan"].post(f"{API}/gaji/bulk-approve",
                                             json={"ids": [draft_slip["id"]]}, timeout=15)
        assert r.status_code == 200
        assert r.json()["approved"] == 1
        sessions["kabid_keuangan"].post(f"{API}/gaji/{draft_slip['id']}/unapprove")

    def test_bulk_approve_keuangan_forbidden(self, sessions, draft_slip):
        r = sessions["keuangan"].post(f"{API}/gaji/bulk-approve",
                                        json={"ids": [draft_slip["id"]]}, timeout=15)
        assert r.status_code == 403


class TestPendingCountBadge:
    def test_pending_count_admin_and_kabidkeu(self, sessions):
        for role in ("admin", "kabid_keuangan"):
            r = sessions[role].get(f"{API}/gaji/pending-count", timeout=15)
            assert r.status_code == 200
            assert "count" in r.json()

    def test_pending_count_others_zero(self, sessions):
        for role in ("keuangan", "kabid_sdm", "pegawai"):
            r = sessions[role].get(f"{API}/gaji/pending-count", timeout=15)
            assert r.status_code == 200
            assert r.json().get("count", 0) == 0


class TestPenilaianAspekPermission:
    def test_non_hr_forbidden(self, sessions):
        for role in ("keuangan", "kabid_keuangan", "atasan", "pegawai", "viewer"):
            r = sessions[role].put(f"{API}/penilaian-aspek",
                                    json={"aspek": ["A", "B", "C", "D", "E"]}, timeout=15)
            assert r.status_code == 403, f"{role} should be forbidden, got {r.status_code}"

    def test_kabid_sdm_allowed_and_revert(self, sessions):
        # Read current
        r0 = sessions["kabid_sdm"].get(f"{API}/settings", timeout=15)
        assert r0.status_code == 200
        original = r0.json().get("aspek_penilaian") or [
            "Disiplin & Kehadiran", "Kualitas Kerja", "Tanggung Jawab",
            "Kerjasama Tim", "Inisiatif & Kreativitas"]
        try:
            r = sessions["kabid_sdm"].put(f"{API}/penilaian-aspek",
                                          json={"aspek": original + ["TEST_Aspek_ExtraX"]}, timeout=15)
            assert r.status_code == 200
            got = r.json()["aspek_penilaian"]
            assert "TEST_Aspek_ExtraX" in got
        finally:
            # Revert
            sessions["kabid_sdm"].put(f"{API}/penilaian-aspek", json={"aspek": original})

    def test_penilaian_ignores_client_aspek_names(self, sessions):
        # Make atasan.demo create a penilaian with wrong aspek names → server replaces with master list
        me = sessions["atasan"].get(f"{API}/auth/me").json()
        emps = sessions["atasan"].get(f"{API}/employees").json()
        sub = next((e for e in emps if e.get("atasan_langsung") == me.get("employee_id")), None)
        if not sub:
            pytest.skip("No subordinate for atasan.demo")
        # Current master
        master = sessions["atasan"].get(f"{API}/settings").json().get("aspek_penilaian", [])
        body = {"pegawai_id": sub["id"], "periode": "TEST_2031",
                "aspek": [{"nama": "FAKE_ASPEK", "nilai": 7}],  # invalid name
                "catatan": "TEST"}
        r = sessions["atasan"].post(f"{API}/penilaian", json=body, timeout=15)
        # Should fail validation (score required for all master aspek, our FAKE is unused)
        assert r.status_code == 400
        # Supply nilai keyed by master names
        body2 = {"pegawai_id": sub["id"], "periode": "TEST_2031",
                 "aspek": [{"nama": n, "nilai": 8} for n in master],
                 "catatan": "TEST"}
        r2 = sessions["atasan"].post(f"{API}/penilaian", json=body2, timeout=15)
        assert r2.status_code == 200, r2.text
        doc = r2.json()
        assert [a["nama"] for a in doc["aspek_atasan"]] == master
        # cleanup
        sessions["atasan"].delete(f"{API}/penilaian/{doc['id']}")


class TestKehadiranBulananPermission:
    def test_keuangan_forbidden_put(self, sessions):
        r = sessions["keuangan"].put(f"{API}/kehadiran-bulanan",
                                       json={"pegawai_id": "x", "bulan": "2031-01", "hari_hadir": 10}, timeout=15)
        assert r.status_code == 403

    def test_keuangan_can_list(self, sessions):
        r = sessions["keuangan"].get(f"{API}/kehadiran-bulanan", params={"bulan": "2031-07"}, timeout=15)
        assert r.status_code == 200
        assert isinstance(r.json(), list)


class TestCutiPenilaianScopingKeuangan:
    def test_list_cuti_keuangan_sees_only_self_and_subordinates(self, sessions):
        r = sessions["keuangan"].get(f"{API}/cuti", timeout=15)
        assert r.status_code == 200
        # keuangan has no employee_id, no subordinates -> empty or scoped
        docs = r.json()
        me = sessions["keuangan"].get(f"{API}/auth/me").json()
        emp_id = me.get("employee_id")
        for d in docs:
            assert d["pegawai_id"] == emp_id or d["pegawai_id"] in (None,)

    def test_list_penilaian_keuangan_scoped(self, sessions):
        r = sessions["keuangan"].get(f"{API}/penilaian", timeout=15)
        assert r.status_code == 200
        docs = r.json()
        me = sessions["keuangan"].get(f"{API}/auth/me").json()
        emp_id = me.get("employee_id")
        for d in docs:
            assert d["pegawai_id"] == emp_id


class TestGajiPrefillAndStructure:
    @pytest.fixture(scope="class")
    def ptty_emp(self, sessions):
        payload = {
            "nip": f"TEST{uuid.uuid4().hex[:6]}",
            "nama": f"TEST PTTY {uuid.uuid4().hex[:6]}",
            "gender": "L", "status_kepegawaian": "PTTY",
            "tanggal_masuk": "2031-01-01", "email": "",
            "jabatan": "Dosen Tamu", "unit": "TEST_UNIT",
        }
        r = sessions["admin"].post(f"{API}/employees", json=payload, timeout=15)
        assert r.status_code == 200
        emp = r.json()
        # Save template (tarif jam + transport harian)
        tpl = {"gaji_pokok": 0, "tunjangan_tetap": 200000,
               "transport_harian": 25000, "tarif_jam": 75000,
               "pendapatan_lain": [], "potongan": []}
        r2 = sessions["keuangan"].put(f"{API}/employees/{emp['id']}/template", json=tpl, timeout=15)
        assert r2.status_code == 200
        # Set hari hadir and jam mengajar via kehadiran-bulanan (admin)
        r3 = sessions["kabid_sdm"].put(f"{API}/kehadiran-bulanan",
                                        json={"pegawai_id": emp["id"], "bulan": "2031-07",
                                              "hari_hadir": 20, "jam_mengajar": 12}, timeout=15)
        assert r3.status_code == 200, r3.text
        yield emp
        sessions["admin"].delete(f"{API}/employees/{emp['id']}")

    def test_prefill(self, sessions, ptty_emp):
        r = sessions["keuangan"].get(f"{API}/gaji-prefill",
                                       params={"pegawai_id": ptty_emp["id"], "bulan": 7, "tahun": 2031}, timeout=15)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["label_pokok"] == "Tunjangan Tatap Muka"
        assert data["status_kepegawaian"].upper() == "PTTY"
        assert data["hari_hadir"] == 20
        assert data["jam_mengajar"] == 12
        tpl = data["template"]
        assert tpl["transport_harian"] == 25000
        assert tpl["tarif_jam"] == 75000

    def test_slip_structure_ptty(self, sessions, ptty_emp):
        body = {"pegawai_id": ptty_emp["id"], "bulan": 7, "tahun": 2031,
                "tarif_jam": 75000, "transport_harian": 25000,
                "tunjangan_tetap": 200000, "pendapatan_lain": [], "potongan": []}
        r = sessions["keuangan"].post(f"{API}/gaji", json=body, timeout=15)
        assert r.status_code == 200, r.text
        g = r.json()
        try:
            # gaji_pokok = 12 jam * 75000 = 900000
            assert g["gaji_pokok"] == 12 * 75000
            assert g["label_pokok"] == "Tunjangan Tatap Muka"
            # Transport row inserted in pendapatan_lain
            names = [p["nama"] for p in g.get("pendapatan_lain", [])]
            transport_row = [p for p in g.get("pendapatan_lain", []) if p["nama"].startswith("Tunjangan Transport (")]
            assert transport_row, f"no transport row, got: {names}"
            assert transport_row[0]["jumlah"] == 20 * 25000
            assert "20 hari" in transport_row[0]["nama"]
            # Total pendapatan = 900000 + 200000 + 500000 = 1,600,000
            assert g["total_pendapatan"] == 900000 + 200000 + 500000
        finally:
            sessions["keuangan"].delete(f"{API}/gaji/{g['id']}")

    def test_hari_hadir_update_refreshes_draft(self, sessions, ptty_emp):
        body = {"pegawai_id": ptty_emp["id"], "bulan": 7, "tahun": 2031,
                "tarif_jam": 75000, "transport_harian": 25000,
                "tunjangan_tetap": 0, "pendapatan_lain": [], "potongan": []}
        r = sessions["keuangan"].post(f"{API}/gaji", json=body, timeout=15)
        assert r.status_code == 200
        g = r.json()
        try:
            # Change hari hadir to 25
            r2 = sessions["kabid_sdm"].put(f"{API}/kehadiran-bulanan",
                                            json={"pegawai_id": ptty_emp["id"], "bulan": "2031-07",
                                                  "hari_hadir": 25, "jam_mengajar": 12}, timeout=15)
            assert r2.status_code == 200
            g2 = sessions["keuangan"].get(f"{API}/gaji/{g['id']}").json()
            transport = [p for p in g2.get("pendapatan_lain", []) if p["nama"].startswith("Tunjangan Transport (")]
            assert transport and transport[0]["jumlah"] == 25 * 25000
            assert "25 hari" in transport[0]["nama"]
        finally:
            sessions["keuangan"].delete(f"{API}/gaji/{g['id']}")
            # restore kehadiran
            sessions["kabid_sdm"].put(f"{API}/kehadiran-bulanan",
                                       json={"pegawai_id": ptty_emp["id"], "bulan": "2031-07",
                                             "hari_hadir": 20, "jam_mengajar": 12})


class TestFingerspotXlsxImport:
    @pytest.fixture(scope="class")
    def pin_emp(self, sessions):
        payload = {
            "nip": f"TEST{uuid.uuid4().hex[:6]}",
            "nama": f"TEST Fingerspot {uuid.uuid4().hex[:6]}",
            "gender": "P", "status_kepegawaian": "PTY",
            "tanggal_masuk": "2031-01-01", "email": "",
            "jabatan": "Staff", "unit": "TEST_UNIT",
            "pin_presensi": f"TESTPIN{uuid.uuid4().hex[:4]}",
        }
        r = sessions["admin"].post(f"{API}/employees", json=payload, timeout=15)
        assert r.status_code == 200
        emp = r.json()
        yield emp
        # delete presensi rows
        pres = sessions["admin"].get(f"{API}/presensi", params={"pegawai_id": emp["id"]}).json()
        for p in pres:
            sessions["admin"].delete(f"{API}/presensi/{p['id']}")
        sessions["admin"].delete(f"{API}/employees/{emp['id']}")

    def test_import_xlsx_fingerspot_format(self, sessions, pin_emp):
        # Build Fingerspot .xlsx
        wb = Workbook(); ws = wb.active
        ws.append(["Cloud ID", "ID", "Nama", "Tanggal Absensi", "Jam Absensi",
                   "Verifikasi", "Tipe Absensi", "Jabatan", "Kantor"])
        ws.append(["1", pin_emp["pin_presensi"], pin_emp["nama"], "15/07/2031", "07:25",
                   "FP", "Absensi Masuk", "Staff", "Kantor Pusat"])
        ws.append(["1", pin_emp["pin_presensi"], pin_emp["nama"], "15/07/2031", "16:15",
                   "FP", "Absensi Pulang", "Staff", "Kantor Pusat"])
        buf = io.BytesIO(); wb.save(buf); buf.seek(0)
        files = {"file": ("fingerspot.xlsx", buf.getvalue(),
                           "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}
        r = sessions["kabid_sdm"].post(f"{API}/presensi/import",
                                        files=files, params={"jam_masuk": "07:30"}, timeout=30)
        assert r.status_code == 200, r.text
        res = r.json()
        assert res["imported"] == 1
        assert res["unmatched_count"] == 0
        # Verify persisted
        pres = sessions["admin"].get(f"{API}/presensi", params={"pegawai_id": pin_emp["id"]}).json()
        row = next((p for p in pres if p["tanggal"] == "2031-07-15"), None)
        assert row is not None, pres
        assert row["jam_masuk"] == "07:25"
        assert row["jam_pulang"] == "16:15"
        assert row["terlambat"] is False

    def test_jam_masuk_pty_affects_terlambat(self, sessions, pin_emp):
        # Set PTY jam masuk = 07:00 so 07:25 becomes late
        r = sessions["kabid_sdm"].put(f"{API}/presensi-jam-masuk",
                                        json={"PTY": "07:00", "PTTY": "08:00", "PKWT": "08:00", "Freelance": "08:00"},
                                        timeout=15)
        assert r.status_code == 200
        try:
            # Manual re-input should now mark terlambat
            r2 = sessions["kabid_sdm"].post(f"{API}/presensi",
                                             json={"pegawai_id": pin_emp["id"], "tanggal": "2031-07-16",
                                                   "jam_masuk": "07:25", "jam_pulang": "16:00"}, timeout=15)
            assert r2.status_code == 200
            assert r2.json()["terlambat"] is True
            assert r2.json()["batas_masuk"] == "07:00"
        finally:
            # Revert to empty
            sessions["kabid_sdm"].put(f"{API}/presensi-jam-masuk", json={})
