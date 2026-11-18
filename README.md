# HRMS Guru & Pegawai (Guru Manager Pro)

Aplikasi Sistem Informasi Manajemen Kepegawaian (HRMS) untuk Pengelolaan Data Guru dan Pegawai Institusi / Sekolah / Yayasan.

## ✨ Fitur Utama
* **Data Pegawai Lengkap:** Data Pribadi, Keluarga, Riwayat Pendidikan, Karir, dan Pelatihan.
* **Presensi & Mesin Absensi:** Mendukung impor log kehadiran Fingerspot (CSV & Excel), batas jam masuk per jabatan, dan rekap terlambat bulanan.
* **Manajemen Cuti & Izin:** Pengajuan cuti dengan alur approval 2 tahap (Atasan Langsung $\rightarrow$ HR/Kabid SDM).
* **Penilaian Kinerja Pegawai:** Evaluasi kinerja 2 tahap (Tier 1 & Tier 2) dengan visualisasi grafik radar.
* **Penggajian Dinamis & PPh 21:**
  * Formula gaji berdasarkan status (PTY, PTTY, PKWT, Freelance).
  * Tunjangan transport otomatis berdasarkan jumlah kehadiran presensi.
  * Perhitungan pajak PPh 21 progresif Indonesia.
  * Approval gaji bertingkat (Keuangan $\rightarrow$ Kabid Keuangan / Kabid SDM).
  * Slip gaji siap cetak lengkap dengan QR Code pengesahan & tanda tangan digital.
* **Role-Based Access Control (RBAC):** Admin SDM, Kabid SDM (Super Admin), Keuangan, Kabid Keuangan, Pegawai, dan Viewer.
* **Dashboard Statistik & Laporan:** Visualisasi distribusi pegawai (jabatan, unit, gender, status) serta ekspor data ke Excel (OpenPyXL).

---

## 🚀 Panduan Deployment Cepat (Ubuntu + Docker)

Aplikasi ini sudah siap dijalankan secara mandiri (**Self-Hosted**) menggunakan Docker & Docker Compose:

```bash
# 1. Masuk ke direktori project
cd hris

# 2. Beri izin eksekusi skrip deploy
chmod +x deploy-ubuntu.sh

# 3. Jalankan deployment otomatis
./deploy-ubuntu.sh
```

Aplikasi akan berjalan di port `80` (Nginx + FastAPI + MongoDB).

Untuk panduan lengkap deployment dan menghubungkan domain via **Cloudflare Tunnel**, silakan baca:
👉 **[DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md)**

---

## 🔑 Akun Default Awal
* **Super Admin (Kabid SDM):** `admin@hrms.local` / `Admin@123`
* **Akun Demo Simulasi:** Password `Demo#Hrms2026` untuk `admin.demo@hrms.demo`, `kabid.demo@hrms.demo`, `keuangan.demo@hrms.demo`, `pegawai.demo@hrms.demo`.
