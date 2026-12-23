#!/usr/bin/env bash
# The application as it was before our work, beside ours and on the same mock systems, to do the same things in both.
#   mock/original.sh            start (the first time with a copy of the agents, workflows and sources of ours)
#   mock/original.sh --reset    start with a new copy of ours; what was done in the original is lost
# Start mock/start.sh first. The original stands in a folder of its own next to this one (a git worktree). All that is
# added to it is the Claude Code model provider, so that both answer with the same model.
set -euo pipefail
cd "$(dirname "$0")"
ours=$(cd .. && pwd); dir=${ORIGINAL_DIR:-$ours-original} commit=${ORIGINAL_COMMIT:-77972980}
mock=${MOCK_PORT:-8465} port=${ORIGINAL_PORT:-7943} admin=${ORIGINAL_ADMIN_PORT:-8180} inbox=${ORIGINAL_INBOX_PORT:-8182}
reset=; case ${1:-} in "") ;; --reset) reset=1;; *) sed -n '2,6p' "$0"; exit 2;; esac
python=$ours/.venv/bin/python; [ -x "$python" ] || python=python3
up() { curl -s -o /dev/null --max-time 2 "http://localhost:$1/"; }
up "$mock" || { echo "The mock does not run. Start mock/start.sh first."; exit 1; }
for p in "$port" "$admin" "$inbox"; do ! up "$p" || { echo "Port $p is in use. Is the original running already?"; exit 1; }; done

[ -d "$dir" ] || git worktree add --detach "$dir" "$commit"
[ -f "$dir/agents/claude_cli.py" ] || git diff "$commit" HEAD -- :/agents | git -C "$dir" apply
[ ! -f "$ours/.env" ] || [ -e "$dir/.env" ] || ln -s "$ours/.env" "$dir/.env"
for ui in ui5-admin ui5-inbox; do
  [ -d "$dir/$ui/node_modules" ] || (cd "$dir/$ui" && npm ci --no-audit --no-fund)
  sed "s/127.0.0.1:7932/127.0.0.1:$port/" "$dir/$ui/ui5-local.yaml" > "$dir/$ui/ui5-original.yaml"
done

[ -z "$reset" ] || rm -f original.db original.db-*
[ -f original.db ] || "$python" -c "
import sqlite3
with sqlite3.connect('file:mock.db?mode=ro', uri=True) as a, sqlite3.connect('original.db') as b: a.backup(b)"

pids=(); trap 'kill "${pids[@]}" 2>/dev/null || true' EXIT INT TERM
export MOCK_URL="http://127.0.0.1:$mock" LOCAL_DESTINATIONS_FILE="$PWD/destinations.json" DATABASE_URL="sqlite+aiosqlite:///$PWD/original.db"
export HOST=127.0.0.1 PORT=$port PUBLIC_BASE_URL="http://127.0.0.1:$port" IDE_SEED=false
(cd "$dir" && exec "$python" app.py) & pids+=($!)
(cd "$dir/ui5-admin" && exec node_modules/.bin/ui5 serve --config ui5-original.yaml --port "$admin") & pids+=($!)
(cd "$dir/ui5-inbox" && exec node_modules/.bin/ui5 serve --config ui5-original.yaml --port "$inbox") & pids+=($!)
for p in "$port" "$admin" "$inbox"; do for _ in $(seq 120); do up "$p" && break; sleep 0.5; done; up "$p" || { echo "FAIL port $p did not come up"; exit 1; }; done
echo "Original: admin http://localhost:$admin/index.html  classic admin http://127.0.0.1:$port/admin  chat http://127.0.0.1:$port/chat  inbox http://localhost:$inbox/index.html"
wait
