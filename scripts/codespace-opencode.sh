#!/usr/bin/env bash
# Starts the OpenCode web interface inside a GitHub Codespace (port 4096) and opens a session on
# this project. Everything runs in the visitor's own Codespace; nothing touches the repository owner.
set -euo pipefail

PORT="${OPENCODE_PORT:-4096}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export PATH="$HOME/.opencode/bin:$PATH"

if ! command -v opencode >/dev/null 2>&1; then
  echo "OpenCode is not installed yet; installing…"
  curl -fsSL https://opencode.ai/v2/install | bash -s -- --no-modify-path
fi

# A random password per Codespace (the forwarded port is also private to its owner by default).
PASS_FILE="$HOME/.opencode-codespace-password"
if [ ! -s "$PASS_FILE" ]; then
  # (tr gets SIGPIPE when head stops reading; that is expected, so don't let pipefail abort)
  { LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 20 >"$PASS_FILE"; } || true
  chmod 600 "$PASS_FILE"
fi
OPENCODE_PASSWORD="$(cat "$PASS_FILE")"
export OPENCODE_PASSWORD

if ! curl -fs -o /dev/null -u "opencode:$OPENCODE_PASSWORD" "http://127.0.0.1:$PORT/api/info"; then
  (cd "$ROOT" && nohup opencode serve --hostname 127.0.0.1 --port "$PORT" >"$HOME/.opencode-serve.log" 2>&1 &)
  for _ in $(seq 1 60); do
    curl -fs -o /dev/null -u "opencode:$OPENCODE_PASSWORD" "http://127.0.0.1:$PORT/api/info" && break
    sleep 1
  done
fi

# One ready-made session on this project, so the visitor lands on it after signing in.
curl -fs -o /dev/null -u "opencode:$OPENCODE_PASSWORD" -X POST "http://127.0.0.1:$PORT/api/session" \
  -H 'content-type: application/json' \
  -d "{\"id\":\"ses_opencodefootballplayground\",\"title\":\"Open Code Football\",\"location\":{\"directory\":\"$ROOT\"}}" || true

if [ -n "${CODESPACE_NAME:-}" ] && [ -n "${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-}" ]; then
  URL="https://${CODESPACE_NAME}-${PORT}.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}"
else
  URL="http://127.0.0.1:$PORT"
fi

cat <<EOF

  ┌──────────────────────────────────────────────────────────────┐
    OpenCode is running:  $URL
    Click "Use password" and paste:  $OPENCODE_PASSWORD
    Then open the "Open Code Football" session and ask anything,
    e.g. "make the RIVALS team green and black" or "run the game".
    The game itself is on port 8080 (Ports tab → globe icon).
  └──────────────────────────────────────────────────────────────┘

EOF
