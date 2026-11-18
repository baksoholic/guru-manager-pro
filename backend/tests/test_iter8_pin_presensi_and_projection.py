"""Iteration 8: Test PIN Presensi Fingerspot (bulk, import, template) & Employee Data Projection for Viewer."""
import os
import io
import pytest
import requests
from openpyxl import Workbook

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/")
if not BASE_URL:
    try:
        with open("/app/frontend/.env") as f:
            for line in f:
                if line.startswith("REACT_APP_BACKEND_URL="):
                    BASE_URL = line.split("=", 1)[1].strip().rstrip("/")
    except Exception:
        BASE_URL = "http://localhost:8000"

API = f"{BASE_URL}/api"
PW = os.environ.get("DEMO_PASSWORD", "demo123")

_sessions = {}


def sess(role):
    if role not in _sessions:
        s = requests.Session()
        r = s.post(f"{API}/auth/login", json={"email": f"{role}.demo@hrms.demo", "password": PW})
        if r.status_code != 200:
            pytest.skip(f"Login for role {role} failed ({r.status_code}): {r.text}")
        _sessions[role] = s
    return _sessions[role]


class TestPinPresensi:
    def test_list_pins_as_admin_and_kabid(self):
        k = sess("kabid")
        r = k.get(f"{API}/employees-pins")
        assert r.status_code == 200
        data = r.json()
        assert isinstance(data, list)
        assert len(data) > 0
        first = data[0]
        assert "id" in first
        assert "nip" in first
        assert "nama" in first
        assert "pin_presensi" in first

    def test_pegawai_cannot_list_pins(self):
        p = sess("pegawai")
        r = p.get(f"{API}/employees-pins")
        assert r.status_code == 403

    def test_update_single_pin(self):
        k = sess("kabid")
        emps = k.get(f"{API}/employees-pins").json()
        target = emps[0]
        test_pin = "9901"

        r = k.patch(f"{API}/employees/{target['id']}/pin", json={"pin_presensi": test_pin})
        assert r.status_code == 200
        assert r.json()["pin_presensi"] == test_pin

        # Verify updated
        emp_detail = k.get(f"{API}/employees/{target['id']}").json()
        assert emp_detail.get("pin_presensi") == test_pin

    def test_bulk_update_pins(self):
        k = sess("kabid")
        emps = k.get(f"{API}/employees-pins").json()
        assert len(emps) >= 2
        updates = [
            {"id": emps[0]["id"], "pin_presensi": "8801"},
            {"id": emps[1]["id"], "pin_presensi": "8802"}
        ]
        r = k.post(f"{API}/employees/bulk-pin", json={"items": updates})
        assert r.status_code == 200
        assert r.json()["ok"] is True

        # Check
        refreshed = {e["id"]: e for e in k.get(f"{API}/employees-pins").json()}
        assert refreshed[emps[0]["id"]]["pin_presensi"] == "8801"
        assert refreshed[emps[1]["id"]]["pin_presensi"] == "8802"

    def test_download_pin_template(self):
        k = sess("kabid")
        r = k.get(f"{API}/employees/pin-template")
        assert r.status_code == 200
        assert "application/vnd.openxmlformats" in r.headers.get("Content-Type", "")
        assert len(r.content) > 100

    def test_import_pin_excel(self):
        k = sess("kabid")
        emps = k.get(f"{API}/employees-pins").json()
        target = emps[0]

        wb = Workbook()
        ws = wb.active
        ws.append(["NIP", "Nama Pegawai", "PIN Presensi"])
        ws.append([target["nip"], target["nama"], "7701"])
        buf = io.BytesIO()
        wb.save(buf)
        buf.seek(0)

        files = {"file": ("test_pin_mapping.xlsx", buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}
        r = k.post(f"{API}/employees/import-pin", files=files)
        assert r.status_code == 200
        data = r.json()
        assert data["ok"] is True
        assert data["updated"] >= 1

        # Check in DB
        emp_detail = k.get(f"{API}/employees/{target['id']}").json()
        assert emp_detail.get("pin_presensi") == "7701"


class TestEmployeeProjection:
    def test_viewer_does_not_see_keluarga_or_salary_template(self):
        v = sess("viewer")
        r = v.get(f"{API}/employees")
        assert r.status_code == 200
        emps = r.json()
        assert len(emps) > 0
        for e in emps:
            assert "keluarga" not in e
            assert "gaji_template" not in e

        # Single employee check
        first_id = emps[0]["id"]
        detail = v.get(f"{API}/employees/{first_id}").json()
        assert "keluarga" not in detail
        assert "gaji_template" not in detail
