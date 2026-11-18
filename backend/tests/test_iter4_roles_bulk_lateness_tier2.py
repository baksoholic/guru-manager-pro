# Iter4: role split (kabid_sdm super admin, admin w/o salary), bulk-status, lateness-monthly, penilai_tier2
import os
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
PWD = "Demo#Hrms2026"


def login(email):
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": PWD})
    if r.status_code != 200:
        pytest.skip(f"login failed {email}: {r.status_code} {r.text}")
    return s


@pytest.fixture(scope="module")
def kabid():
    return login("kabid.demo@hrms.demo")


@pytest.fixture(scope="module")
def admin():
    return login("admin.demo@hrms.demo")


@pytest.fixture(scope="module")
def keu():
    return login("keuangan.demo@hrms.demo")


@pytest.fixture(scope="module")
def kabidkeu():
    return login("kabidkeu.demo@hrms.demo")


@pytest.fixture(scope="module")
def employees(kabid):
    r = kabid.get(f"{BASE_URL}/api/employees")
    assert r.status_code == 200
    return r.json()


def by_name(emps, name):
    for e in emps:
        if e["nama"] == name:
            return e
    pytest.skip(f"{name} not found")


# --- Kabid SDM super admin ---
class TestKabidSDM:
    def test_users(self, kabid):
        r = kabid.get(f"{BASE_URL}/api/users")
        assert r.status_code == 200 and isinstance(r.json(), list)

    def test_gaji_all(self, kabid):
        r = kabid.get(f"{BASE_URL}/api/gaji")
        assert r.status_code == 200
        assert len(r.json()) > 0  # sees all slips

    def test_bulk_approve_role_ok(self, kabid):
        r = kabid.post(f"{BASE_URL}/api/gaji/bulk-approve", json={"ids": []})
        assert r.status_code == 400

    def test_rekap(self, kabid):
        r = kabid.get(f"{BASE_URL}/api/reports/monthly-summary", params={"tahun": 2026})
        assert r.status_code == 200

    def test_lateness(self, kabid):
        r = kabid.get(f"{BASE_URL}/api/reports/lateness-monthly", params={"bulan": "2026-11"})
        assert r.status_code == 200
        d = r.json()
        assert d["bulan"] == "2026-11"
        assert len(d["per_unit"]) > 0
        assert d["total_hadir"] > 0
        u = d["per_unit"][0]
        for k in ("unit", "hadir", "terlambat", "menit_terlambat", "jumlah_pegawai", "persen_terlambat"):
            assert k in u
        # sorted desc by terlambat
        t = [x["terlambat"] for x in d["per_unit"]]
        assert t == sorted(t, reverse=True)
        assert all(p["terlambat"] > 0 for p in d["per_pegawai"])

    def test_lateness_empty_month(self, kabid):
        r = kabid.get(f"{BASE_URL}/api/reports/lateness-monthly", params={"bulan": "2020-01"})
        assert r.status_code == 200
        assert r.json()["per_unit"] == []

    def test_lateness_bad_month(self, kabid):
        r = kabid.get(f"{BASE_URL}/api/reports/lateness-monthly", params={"bulan": "abc"})
        assert r.status_code in (400, 422)


# --- Admin SDM loses salary ---
class TestAdmin:
    def test_users(self, admin):
        assert admin.get(f"{BASE_URL}/api/users").status_code == 200

    def test_gaji_own_only(self, admin):
        r = admin.get(f"{BASE_URL}/api/gaji")
        assert r.status_code == 200
        assert r.json() == []

    def test_bulk_approve_forbidden(self, admin):
        r = admin.post(f"{BASE_URL}/api/gaji/bulk-approve", json={"ids": ["x"]})
        assert r.status_code == 403

    def test_rekap_forbidden(self, admin):
        r = admin.get(f"{BASE_URL}/api/reports/monthly-summary", params={"tahun": 2026})
        assert r.status_code == 403

    def test_create_gaji_forbidden(self, admin, employees):
        r = admin.post(f"{BASE_URL}/api/gaji", json={"pegawai_id": employees[0]["id"], "bulan": 1, "tahun": 2020})
        assert r.status_code in (403, 422)

    def test_template_forbidden(self, admin, employees):
        r = admin.get(f"{BASE_URL}/api/employees/{employees[0]['id']}/template")
        assert r.status_code == 403

    def test_lateness(self, admin):
        assert admin.get(f"{BASE_URL}/api/reports/lateness-monthly", params={"bulan": "2026-11"}).status_code == 200

    def test_gaji_detail_forbidden(self, admin, kabid):
        g = kabid.get(f"{BASE_URL}/api/gaji").json()
        if not g:
            pytest.skip("no gaji")
        r = admin.get(f"{BASE_URL}/api/gaji/{g[0]['id']}")
        assert r.status_code == 403
        r2 = admin.get(f"{BASE_URL}/api/gaji/{g[0]['id']}/pdf")
        assert r2.status_code == 403

    def test_employees_leak_salary_template(self, admin):
        # Admin should not see other employees' salary; check gaji_template exposure
        emps = admin.get(f"{BASE_URL}/api/employees").json()
        leaked = [e["nama"] for e in emps if e.get("gaji_template")]
        assert not leaked, f"gaji_template visible to admin for: {leaked[:5]}"


# --- Keuangan ---
class TestKeuangan:
    def test_bulk_status_forbidden(self, keu):
        r = keu.post(f"{BASE_URL}/api/employees/bulk-status", json={"ids": ["x"], "status_kepegawaian": "PTY"})
        assert r.status_code == 403

    def test_lateness_forbidden(self, keu):
        r = keu.get(f"{BASE_URL}/api/reports/lateness-monthly", params={"bulan": "2026-11"})
        assert r.status_code == 403

    def test_gaji(self, keu):
        r = keu.get(f"{BASE_URL}/api/gaji")
        assert r.status_code == 200 and len(r.json()) > 0

    def test_kabidkeu_bulk_approve_ok(self, kabidkeu):
        assert kabidkeu.post(f"{BASE_URL}/api/gaji/bulk-approve", json={"ids": []}).status_code == 400


# --- Bulk status ---
class TestBulkStatus:
    def test_validation(self, kabid):
        assert kabid.post(f"{BASE_URL}/api/employees/bulk-status", json={"ids": [], "status_kepegawaian": "PTY"}).status_code == 400
        assert kabid.post(f"{BASE_URL}/api/employees/bulk-status", json={"ids": ["x"], "status_kepegawaian": "XYZ"}).status_code == 400

    @pytest.mark.parametrize("who", ["kabid", "admin"])
    def test_bulk_and_restore(self, who, request, kabid, employees):
        s = request.getfixturevalue(who)
        ani = by_name(employees, "Ani Wijayanti")
        dewi = by_name(employees, "Dewi Lestari")
        orig = {ani["id"]: ani.get("status_kepegawaian"), dewi["id"]: dewi.get("status_kepegawaian")}
        try:
            r = s.post(f"{BASE_URL}/api/employees/bulk-status",
                       json={"ids": list(orig), "status_kepegawaian": "Freelance"})
            assert r.status_code == 200
            assert r.json()["updated"] == 2
            for eid in orig:
                assert kabid.get(f"{BASE_URL}/api/employees/{eid}").json()["status_kepegawaian"] == "Freelance"
        finally:
            for eid, st in orig.items():
                kabid.post(f"{BASE_URL}/api/employees/bulk-status", json={"ids": [eid], "status_kepegawaian": st})
        for eid, st in orig.items():
            assert kabid.get(f"{BASE_URL}/api/employees/{eid}").json()["status_kepegawaian"] == st


# --- Penilai Tier 2 ---
class TestTier2:
    def test_assigned_tier2(self, kabid, employees):
        atasan = login("atasan.demo@hrms.demo")
        siti = by_name(employees, "Siti Nurhaliza")
        # find an employee not under Siti's chain (so Siti is not indirect boss)
        boss_of = {e["id"]: e.get("atasan_langsung") for e in employees}
        target = None
        for e in employees:
            if e["id"] == siti["id"]:
                continue
            ind = boss_of.get(boss_of.get(e["id"]) or "") or ""
            if ind != siti["id"] and e.get("atasan_langsung") != siti["id"] and not e.get("penilai_tier2"):
                target = e
                break
        if not target:
            pytest.skip("no suitable target")
        full = kabid.get(f"{BASE_URL}/api/employees/{target['id']}").json()
        orig_tier2 = full.get("penilai_tier2") or ""
        pid = None
        try:
            # create Penilaian tier1 as kabid
            st = kabid.get(f"{BASE_URL}/api/settings").json() if kabid.get(f"{BASE_URL}/api/settings").status_code == 200 else {}
            aspek_names = st.get("aspek_penilaian") or ["Disiplin & Kehadiran", "Kualitas Kerja", "Tanggung Jawab", "Kerjasama Tim", "Inisiatif & Kreativitas"]
            rp = kabid.post(f"{BASE_URL}/api/penilaian", json={"pegawai_id": target["id"], "periode": "TEST_2099",
                            "aspek": [{"nama": n, "nilai": 8} for n in aspek_names]})
            if rp.status_code != 200:
                # retry with default aspects fetched from error-less path
                pytest.skip(f"cannot create penilaian: {rp.status_code} {rp.text}")
            pid = rp.json()["id"]
            aspek = rp.json()["aspek_atasan"]
            # Before assignment: Siti can't tier2
            r = atasan.put(f"{BASE_URL}/api/penilaian/{pid}/atasan-tidak-langsung", json={"aspek": aspek})
            assert r.status_code == 403
            # assign
            full["penilai_tier2"] = siti["id"]
            ru = kabid.put(f"{BASE_URL}/api/employees/{target['id']}", json=full)
            assert ru.status_code == 200, ru.text
            assert kabid.get(f"{BASE_URL}/api/employees/{target['id']}").json()["penilai_tier2"] == siti["id"]
            lst = atasan.get(f"{BASE_URL}/api/penilaian").json()
            row = [p for p in lst if p["id"] == pid]
            assert row and row[0]["can_tier2"] is True
            r = atasan.put(f"{BASE_URL}/api/penilaian/{pid}/atasan-tidak-langsung", json={"aspek": aspek})
            assert r.status_code == 200, r.text
        finally:
            if pid:
                kabid.delete(f"{BASE_URL}/api/penilaian/{pid}")
            full["penilai_tier2"] = orig_tier2
            kabid.put(f"{BASE_URL}/api/employees/{target['id']}", json=full)

    def test_admin_can_tier2_flag(self, admin):
        lst = admin.get(f"{BASE_URL}/api/penilaian").json()
        for p in lst:
            if p.get("status") != "selesai":
                assert p["can_tier2"] is True
