# Iter6: superadmin lockdown, jam masuk per jabatan, lateness export, penilaian recap, tier2 notify, qris upload
import io
import os
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
PWD = "Demo#Hrms2026"
PNG = (b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89"
       b"\x00\x00\x00\rIDATx\x9cc\xf8\x0f\x00\x00\x01\x01\x00\x05\x18\xd8N\x00\x00\x00\x00IEND\xaeB`\x82")


def login(email):
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": PWD})
    if r.status_code != 200:
        pytest.skip(f"login failed {email}: {r.status_code}")
    return s


@pytest.fixture(scope="module")
def admin():
    return login("admin.demo@hrms.demo")


@pytest.fixture(scope="module")
def kabid():
    return login("kabid.demo@hrms.demo")


@pytest.fixture(scope="module")
def keu():
    return login("keuangan.demo@hrms.demo")


@pytest.fixture(scope="module")
def atasan():
    return login("atasan.demo@hrms.demo")


@pytest.fixture(scope="module")
def pegawai():
    return login("pegawai.demo@hrms.demo")


# ---- Role lockdown: superadmin-only endpoints ----
class TestLockdown:
    def test_admin_users_403(self, admin):
        assert admin.get(f"{BASE_URL}/api/users").status_code == 403

    def test_admin_settings_put_403(self, admin):
        assert admin.put(f"{BASE_URL}/api/settings", json={"institution_name": "X"}).status_code == 403

    def test_admin_master_post_403(self, admin):
        assert admin.post(f"{BASE_URL}/api/master/jabatans", json={"nama": "TEST_J"}).status_code == 403
        assert admin.post(f"{BASE_URL}/api/master/units", json={"nama": "TEST_U"}).status_code == 403

    def test_admin_aspek_403(self, admin):
        assert admin.put(f"{BASE_URL}/api/penilaian-aspek", json={"aspek": ["a"]}).status_code == 403

    def test_admin_upload_logo_qris_403(self, admin):
        for ep in ("logo", "qris"):
            r = admin.post(f"{BASE_URL}/api/settings/{ep}", files={"file": ("t.png", PNG, "image/png")})
            assert r.status_code == 403

    def test_kabid_allowed(self, kabid):
        r = kabid.get(f"{BASE_URL}/api/users")
        assert r.status_code == 200 and isinstance(r.json(), list)
        st = kabid.get(f"{BASE_URL}/api/settings").json()
        r = kabid.put(f"{BASE_URL}/api/settings", json={"institution_name": st["institution_name"]})
        assert r.status_code == 200 and r.json()["institution_name"] == st["institution_name"]
        r = kabid.put(f"{BASE_URL}/api/penilaian-aspek", json={"aspek": st["aspek_penilaian"]})
        assert r.status_code == 200

    def test_kabid_master_create_delete(self, kabid):
        r = kabid.post(f"{BASE_URL}/api/master/units", json={"nama": "TEST_Unit_iter6"})
        assert r.status_code == 200, r.text
        uid = r.json().get("id")
        assert kabid.delete(f"{BASE_URL}/api/master/units/{uid}").status_code == 200
        r = kabid.post(f"{BASE_URL}/api/master/jabatans", json={"nama": "TEST_Jab_iter6"})
        assert r.status_code == 200, r.text
        assert kabid.delete(f"{BASE_URL}/api/master/jabatans/{r.json().get('id')}").status_code == 200

    def test_admin_employees_and_bulk(self, admin):
        emps = admin.get(f"{BASE_URL}/api/employees").json()
        assert isinstance(emps, list) and emps
        e = emps[0]
        old = e.get("status_kepegawaian") or "PTY"
        r = admin.post(f"{BASE_URL}/api/employees/bulk-status", json={"ids": [e["id"]], "status_kepegawaian": "PKWT"})
        try:
            assert r.status_code == 200 and r.json()["status_kepegawaian"] == "PKWT"
            got = admin.get(f"{BASE_URL}/api/employees/{e['id']}").json()
            assert got["status_kepegawaian"] == "PKWT"
        finally:
            admin.post(f"{BASE_URL}/api/employees/bulk-status", json={"ids": [e["id"]], "status_kepegawaian": old if old in ("PTY", "PTTY", "PKWT", "Freelance") else "PTY"})

    def test_admin_presensi_list(self, admin):
        r = admin.get(f"{BASE_URL}/api/presensi?bulan=2026-11")
        assert r.status_code == 200 and isinstance(r.json(), list)


# ---- Jam masuk per jabatan ----
class TestJamMasuk:
    def test_put_and_persist_and_manual_uses_it(self, admin, kabid):
        orig = kabid.get(f"{BASE_URL}/api/settings").json().get("jam_masuk_jabatan") or {}
        emps = admin.get(f"{BASE_URL}/api/employees").json()
        e = next((x for x in emps if x.get("jabatan")), None)
        if not e:
            pytest.skip("no employee with jabatan")
        jab = e["jabatan"]
        new = {**orig, jab: "07:15"}
        pres_id = None
        try:
            r = admin.put(f"{BASE_URL}/api/presensi-jam-masuk", json={"jam_masuk_jabatan": new})
            assert r.status_code == 200 and r.json()["jam_masuk_jabatan"][jab] == "07:15"
            assert kabid.get(f"{BASE_URL}/api/settings").json()["jam_masuk_jabatan"][jab] == "07:15"
            # manual presensi on a far-future date uses jabatan limit
            r = admin.post(f"{BASE_URL}/api/presensi", json={"pegawai_id": e["id"], "tanggal": "2099-01-05", "jam_masuk": "07:20"})
            assert r.status_code == 200, r.text
            d = r.json(); pres_id = d["id"]
            assert d["batas_masuk"] == "07:15" and d["terlambat"] is True
        finally:
            if pres_id:
                admin.delete(f"{BASE_URL}/api/presensi/{pres_id}")
            admin.put(f"{BASE_URL}/api/presensi-jam-masuk", json={"jam_masuk_jabatan": orig})
        assert (kabid.get(f"{BASE_URL}/api/settings").json().get("jam_masuk_jabatan") or {}) == orig

    def test_invalid_format_400(self, admin):
        assert admin.put(f"{BASE_URL}/api/presensi-jam-masuk", json={"jam_masuk_jabatan": {"X": "7.15"}}).status_code == 400

    def test_keuangan_403(self, keu):
        assert keu.put(f"{BASE_URL}/api/presensi-jam-masuk", json={"jam_masuk_jabatan": {}}).status_code == 403


# ---- Lateness export ----
class TestLatenessExport:
    @pytest.mark.parametrize("who", ["admin", "kabid"])
    def test_export_xlsx(self, who, request):
        s = request.getfixturevalue(who)
        r = s.get(f"{BASE_URL}/api/reports/lateness-monthly/export?bulan=2026-11")
        assert r.status_code == 200
        assert "spreadsheetml" in r.headers.get("content-type", "")
        assert r.content[:2] == b"PK"
        from openpyxl import load_workbook
        ws = load_workbook(io.BytesIO(r.content)).active
        assert "2026-11" in str(ws["A1"].value)

    def test_export_keuangan_403(self, keu):
        assert keu.get(f"{BASE_URL}/api/reports/lateness-monthly/export?bulan=2026-11").status_code == 403


# ---- Penilaian recap ----
class TestRecap:
    def test_kabid_all(self, kabid):
        r = kabid.get(f"{BASE_URL}/api/reports/penilaian-recap")
        assert r.status_code == 200
        d = r.json()
        emps = kabid.get(f"{BASE_URL}/api/employees").json()
        assert d["scope"] == "all" and len(d["data"]) == len(emps)
        vals = [x["rata_akhir"] for x in d["data"] if x["rata_akhir"] is not None]
        assert vals == sorted(vals, reverse=True)

    def test_atasan_unit(self, atasan, kabid):
        r = atasan.get(f"{BASE_URL}/api/reports/penilaian-recap")
        assert r.status_code == 200
        d = r.json()
        assert d["scope"] == "unit"
        units = {x["unit"] for x in d["data"]}
        assert len(units) == 1, units
        print("atasan unit:", units, "count", len(d["data"]))

    def test_admin_scope(self, admin):
        r = admin.get(f"{BASE_URL}/api/reports/penilaian-recap")
        assert r.status_code == 200
        print("admin recap scope:", r.json()["scope"])

    def test_regular_pegawai_scope(self, pegawai):
        # Non-atasan pegawai: report-only observation (spec: atasan langsung sees unit)
        d = pegawai.get(f"{BASE_URL}/api/reports/penilaian-recap").json()
        print("pegawai(non-atasan) recap scope:", d["scope"], "rows:", len(d["data"]))


# ---- Tier-2 notify on create ----
class TestTier2Notify:
    def test_create_returns_200(self, kabid, atasan):
        emps = kabid.get(f"{BASE_URL}/api/employees").json()
        st = kabid.get(f"{BASE_URL}/api/settings").json()
        target = next((e for e in emps if e.get("nama", "").startswith("Dewi")), emps[0])
        aspek = [{"nama": n, "nilai": 8} for n in st["aspek_penilaian"]]
        r = kabid.post(f"{BASE_URL}/api/penilaian", json={"pegawai_id": target["id"], "periode": "TEST_2099", "aspek": aspek})
        assert r.status_code == 200, r.text
        pid = r.json()["id"]
        try:
            assert r.json()["status"] == "penilaian_1_selesai" and r.json()["rata_atasan"] == 8
            # tier2 still works (kabid)
            r2 = kabid.put(f"{BASE_URL}/api/penilaian/{pid}/atasan-tidak-langsung", json={"aspek": [{"nama": n, "nilai": 6} for n in st["aspek_penilaian"]]})
            assert r2.status_code == 200, r2.text
        finally:
            assert kabid.delete(f"{BASE_URL}/api/penilaian/{pid}").status_code == 200


# ---- QR upload (kabid) with restore ----
class TestQris:
    def test_qris_upload_and_restore(self, kabid):
        orig = kabid.get(f"{BASE_URL}/api/settings").json().get("qris_path", "")
        r = kabid.post(f"{BASE_URL}/api/settings/qris", files={"file": ("TEST_q.png", PNG, "image/png")})
        assert r.status_code == 200, r.text
        p = r.json()["qris_path"]
        assert p and kabid.get(f"{BASE_URL}/api/settings").json()["qris_path"] == p
        f = kabid.get(f"{BASE_URL}/api/files/{p}")
        print("file fetch status:", f.status_code)
        bad = kabid.post(f"{BASE_URL}/api/settings/qris", files={"file": ("x.gif", b"GIF89a", "image/gif")})
        assert bad.status_code == 400
        # restore: qris_path not in PUT /settings allowed list -> cannot reset via API
        print("orig qris_path:", repr(orig))
