# Iter5: gaji_template privacy for admin, PUT preserves template, penilai_tier2 self-validation, route-role regressions
import os
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
PWD = "Demo#Hrms2026"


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
def emp_with_tpl(kabid):
    emps = kabid.get(f"{BASE_URL}/api/employees").json()
    with_tpl = [e for e in emps if e.get("gaji_template")]
    if not with_tpl:
        pytest.skip("no employee with gaji_template")
    return with_tpl[0]


EDITABLE = None


def _put_body(emp):
    drop = {"id", "created_at", "updated_at", "gaji_template", "foto", "photo"}
    return {k: v for k, v in emp.items() if k not in drop}


class TestTemplatePrivacy:
    def test_admin_list_no_template(self, admin):
        r = admin.get(f"{BASE_URL}/api/employees")
        assert r.status_code == 200
        assert all("gaji_template" not in e for e in r.json())

    def test_kabid_list_has_template(self, emp_with_tpl):
        assert isinstance(emp_with_tpl["gaji_template"], dict)

    def test_keu_get_has_template(self, keu, emp_with_tpl):
        r = keu.get(f"{BASE_URL}/api/employees/{emp_with_tpl['id']}")
        assert r.status_code == 200 and r.json().get("gaji_template")

    def test_admin_get_no_template(self, admin, emp_with_tpl):
        r = admin.get(f"{BASE_URL}/api/employees/{emp_with_tpl['id']}")
        assert r.status_code == 200 and "gaji_template" not in r.json()

    def test_admin_template_endpoint_forbidden(self, admin, emp_with_tpl):
        r = admin.get(f"{BASE_URL}/api/employees/{emp_with_tpl['id']}/template")
        assert r.status_code == 403

    def test_admin_put_preserves_template_and_response(self, admin, kabid, emp_with_tpl):
        orig = emp_with_tpl["gaji_template"]
        body = _put_body(emp_with_tpl)
        body["gaji_template"] = None
        r = admin.put(f"{BASE_URL}/api/employees/{emp_with_tpl['id']}", json=body)
        assert r.status_code == 200, r.text
        after = kabid.get(f"{BASE_URL}/api/employees/{emp_with_tpl['id']}").json()
        assert after.get("gaji_template") == orig
        # response to admin must not leak salary template
        assert "gaji_template" not in r.json(), "PUT response leaks gaji_template to admin"

    def test_penilai_tier2_self_rejected(self, kabid, emp_with_tpl):
        body = _put_body(emp_with_tpl)
        body["penilai_tier2"] = emp_with_tpl["id"]
        r = kabid.put(f"{BASE_URL}/api/employees/{emp_with_tpl['id']}", json=body)
        assert r.status_code == 400

    def test_penilai_tier2_nonexistent_rejected(self, kabid, emp_with_tpl):
        body = _put_body(emp_with_tpl)
        body["penilai_tier2"] = "nonexistent-xyz"
        r = kabid.put(f"{BASE_URL}/api/employees/{emp_with_tpl['id']}", json=body)
        assert r.status_code == 400


class TestRoleRegression:
    def test_admin_rekap_forbidden(self, admin):
        r = admin.get(f"{BASE_URL}/api/reports/monthly-summary", params={"bulan": 11, "tahun": 2026})
        assert r.status_code in (403, 404)

    def test_lateness_monthly_kabid(self, kabid):
        r = kabid.get(f"{BASE_URL}/api/reports/lateness-monthly", params={"bulan": "2026-11"})
        assert r.status_code == 200
