#!/usr/bin/env bash
set -e

echo "=========================================================="
echo "         HRMS Guru & Pegawai - Update Aplikasi            "
echo "=========================================================="

echo ">> 1. Mengambil kode terbaru dari GitHub..."
git pull origin main

echo ">> 2. Membangun ulang dan me-restart container..."
docker compose up -d --build

echo ">> 3. Membersihkan image lama yang tidak terpakai..."
docker image prune -f

echo ""
echo "=========================================================="
echo ">> Update selesai! Status container saat ini:"
docker compose ps
echo "=========================================================="
