#!/bin/sh
# Pull main and restart the dashboard if it changed. Run as root by djc27-deploy.timer every minute.
# The checkout in /opt/djc27 belongs to root; the app runs as `dashboard` with its venv and data in /var/lib/djc27.
set -eu

APP=/opt/djc27
cd "$APP"

git fetch --quiet origin main
[ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] && exit 0

echo "Deploying $(git rev-parse --short origin/main): $(git log -1 --format=%s origin/main)"
git reset --quiet --hard origin/main

# The unit files ship with the repo; pick up changes to them.
install -m 644 deploy/djc27-dashboard.service deploy/djc27-deploy.service deploy/djc27-deploy.timer /etc/systemd/system/
systemctl daemon-reload

runuser -u dashboard -- env HOME=/var/lib/djc27 \
  UV_PROJECT_ENVIRONMENT=/var/lib/djc27/venv UV_CACHE_DIR=/var/lib/djc27/uv-cache UV_PYTHON_INSTALL_DIR=/var/lib/djc27/python \
  /usr/local/bin/uv sync --frozen --no-dev --quiet

systemctl restart djc27-dashboard
echo "Deployed $(git rev-parse --short HEAD)"
