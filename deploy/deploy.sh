#!/usr/bin/env bash
# One-command deploy for SheDrive on a fresh Ubuntu VPS.
#
# Usage (from the repo root on the server):
#   sudo bash deploy/deploy.sh
#   sudo bash deploy/deploy.sh yourdomain.com
#
# It installs Docker + Caddy, creates .env with a random JWT secret,
# configures HTTPS for the domain, opens the firewall and starts the stack.
set -euo pipefail

DOMAIN="${1:-${DOMAIN:-abdulsamad.shop}}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [ "$(id -u)" -ne 0 ]; then
  echo "Please run with sudo: sudo bash deploy/deploy.sh ${DOMAIN}" >&2
  exit 1
fi

echo "==> Deploying SheDrive for ${DOMAIN} from ${ROOT}"

# --- 1. Docker + Compose plugin (official repo, gives a recent Compose) ------
if ! command -v docker >/dev/null 2>&1; then
  echo "==> Installing Docker..."
  apt-get update
  apt-get install -y ca-certificates curl gnupg
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  . /etc/os-release
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
fi

# --- 2. Caddy (automatic HTTPS) ---------------------------------------------
if ! command -v caddy >/dev/null 2>&1; then
  echo "==> Installing Caddy..."
  apt-get install -y debian-keyring debian-archive-keyring apt-transport-https
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
    | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
    > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update
  apt-get install -y caddy
fi

# --- 3. .env with a generated secret ---------------------------------------
if [ ! -f .env ]; then
  cp .env.example .env
  if command -v openssl >/dev/null 2>&1; then
    SECRET="$(openssl rand -hex 32)"
  else
    SECRET="$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
  fi
  sed -i "s|^JWT_SECRET=.*|JWT_SECRET=${SECRET}|" .env
  sed -i "s|abdulsamad.shop|${DOMAIN}|g" .env
  sed -i "s|^CORS_ORIGINS=.*|CORS_ORIGINS=https://${DOMAIN},https://www.${DOMAIN}|" .env
  echo "==> Created .env with a random JWT_SECRET."
  echo "    >>> Edit ${ROOT}/.env to set SMTP, MANUAL_TRANSFER_ACCOUNT_NUMBER and passwords."
  echo "    >>> Then run this script again to apply them."
fi

# --- 4. Caddy reverse proxy -------------------------------------------------
sed "s|abdulsamad.shop|${DOMAIN}|g" deploy/Caddyfile > /etc/caddy/Caddyfile
systemctl enable caddy >/dev/null 2>&1 || true
systemctl reload caddy >/dev/null 2>&1 || systemctl restart caddy

# --- 5. Firewall: only SSH + HTTP(S) ----------------------------------------
if command -v ufw >/dev/null 2>&1; then
  ufw allow OpenSSH >/dev/null 2>&1 || true
  ufw allow 80,443/tcp >/dev/null 2>&1 || true
  ufw --force enable >/dev/null 2>&1 || true
fi

# --- 6. Build and start -----------------------------------------------------
echo "==> Building and starting containers (first build downloads models)..."
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build

# --- 7. Status --------------------------------------------------------------
echo "==> Container status:"
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps
echo
echo "Done. Once DNS for ${DOMAIN} points at this server, open https://${DOMAIN}"
echo "Logs: sudo docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f"
