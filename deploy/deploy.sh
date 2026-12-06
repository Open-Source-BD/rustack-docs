#!/usr/bin/env bash
# Build the static site and upload it to a server prepared with deploy/ubuntu/setup-server.sh.
#
#   DEPLOY_HOST=deploy@1.2.3.4 ./deploy/deploy.sh        (or set them in .env)
#   SKIP_BUILD=1 ./deploy/deploy.sh                       # upload an existing out/
#   ./deploy/deploy.sh rollback                            # switch back to the previous release
set -euo pipefail
cd "$(dirname "$0")/.."

# Optional settings from .env (DEPLOY_HOST, DEPLOY_PATH).
if [[ -f .env ]]; then set -a; . ./.env; set +a; fi
: "${DEPLOY_HOST:?set DEPLOY_HOST, e.g. deploy@your-server}"
DEPLOY_PATH="${DEPLOY_PATH:-/var/www/rustack-docs}"

if [[ "${1:-}" == rollback ]]; then
  ssh "$DEPLOY_HOST" bash -s <<REMOTE
set -euo pipefail
cd '$DEPLOY_PATH'
current=\$(readlink out)
# Release names are timestamps, so a reverse name sort is newest first.
previous=\$(ls -1d releases/*/ | sed 's|/\$||' | sort -r | grep -A1 -x "\$current" | sed -n 2p)
[[ -n "\$previous" ]] || { echo "No previous release" >&2; exit 1; }
ln -sfn "\$previous" out.tmp && mv -Tf out.tmp out
echo "==> Rolled back: \$current -> \$previous"
REMOTE
  exit 0
fi

if [[ "${SKIP_BUILD:-}" != 1 ]]; then
  npm ci --no-audit --no-fund
  # .env may set NEXT_PUBLIC_SITE_URL (https://your-domain) to make the build indexable.
  npm run build
fi
[[ -f out/index.html ]] || { echo "out/ is missing: run npm run build" >&2; exit 1; }

# Upload to a fresh release dir, then switch atomically so visitors never see a half-copied site.
RELEASE="releases/$(date +%Y%m%d%H%M%S)"
echo "==> Uploading to $DEPLOY_HOST:$DEPLOY_PATH/$RELEASE"
ssh "$DEPLOY_HOST" "mkdir -p '$DEPLOY_PATH/releases'"
rsync -az --delete --link-dest="$DEPLOY_PATH/out/" out/ "$DEPLOY_HOST:$DEPLOY_PATH/$RELEASE/"
ssh "$DEPLOY_HOST" bash -s <<REMOTE
set -euo pipefail
cd '$DEPLOY_PATH'
# 'out' was a plain dir on first setup: keep it as the first release.
if [[ -d out && ! -L out ]]; then mv out releases/00000000000000-initial; fi
ln -sfn '$RELEASE' out.tmp && mv -Tf out.tmp out
# Keep the 5 newest releases.
ls -1d releases/*/ | sort -r | tail -n +6 | xargs -r rm -rf
REMOTE
echo "==> Deployed $RELEASE"
