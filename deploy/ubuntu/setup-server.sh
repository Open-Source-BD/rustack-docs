#!/usr/bin/env bash
# One-time server setup for Ubuntu 24.04: Nginx + site config + (optional) Let's Encrypt.
#
#   sudo bash deploy/ubuntu/setup-server.sh docs.example.com you@example.com
#
# Afterwards publish the site from your machine or CI with `make deploy`
# (or copy out/ to /var/www/rustack-docs/out yourself).
set -euo pipefail

DOMAIN="${1:?usage: setup-server.sh <domain> [letsencrypt-email]}"
EMAIL="${2:-}"
ROOT="${SITE_ROOT:-/var/www/rustack-docs/out}"
DEPLOY_USER="${DEPLOY_USER:-${SUDO_USER:-$USER}}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"   # deploy/

[[ $EUID -eq 0 ]] || { echo "Run with sudo." >&2; exit 1; }

echo "==> Installing nginx (and certbot if an email was given)"
apt-get update -y
apt-get install -y nginx rsync
[[ -n "$EMAIL" ]] && apt-get install -y certbot python3-certbot-nginx

echo "==> Web root $ROOT (owned by $DEPLOY_USER so deploys need no sudo)"
mkdir -p "$ROOT"
chown -R "$DEPLOY_USER":www-data "$(dirname "$ROOT")"
chmod -R 755 "$(dirname "$ROOT")"
[[ -f "$ROOT/index.html" ]] || echo "<p>Rustack Docs: run <code>make deploy</code> to publish.</p>" > "$ROOT/index.html"

echo "==> Nginx site for $DOMAIN"
install -m 644 "$HERE/nginx/locations.conf" /etc/nginx/snippets/rustack-docs-locations.conf
sed -e "s|__DOMAIN__|$DOMAIN|g" -e "s|__ROOT__|$ROOT|g" "$HERE/nginx/rustack-docs.conf" \
  > /etc/nginx/sites-available/rustack-docs.conf
ln -sf /etc/nginx/sites-available/rustack-docs.conf /etc/nginx/sites-enabled/rustack-docs.conf
nginx -t
systemctl enable --now nginx
systemctl reload nginx

if [[ -n "$EMAIL" ]]; then
  echo "==> HTTPS certificate (DNS for $DOMAIN must already point here)"
  certbot --nginx -d "$DOMAIN" -m "$EMAIL" --agree-tos --redirect --non-interactive
fi

echo "Done: http${EMAIL:+s}://$DOMAIN  (web root: $ROOT)"
