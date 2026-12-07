#!/usr/bin/env bash
set -e

echo "=========================================================="
echo "         HRMS Guru & Pegawai - Update Aplikasi            "
echo "=========================================================="

echo ">> 1. Mengambil kode terbaru dari GitHub..."
git config --global --add safe.directory "$(pwd)" 2>/dev/null || true
PULL_OK=0
if git pull origin main; then
  PULL_OK=1
else
  OWNER_HOME="$(dirname "$(pwd)")"
  for key in "$OWNER_HOME/.ssh/id_ed25519" "$OWNER_HOME/.ssh/id_rsa"; do
    if [ -f "$key" ]; then
      echo "   Mencoba pull dengan SSH key $key..."
      if GIT_SSH_COMMAND="ssh -i $key -o IdentitiesOnly=yes" git pull origin main; then
        PULL_OK=1
        break
      fi
    fi
  done
fi
if [ "$PULL_OK" -ne 1 ]; then
  echo "ERROR: Gagal git pull. Pastikan SSH Deploy Key / PAT GitHub sudah terpasang."
  exit 1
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
