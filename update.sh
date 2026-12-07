#!/usr/bin/env bash
set -e

echo "=========================================================="
echo "         HRMS Guru & Pegawai - Update Aplikasi            "
echo "=========================================================="

echo ">> 1. Mengambil kode terbaru dari GitHub..."
git config --global --add safe.directory "$(pwd)" 2>/dev/null || true
if ! GIT_TERMINAL_PROMPT=0 git pull origin main; then
  echo "   Pull via origin gagal, beralih ke HTTPS..."
  git remote set-url origin https://github.com/baksoholic/guru-manager-pro.git
  GIT_TERMINAL_PROMPT=0 git pull origin main
fi

echo ">> 2. Membangun ulang dan me-restart container..."
docker compose up -d --build

echo ">> 3. Membersihkan image lama yang tidak terpakai..."
docker image prune -f

echo ""
echo "=========================================================="
echo ">> Update selesai! Status container saat ini:"
docker compose ps
echo "=========================================================="
