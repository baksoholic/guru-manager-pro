# Panduan Deployment Mandiri (Self-Hosted) — HRMS Guru & Pegawai
**Stack:** React 19 + FastAPI + MongoDB + Nginx + Cloudflare Tunnel (Ubuntu Server)

---

## 🏗️ 1. Arsitektur Sistem

Aplikasi telah disesuaikan agar **100% mandiri (tanpa ketergantungan cloud Emergent AI)**:
* **Frontend:** React 19 di-build secara statis dan disajikan oleh **Nginx** di port `80`.
* **Backend:** FastAPI (Python 3.11) berjalan di balik reverse proxy Nginx pada endpoint `/api/`.
* **Database:** MongoDB 7.0 dengan volume persisten data.
* **Penyimpanan Berkas (Storage):** Berkas foto pegawai, logo institusi, dan berkas ekspor disimpan langsung ke penyimpanan lokal server (`uploads/`).
* **Autentikasi:** Sistem login email & kata sandi internal (bcrypt) dengan sesi terenkripsi (cookie HttpOnly).
* **Domain & SSL:** Dilindungi dan diakses publik melalui **Cloudflare Tunnel** (tanpa perlu membuka port router/firewall publik IP statis).

---

## 🚀 2. Langkah Cepat Deployment di Ubuntu Server

### Persiapan di Server Ubuntu:
Masuk ke terminal server Ubuntu Anda via SSH:
```bash
ssh user@ip_server_anda
```

### Langkah A: Clone / Salin Folder Project
Pindahkan seluruh folder project `guru-manager-pro` ke server Ubuntu Anda (misalnya di `/home/ubuntu/hrms`).

### Langkah B: Jalankan Skrip Otomatis
Masuk ke direktori project dan berikan hak eksekusi pada skrip:
```bash
cd /home/ubuntu/hrms
chmod +x deploy-ubuntu.sh
./deploy-ubuntu.sh
```

*(Skrip ini otomatis menginstall Docker & Docker Compose jika belum ada, membuat file `.env`, dan membangun seluruh container).*

---

### Atau Jalankan Manual via Docker Compose:
Jika Anda ingin menjalankannya secara manual:
```bash
# 1. Salin contoh env
cp .env.example .env

# 2. (Opsional) Sesuaikan password/admin di .env
nano .env

# 3. Jalankan container
docker compose up -d --build
```

Periksa status container:
```bash
docker compose ps
```
Pastikan ketiga container (`hrms_frontend`, `hrms_backend`, `hrms_mongo`) berstatus **Up (running)**.

---

## 🌐 3. Konfigurasi Cloudflare Tunnel

Dengan Cloudflare Tunnel, Anda tidak perlu setting port forwarding, tidak perlu IP publik statis, dan SSL HTTPS langsung otomatis aktif dari Cloudflare.

### Cara Termudah (Melalui Dashboard Cloudflare Zero Trust):

1. **Buka Cloudflare Zero Trust:**
   * Buka [one.dash.cloudflare.com](https://one.dash.cloudflare.com/)
   * Buka menu **Networks** $\rightarrow$ **Tunnels** $\rightarrow$ klik **Create a Tunnel**.
   * Pilih tipe **Cloudflared**, beri nama (contoh: `hrms-tunnel`), lalu klik **Next**.

2. **Install Cloudflared di Server Ubuntu:**
   * Pilih OS **Debian 64-bit** (untuk Ubuntu).
   * Salin perintah terminal yang diberikan oleh Cloudflare, lalu jalankan di terminal server Ubuntu Anda. Contoh:
     ```bash
     curl -L --output cloudflared.deb https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb && sudo dpkg -i cloudflared.deb && sudo cloudflared service install <TOKEN_ANDA>
     ```
   * Status connector di dashboard Cloudflare akan berubah menjadi **Active (Healthy)**.

3. **Atur Public Hostname (Arahkan ke HRMS):**
   * Di dashboard Cloudflare Tunnel, klik tab **Public Hostnames** $\rightarrow$ **Add a public hostname**.
   * Isi data:
     * **Subdomain:** misal `hrms`
     * **Domain:** domain Anda (misal: `sekolahanda.sch.id` atau `domainanda.com`)
     * **Type:** `HTTP`
     * **URL:** `localhost:80`
   * Klik **Save Hostname**.

🎉 **Selesai!** Aplikasi Anda kini langsung dapat diakses dari internet secara aman di:
```
https://hrms.domainanda.com
```

---

## 🔑 4. Akun Login Awal

Setelah pertama kali dijalankan, sistem secara otomatis membuat akun Administrator utama dan beberapa akun simulasi:

### Akun Super Admin Utama (Kabid SDM):
* **Email:** `admin@hrms.local` *(atau sesuai nilai `ADMIN_EMAIL` di `.env`)*
* **Kata Sandi:** `Admin@123` *(atau sesuai nilai `ADMIN_PASSWORD` di `.env`)*
* **Hak Akses:** Penuh ke semua menu (Master Data, Pengguna, Pegawai, Presensi, Cuti, Penilaian, Gaji, Approval).

### Akun Demo Simulasi Role (Password: `Demo#Hrms2026`):
| Role | Email | Password | Keterangan |
| :--- | :--- | :--- | :--- |
| **Admin SDM** | `admin.demo@hrms.demo` | `Demo#Hrms2026` | Kelola data pegawai & presensi |
| **Kabid SDM** | `kabid.demo@hrms.demo` | `Demo#Hrms2026` | Super admin & approver cuti/gaji |
| **Keuangan** | `keuangan.demo@hrms.demo` | `Demo#Hrms2026` | Input dan hitung slip gaji |
| **Kabid Keuangan** | `kabidkeu.demo@hrms.demo` | `Demo#Hrms2026` | Persetujuan gaji (approver) |
| **Atasan (Siti)** | `atasan.demo@hrms.demo` | `Demo#Hrms2026` | Menilai kinerja & setujui cuti bawahan |
| **Pegawai (Dewi)**| `pegawai.demo@hrms.demo` | `Demo#Hrms2026` | Lihat data pribadi & slip gaji sendiri |
| **Viewer** | `viewer.demo@hrms.demo` | `Demo#Hrms2026` | Akses baca saja (read-only) |

*(Akun demo dapat dihapus atau diubah kata sandinya dari menu **Pengguna** oleh Kabid SDM).*

---

## 🛠️ 5. Perawatan & Perintah Berguna

### Melihat Log Aplikasi:
```bash
# Log backend (FastAPI)
docker compose logs -f backend

# Log frontend (Nginx)
docker compose logs -f frontend

# Log database (MongoDB)
docker compose logs -f mongodb
```

### Restart Aplikasi:
```bash
docker compose restart
```

### Update Kode / Rebuild Container:
```bash
docker compose down
docker compose up -d --build
```

### Backup Database MongoDB:
```bash
docker exec -t hrms_mongo mongodump --db hrms_db --out /data/db/backup-$(date +%Y%m%d)
```
Data backup akan tersimpan di dalam volume docker `mongo_data`.
