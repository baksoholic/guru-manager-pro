# Iteration 7: SEC-001 file-access authorization fix + SEC-002 cookie + auth/RBAC regression
import os
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
APP_NAME = "hrms-guru-pegawai"  # from /app/backend/.env
PWD = "Demo#Hrms2026"
PNG = (b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89"
       b"\x00\x00\x00\rIDATx\x9cc\xf8\x0f\x00\x00\x01\x01\x00\x05\x18\xd8N\x00\x00\x00\x00IEND\xaeB`\x82")


def login(email):
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": PWD})
    if r.status_code != 200:
        pytest.skip(f"login failed for {email}: {r.status_code} {r.text[:200]}")
    return s, r


@pytest.fixture(scope="module")
def pegawai():
    return login("pegawai.demo@hrms.demo")[0]


@pytest.fixture(scope="module")
def kabid():
    return login("kabid.demo@hrms.demo")[0]


@pytest.fixture(scope="module")
def admin():
    return login("admin.demo@hrms.demo")[0]


# --- Auth regression ---
class TestAuth:
    def test_login_sets_cookie_and_me(self):
        s, r = login("pegawai.demo@hrms.demo")
        assert "session_token" in s.cookies.get_dict()
        sc = r.headers.get("set-cookie", "")
        print("Set-Cookie:", sc)
        assert "httponly" in sc.lower()
        me = s.get(f"{BASE_URL}/api/auth/me")
        assert me.status_code == 200
        assert me.json()["email"] == "pegawai.demo@hrms.demo"

    def test_rbac_users(self, kabid, admin, pegawai):
        assert kabid.get(f"{BASE_URL}/api/users").status_code == 200
        assert admin.get(f"{BASE_URL}/api/users").status_code == 403
        assert pegawai.get(f"{BASE_URL}/api/users").status_code == 403


# --- SEC-001 ---
class TestFileAccess:
    def test_backup_forbidden_pegawai(self, pegawai):
        r = pegawai.get(f"{BASE_URL}/api/files/{APP_NAME}/backups/backup-20260101-0000.xlsx")
        assert r.status_code == 403, r.text[:200]

    def test_backup_forbidden_even_for_admin(self, admin, kabid):
        for s in (admin, kabid):
            r = s.get(f"{BASE_URL}/api/files/{APP_NAME}/backups/backup-20260101-0000.xlsx")
            assert r.status_code == 403

    def test_real_backup_forbidden(self, kabid, pegawai):
        logs = kabid.get(f"{BASE_URL}/api/backups").json()
        paths = [l["path"] for l in logs if l.get("path")]
        print("real backup paths:", paths[:3])
        if not paths:
            pytest.skip("no completed backup to test")
        p = paths[0]
        assert pegawai.get(f"{BASE_URL}/api/files/{p}").status_code == 403
        rest = p[len(APP_NAME) + 1:]
        # bypass variants must never return the file bytes
        variants = [
            f"{APP_NAME}//{rest}",
            f"{APP_NAME}/./{rest}",
            f"{APP_NAME}/%2e%2e/{APP_NAME}/{rest}",
            f"{APP_NAME}/backups%2F{rest.split('/',1)[1]}",
            f"{APP_NAME.upper()}/{rest}",
            f"{APP_NAME}/BACKUPS/{rest.split('/',1)[1]}",
            f"{APP_NAME}/settings/../{rest}",
        ]
        leaks = []
        for v in variants:
            r = pegawai.get(f"{BASE_URL}/api/files/{v}")
            print(v, "->", r.status_code, r.headers.get("content-type"))
            if r.status_code == 200:
                leaks.append(v)
        assert not leaks, f"backup leaked via {leaks}"

    def test_non_prefixed_forbidden(self, pegawai, kabid):
        for s in (pegawai, kabid):
            r = s.get(f"{BASE_URL}/api/files/some/random/key.png")
            assert r.status_code == 403

    def test_traversal_forbidden(self, pegawai):
        r = pegawai.get(f"{BASE_URL}/api/files/{APP_NAME}/%2e%2e/other-app/x.png")
        assert r.status_code in (403, 404)

    def test_no_auth_401(self):
        r = requests.get(f"{BASE_URL}/api/files/{APP_NAME}/settings/x.png")
        assert r.status_code == 401
        r = requests.get(f"{BASE_URL}/api/files/{APP_NAME}/settings/x.png?auth=bogus")
        assert r.status_code == 401

    def test_missing_prefixed_key(self, pegawai):
        r = pegawai.get(f"{BASE_URL}/api/files/{APP_NAME}/settings/does-not-exist-xyz.png")
        print("missing key ->", r.status_code, r.text[:120])
        assert r.status_code != 403

    def test_legit_logo_served(self, kabid, pegawai):
        orig = kabid.get(f"{BASE_URL}/api/settings").json()
        orig_logo = orig.get("logo_path", "")
        try:
            up = kabid.post(f"{BASE_URL}/api/settings/logo", files={"file": ("TEST_logo.png", PNG, "image/png")})
            assert up.status_code == 200, up.text
            lp = up.json()["logo_path"]
            assert lp.startswith(f"{APP_NAME}/settings/")
            for s in (pegawai, kabid):
                r = s.get(f"{BASE_URL}/api/files/{lp}")
                assert r.status_code == 200
                assert r.headers["content-type"].startswith("image/")
                assert r.content[:8] == PNG[:8]
            # ?auth= token variant (used by <img>)
            tok = pegawai.cookies.get("session_token")
            r = requests.get(f"{BASE_URL}/api/files/{lp}", params={"auth": tok})
            assert r.status_code == 200
        finally:
            kabid.put(f"{BASE_URL}/api/settings", json={"logo_path": orig_logo or ""})
        assert kabid.get(f"{BASE_URL}/api/settings").json().get("logo_path", "") == (orig_logo or "")


# --- backups RBAC ---
class TestBackupsRBAC:
    def test_backups_rbac(self, pegawai, admin, kabid):
        assert pegawai.get(f"{BASE_URL}/api/backups").status_code == 403
        assert pegawai.post(f"{BASE_URL}/api/backups/run-now").status_code == 403
        assert admin.get(f"{BASE_URL}/api/backups").status_code == 200
        r = kabid.get(f"{BASE_URL}/api/backups")
        assert r.status_code == 200 and isinstance(r.json(), list)
