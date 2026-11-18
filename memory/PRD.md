# PRD — HRMS Guru & Pegawai

## Original Problem Statement
> Buatkan Aplikasi Untuk mengelola Data Guru dan pegawai yang terdiri atas data Pribadi, data keluarga, data riwayat Pendidikan, data riwayat karir, data riwayat pelatihan. di Dashboard bisa melihat statistik pegawai berdasarkan jabatan, unit, dan gender.
>
> Fitur tambahan: user keuangan dengan modul input gaji, dan user pegawai bisa melihat slip gaji di akun masing-masing.

## Users / Personas
- **Admin** — Institusi/HRD: full CRUD atas pegawai, gaji, pengguna
- **Keuangan** — Input & kelola slip gaji seluruh pegawai
- **Pegawai** — Lihat slip gaji sendiri (auto-linked via email)
- **Viewer** — Read-only untuk direktori pegawai & dashboard

## Core Requirements
- Autentikasi via Emergent Google Login
- RBAC (Admin, Keuangan, Pegawai, Viewer)
- Data pegawai: pribadi, keluarga, pendidikan, karir, pelatihan
- Dashboard: statistik per jabatan, unit, gender, status kepegawaian
- Upload foto pegawai (object storage Emergent)
- Export data ke CSV & Excel
- Cetak profil pegawai (Print PDF)
- Modul Gaji: input, edit, hapus, lihat slip, cetak slip

## Implemented (Feb 2026)
- ✅ Emergent Google Auth flow (session cookie 7 hari)
- ✅ First-user → admin, email-match → pegawai auto-linked
- ✅ Employees CRUD + photo upload (object storage) + Import CSV massal + **Template Gaji per Pegawai**
- ✅ Dashboard dengan recharts (bar/pie: jabatan, unit, gender, status)
- ✅ **Grafik Tren Gaji 12 Bulan** di halaman detail pegawai (composed chart: bars pendapatan+potongan, line gaji bersih)
- ✅ Export CSV & Excel (openpyxl)
- ✅ Cetak PDF (print CSS) untuk profil & slip gaji
- ✅ **Gaji Dinamis**: Gaji Pokok + Tunj. Tetap + array `pendapatan_lain` & `potongan` (nama + jumlah), auto-compute totals & gaji bersih
- ✅ **PPh21 Otomatis**: Progresif Indonesia 2024 (5/15/25/30/35%) dengan PTKP TK/0 Rp 54jt
- ✅ **Bulk Gaji Bulanan**: Generate semua pegawai sekali klik. Priority: (1) Template per-pegawai (2) Default per jabatan (3) Manual template
- ✅ **Email Slip via Resend**: `EMERGENT_EMAIL_KEY` sudah ter-set. Email dikirim otomatis SAAT approve (bukan saat create)
- ✅ **Approval Workflow**: Slip status `draft` → `approved`. Kabid SDM/Admin approve. Pegawai hanya lihat `approved`. Auto-email saat approved
- ✅ Role baru `kabid_sdm` untuk approver (5 roles total: admin/kabid_sdm/keuangan/pegawai/viewer)
- ✅ Pegawai view own approved slips only
- ✅ User management page (assign 5 roles + link pegawai↔employee)
- ✅ Migrasi otomatis data legacy → struktur dinamis (idempotent)
- ✅ **Notifikasi In-App**: Badge merah dengan jumlah slip pending di sidebar (Admin/Kabid SDM) — auto-refresh setiap 30 detik
- ✅ **Bulk Approve**: Checkbox per row + action bar biru "Setujui N Slip" untuk Kabid SDM. Auto-kirim email ke tiap pegawai
- ✅ **Audit Log**: Setiap create/edit/approve/unapprove/delete gaji dicatat (actor, role, timestamp, detail). Timeline visual di halaman detail slip
- ✅ **Rekap Gaji Bulanan**: Halaman `/rekap` dengan 4 KPI, chart per bulan, tabel per bulan (approved vs draft), tabel per unit untuk laporan Yayasan

## Implemented 2026-11-09
- ✅ Akun demo per role (email+password, bcrypt, brute-force lock 5x/15 menit) — seeded saat startup dari DEMO_PASSWORD; lihat /app/memory/test_credentials.md
- ✅ Struktur Organisasi: atasan langsung per pegawai, atasan tidak langsung = atasan dari atasan; cek struktur melingkar; kartu struktur di detail pegawai (atasan, atasan TL, bawahan)
- ✅ Approval cuti 2 tahap: atasan langsung → HR (Kabid SDM/Admin); validasi status per tahap; jumlah hari dihitung otomatis dari tanggal
- ✅ Badge merah "Cuti & Izin" di sidebar (jumlah pending untuk atasan + HR), refresh setelah aksi
- ✅ Export Rekap Kehadiran tahunan Excel (per pegawai: hari per jenis cuti/izin, total, kuota, sisa)
- ✅ Radar penilaian: garis target minimum 7 + peringatan "Perlu Coaching"; Tier 2 oleh atasan tidak langsung atau Kabid SDM
- ✅ Keamanan: pegawai tidak bisa mengajukan cuti atas nama orang lain; nilai aspek divalidasi 1-10

## Implemented 2026-11-09 (lanjutan)
- ✅ Menu samping bisa dibuka-tutup di HP (hamburger + overlay)
- ✅ Batalkan/hapus cuti (pengaju saat masih pending; Admin/HR semua) dan hapus penilaian (penilai sebelum selesai; Admin/HR semua)
- ✅ Form penilaian kini tampil untuk Admin/Kabid SDM (semua pegawai) dan atasan (bawahannya)
- ✅ Import presensi CSV Fingerspot.io (halaman /presensi, Admin/Kabid): format scan-log atau tanggal+jam masuk/pulang, pemisah , ; tab; cocok via PIN Presensi → NIP → nama; batas jam masuk → status terlambat; import ulang digabung
- ✅ Rekap Kehadiran Excel + kolom Hari Hadir & Terlambat

## Implemented 2026-11-18 (teruji: /app/test_reports/iteration_3.json)
- ✅ Role pegawai hanya melihat data dirinya (daftar/detail/export/statistik); dashboard personal + kartu presensi di profil
- ✅ Role `kabid_keuangan`: persetujuan gaji 2 tahap (Keuangan input → Kabid Keuangan setujui). Kabid SDM tidak lagi menyetujui gaji (masih bisa melihat)
- ✅ Keuangan/Kabid Keuangan: menu Penilaian hanya jika atasan langsung; Cuti hanya diri + bawahan. Admin bisa menautkan user non-viewer ke pegawai
- ✅ Aspek penilaian master (settings.aspek_penilaian) hanya diubah Admin/Kabid SDM; atasan hanya mengisi nilai
- ✅ Import presensi Excel Fingerspot (ID, Nama, Tanggal Absensi, Jam Absensi, Tipe Absensi) + CSV; edit baris; input manual; batas jam masuk per status (settings.jam_masuk_status)
- ✅ Status kepegawaian: PTY, PTTY, PKWT, Freelance (status lama dibiarkan, dianggap Gaji Pokok)
- ✅ Struktur gaji: PTY Gaji Pokok; PTTY Tunjangan Tatap Muka = jam mengajar × tarif_jam; PKWT/Freelance Tunjangan Pokok
- ✅ Tunjangan Transport = hari hadir × transport_harian (template pegawai); hari hadir otomatis dari presensi, dikoreksi Admin SDM (koleksi gaji_input); slip draft ikut diperbarui

## Implemented 2026-11-18 (teruji: /app/test_reports/iteration_5.json)
- ✅ **Kabid SDM = Super Admin**: akses penuh seperti Admin (kelola Pengguna, Data Master, CRUD Pegawai) + modul Gaji penuh termasuk approval. Guard `require_admin` kini admin+kabid_sdm
- ✅ **Admin SDM tidak melihat gaji pegawai lain**: role `admin` dikeluarkan dari GAJI_ROLES — hanya bisa lihat slip gaji dirinya. Menu "Data Gaji"/"Rekap Gaji" disembunyikan, diganti "Slip Gaji Saya". `gaji_template` disembunyikan dari respons /employees untuk non-GAJI_ROLES; PUT /employees tidak menimpa template
- ✅ Approver gaji = Kabid Keuangan + Kabid SDM (admin tidak lagi approve). GAJI_APPROVER_ROLES
- ✅ **Ubah Status Massal**: POST /api/employees/bulk-status — admin/kabid_sdm pilih banyak pegawai (checkbox) → ubah ke PTY/PTTY/PKWT/Freelance sekali klik (EmployeeList bulk bar)
- ✅ **Rekap Terlambat Bulanan**: GET /api/reports/lateness-monthly?bulan=YYYY-MM — ranking per unit (% telat, menit) + top 20 pegawai paling sering terlambat; kartu di halaman Presensi
- ✅ **Penilai Tier 2 per pegawai**: field `penilai_tier2` pada pegawai (diatur via EmployeeForm). Kosong = fallback atasan tidak langsung; divalidasi (tidak boleh diri sendiri / harus ada). can_tier2 & update tahap 2 menghormati penunjukan ini
- ✅ Admin SDM tetap bisa koreksi kehadiran bulanan (GET /kehadiran-bulanan kini izinkan admin+kabid_sdm, selaras dengan PUT)

## Implemented 2026-11-18 (B) — Role Admin SDM, jam masuk per jabatan, QR slip, rekap
- ✅ **Pengguna & Data Master = Kabid SDM saja** (require_superadmin). Role `admin` (Admin SDM) hanya Data Pegawai + Presensi; menu Pengguna/Master/Analytics/Cuti/Penilaian/Gaji disembunyikan & route di-guard
- ✅ **Jam masuk per JABATAN** (ganti per status): settings.jam_masuk_jabatan; import & input manual presensi memakai batas per jabatan; kartu konfigurasi di Presensi
- ✅ **Export Rekap Terlambat** Excel (/reports/lateness-monthly/export) + tombol di kartu Rekap Terlambat
- ✅ **Notifikasi email Tier 2**: saat penilaian tahap 1 dibuat, penilai Tier 2 (ditunjuk/atasan tidak langsung) dikirimi email
- ✅ **Rekap Nilai Pegawai** (/reports/penilaian-recap): Kabid SDM = semua pegawai; atasan langsung = pegawai di unitnya + bawahan langsung/tidak langsung; non-atasan tidak boleh
- ✅ **Logo institusi + QR Code pengesahan di slip gaji** (HTML GajiDetail + PDF). Upload/hapus QR Code di Data Master (Kabid SDM)
- ⚠️ Email slip approve: payload sudah sesuai playbook Resend/Emergent; kegagalan 422 pada test berasal dari alamat email demo tidak valid (bukan bug kode)

## Implemented 2026-11-18 (C) — Tanda tangan digital penyetuju di slip
- ✅ Slip gaji (HTML & PDF) menampilkan **nama + jabatan penyetuju** di samping QR Code. Resolusi dari user penyetuju (approved_by) → nama/jabatan pegawai terkait atau label role. Terverifikasi: approve oleh Kabid Keuangan → "Demo Kabid Keuangan / Kabid Keuangan"

## Implemented 2026-11-18 (D) — Self-Hosting & Cloudflare Tunnel
- ✅ **Local File Storage**: Upload foto/logo/QR tersimpan ke disk lokal (`uploads/`), melepaskan dependensi dari cloud Emergent Object Store.
- ✅ **Turnkey Docker Compose**: Siap deploy di server Ubuntu (`docker-compose.yml`, `backend/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx.conf`).
- ✅ **Nginx Reverse Proxy**: SPA fallback, `/api` proxy relatif, limit 50MB, gzip & asset caching.
- ✅ **Inisialisasi Super Admin Otomatis**: Akun Kabid SDM utama `admin@hrms.local` dibuat saat startup.
- ✅ **Panduan Lengkap & Skrip Otomatis**: `deploy-ubuntu.sh` & `DEPLOYMENT_GUIDE.md`.

## Implemented 2026-11-18 (E) — PIN Presensi Fingerspot & Security Projection
- ✅ **Bulk / Import PIN Presensi**:
  - `GET /api/employees-pins`: Daftar pegawai & PIN untuk edit cepat inline.
  - `PATCH /api/employees/{emp_id}/pin`: Admin & Kabid SDM bisa update PIN perorangan.
  - `POST /api/employees/bulk-pin`: Simpan banyak perubahan PIN sekaligus.
  - `GET /api/employees/pin-template`: Download template mapping PIN Excel (.xlsx) dengan nama & NIP seluruh pegawai.
  - `POST /api/employees/import-pin`: Upload file Excel/CSV mapping PIN (cocok via ID, NIP, atau Nama).
  - Kartu UI interaktif `PinPresensiCard` di halaman `/presensi` dengan filter status PIN (Semua / Belum Ada PIN / Sudah Ada PIN), pencarian, dan tombol simpan massal.
  - Tampilan PIN di `EmployeeDetail` (badge & baris data pribadi) dan kolom tabel di `EmployeeList`.
- ✅ **Data Projection Security**:
  - Role `viewer` tidak lagi melihat data finansial (`gaji_template`) maupun data pribadi sensitif keluarga (`keluarga`) pada `GET /api/employees` dan `GET /api/employees/{id}`.
- ✅ **File Access Hardening**:
  - Penanganan error 404 (mencegah error 500) saat file tidak ada.
  - Validasi kedaluwarsa sesi (`expires_at`) pada `/api/files/{path}`.
- ✅ **Fix Test Lama**:
  - Menyelaraskan nama aspek penilaian di `backend/tests/test_delete_presensi_penilaian.py` dengan master `DEFAULT_ASPEK`.

## Backlog
- P2: Konfirmasi apakah Kabid SDM tetap boleh melihat data gaji (saat ini Kabid SDM = Super Admin dengan akses penuh)
- P3: 2FA untuk role Keuangan
