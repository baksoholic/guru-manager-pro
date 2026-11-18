# Auth Testing Playbook (referenced from Emergent Auth integration)

See /app/memory/test_credentials.md for role & credentials info.

## Quick Session Setup for Automated Tests

```bash
mongosh --eval "
use('test_database');
var userId = 'test-user-' + Date.now();
var sessionToken = 'test_session_' + Date.now();
db.users.insertOne({
  user_id: userId,
  email: 'test.admin.' + Date.now() + '@example.com',
  name: 'Test Admin',
  picture: '',
  role: 'admin',
  employee_id: '',
  created_at: new Date().toISOString()
});
db.user_sessions.insertOne({
  user_id: userId,
  session_token: sessionToken,
  expires_at: new Date(Date.now() + 7*24*60*60*1000).toISOString(),
  created_at: new Date().toISOString()
});
print('Session token: ' + sessionToken);
print('User ID: ' + userId);
"
```

## Backend API Test

```bash
BASE=https://guru-manager-pro.preview.emergentagent.com/api
TOKEN=<from step above>

curl -H "Authorization: Bearer $TOKEN" $BASE/auth/me
curl -H "Authorization: Bearer $TOKEN" -X POST $BASE/seed
curl -H "Authorization: Bearer $TOKEN" $BASE/employees
curl -H "Authorization: Bearer $TOKEN" $BASE/stats/dashboard
```

## Browser Test (Playwright)

```python
await page.context.add_cookies([{
    "name": "session_token",
    "value": TOKEN,
    "domain": "guru-manager-pro.preview.emergentagent.com",
    "path": "/",
    "httpOnly": True,
    "secure": True,
    "sameSite": "None"
}])
await page.goto("https://guru-manager-pro.preview.emergentagent.com/dashboard")
```

## Role-Specific Tests
- **admin**: Should see nav Dashboard, Data Pegawai, Data Gaji, Pengguna. Can add/edit/delete employees & gaji.
- **keuangan**: Sees Dashboard, Data Pegawai (read-only), Data Gaji (CRUD). No Pengguna.
- **pegawai**: Sees Dashboard, "Slip Gaji Saya". List /gaji filters to own employee_id only.
- **viewer**: Read-only for employees & dashboard. No add/edit/delete buttons.
