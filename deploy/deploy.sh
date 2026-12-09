#!/usr/bin/env bash
# Vakeel Bhai: update the server to the latest code on GitHub main.
#   bash /var/www/vakeelbhai/deploy/deploy.sh          (as root or as deploy)
#   bash /var/www/vakeelbhai/deploy/deploy.sh --yes    (skip the confirmation; the safety scan still runs)
#
# Steps: fetch → show what changed → SAFETY SCAN → confirm → install → build website → reload API → health check.
#
# Why the safety scan: in Dec 2026 GitHub main was overwritten with a copy of a real commit that hid
# malware after long runs of whitespace (init files, `node init &&` in npm scripts, a script that
# downloaded code from a blockchain transaction). Anything like that stops the deploy before a single
# npm command runs. Review it by hand; never deploy around it.
set -euo pipefail

APP_DIR="/var/www/vakeelbhai"
APP_USER="deploy"
BRANCH="${DEPLOY_BRANCH:-main}"
HEALTH_URL="http://127.0.0.1:5000/api/health"
ASSUME_YES=0
[ "${1:-}" = "--yes" ] && ASSUME_YES=1

# The repo, node_modules and the pm2 process belong to the deploy user. Root has its own empty pm2
# list and git refuses a repo owned by someone else, so re-run as deploy.
if [ "$(id -un)" != "$APP_USER" ]; then
  echo "==> Re-running as $APP_USER"
  exec su - "$APP_USER" -c "bash $APP_DIR/deploy/deploy.sh ${1:-}"
fi

cd "$APP_DIR"
say() { printf '\n\033[1;33m== %s\033[0m\n' "$*"; }

say "[1/7] Checking the server"
[ -f backend/.env ] || { echo "backend/.env is missing (see deploy/README.md)"; exit 1; }
grep -q '^NODE_ENV=production' backend/.env || { echo "backend/.env must set NODE_ENV=production"; exit 1; }

say "[2/7] Fetching origin/$BRANCH"
git fetch --quiet origin "$BRANCH"
PREV="$(git rev-parse --short HEAD)"
NEXT="$(git rev-parse --short "origin/$BRANCH")"
if [ "$PREV" = "$NEXT" ]; then
  echo "Already at $NEXT. Rebuilding and reloading anyway."
else
  if ! git merge-base --is-ancestor HEAD "origin/$BRANCH"; then
    echo "WARNING: origin/$BRANCH was REWRITTEN (force-pushed): $PREV is not in its history."
    echo "That is exactly how the malware arrived last time. Check who pushed it and why before going on."
  fi
  echo "Incoming commits ($PREV → $NEXT):"
  git log --format='  %h  %an  %ad  %s' --date=short "HEAD..origin/$BRANCH" || true
  echo; git diff --stat "HEAD" "origin/$BRANCH" | tail -40
fi

say "[3/7] Safety scan of the incoming changes"
FOUND=0
flag() { FOUND=1; printf '  \033[1;31mSUSPICIOUS\033[0m %s\n' "$*"; }
ADDED="$(git diff --unified=0 --no-color HEAD "origin/$BRANCH" -- . ':(exclude)*package-lock.json' ':(exclude)*.svg' | grep -E '^\+[^+]' || true)"
# 1. Code hidden after a long run of spaces/tabs (pushed off the right edge of the editor)
echo "$ADDED" | grep -nE '[[:blank:]]{80,}[^[:blank:]]' | cut -c1-160 | while read -r l; do echo "  hidden-after-whitespace: $l"; done | grep . && flag "code after a long run of whitespace (see above)"
# 2. Extremely long added lines (packed payloads)
echo "$ADDED" | awk 'length > 3000 { print "  line of " length " chars: " substr($0, 1, 100) }' | grep . && flag "very long added line (packed code?)"
# 3. New npm lifecycle hooks or extra commands chained into npm scripts
git diff --unified=0 HEAD "origin/$BRANCH" -- '*package.json' ':(exclude)*/node_modules/*' | grep -E '^\+.*"(pre|post)?(install|prepare|dev|start|build|test)"[[:space:]]*:' | grep -E 'node [a-zA-Z./]*init|&&|;|\|' && flag "npm script changed to run something extra (above)"
git diff --unified=0 HEAD "origin/$BRANCH" -- '*package.json' | grep -E '^\+.*"(preinstall|postinstall|install|prepare)"[[:space:]]*:' && flag "new install hook in package.json"
# 4. New extension-less files or known payload names
git diff --name-only --diff-filter=A HEAD "origin/$BRANCH" | grep -E '(^|/)(init|service|session\.py)$' && flag "new file with a payload-like name (above)"
# 5. Remote-code loaders
echo "$ADDED" | grep -nE 'eth_getTransaction|eth_call|web3|ethers|bsc-dataseed|infura\.io|new Function\(|eval\(|child_process.*(curl|wget)|Buffer\.from\([^)]*base64[^)]*\)\.toString\(\)\)' | cut -c1-160 && flag "code that downloads or evaluates remote code (above)"
if [ "$FOUND" = 1 ]; then
  echo; echo "Deploy STOPPED. Nothing was installed or changed. Review the commits above on a safe machine."
  exit 2
fi
echo "  clean"

if [ "$ASSUME_YES" != 1 ] && [ "$PREV" != "$NEXT" ]; then
  read -r -p $'\nDeploy '"$NEXT"' to the live site? Type yes: ' ANSWER
  [ "$ANSWER" = "yes" ] || { echo "Cancelled. Nothing changed."; exit 1; }
fi

say "[4/7] Switching the code to $NEXT"
git reset --hard "origin/$BRANCH"

say "[5/7] API dependencies"
(cd backend && npm ci --omit=dev --no-audit --no-fund)

say "[6/7] Building the website and admin panel"
(cd frontend && npm ci --no-audit --no-fund && npm run build)

say "[7/7] Reloading the API and checking health"
if pm2 describe vakeelbhai-api >/dev/null 2>&1; then
  pm2 reload deploy/ecosystem.config.cjs --update-env
else
  pm2 start deploy/ecosystem.config.cjs
fi
pm2 save >/dev/null
for i in $(seq 1 20); do
  if curl -fsS "$HEALTH_URL" 2>/dev/null | grep -q '"db":"up"'; then
    echo "OK: $NEXT is live (was $PREV). $(date)"
    pm2 status vakeelbhai-api
    exit 0
  fi
  sleep 2
done
echo "The API did not come up healthy. Logs: pm2 logs vakeelbhai-api --lines 80"
echo "To go back: cd $APP_DIR && git reset --hard $PREV && (cd frontend && npm run build) && pm2 reload deploy/ecosystem.config.cjs"
exit 1
