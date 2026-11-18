#!/usr/bin/env bash
set -e

echo "=========================================================="
echo "      HRMS Guru & Pegawai - Ubuntu Deployment Setup       "
echo "=========================================================="

# 1. Pastikan Docker & Docker Compose terinstall
if ! command -v docker &> /dev/null; then
    echo ">> Menginstall Docker..."
    sudo apt-get update
    sudo apt-get install -y ca-certificates curl gnupg lsb-release
    sudo mkdir -p /etc/apt/keyrings
    curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
    echo \
      "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu \
      $(lsb_release -cs) stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
    sudo apt-get update
    sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
    sudo usermod -aG docker $USER
    echo ">> Docker berhasil diinstall."
else
    echo ">> Docker sudah terinstall."
fi

# 2. Siapkan file .env jika belum ada
if [ ! -f .env ]; then
    echo ">> Menyiapkan file .env..."
    if [ -f .env.example ]; then
        cp .env.example .env
    else
        cat << 'EOF' > .env
PORT=80
DB_NAME=hrms_db
MONGO_URL=mongodb://mongodb:27017
APP_NAME=hrms-guru-pegawai
STORAGE_MODE=local
ADMIN_EMAIL=admin@hrms.local
ADMIN_PASSWORD=Admin@123
ADMIN_NAME=Administrator
DEMO_PASSWORD=Demo#Hrms2026
COOKIE_SECURE=true
EOF
    fi
    echo ">> File .env berhasil dibuat."
fi

# 3. Build & Jalankan Container
echo ">> Menjalankan aplikasi dengan Docker Compose..."
docker compose down || true
docker compose up -d --build

echo ""
echo "=========================================================="
echo ">> Aplikasi HRMS berhasil dijalankan!"
echo ">> Status Container:"
docker compose ps
echo ""
echo ">> Kredensial Super Admin awal:"
echo "   Email    : admin@hrms.local (atau sesuai .env)"
echo "   Password : Admin@123 (atau sesuai .env)"
echo ""
echo ">> Untuk menghubungkan ke Cloudflare Tunnel:"
echo "   Arahkan Public Hostname Tunnel Anda ke: http://localhost:80"
echo "=========================================================="
