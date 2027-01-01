#!/usr/bin/env bash
# The application beside a mock of the systems it talks to. Your own database and port 7932 stay untouched.
#   mock/start.sh            start (loads the examples the first time)
#   mock/start.sh --reset    start with a new database and new examples
#   mock/start.sh --fake     answers from a scripted model instead of a real one
#   mock/start.sh --only     the mock systems alone
set -euo pipefail
cd "$(dirname "$0")"
port=${MOCK_PORT:-8465} app_port=${MOCK_APP_PORT:-7942} model_port=${MOCK_MODEL_PORT:-8466}
reset= fake= only=
for a in "$@"; do case $a in --reset) reset=1;; --fake) fake=1;; --only) only=1;; *) sed -n '2,7p' "$0"; exit 2;; esac; done
python=../.venv/bin/python; [ -x "$python" ] || python=python3
free() { ! curl -s -o /dev/null --max-time 2 "http://127.0.0.1:$1/"; }
for p in "$port" $([ -n "$only" ] || echo "$app_port") $([ -z "$fake" ] || echo "$model_port"); do free "$p" || { echo "Port $p is in use. Is the mock running already?"; exit 1; }; done
[ -d node_modules ] || npm ci --no-audit --no-fund

pids=(); trap 'kill "${pids[@]}" 2>/dev/null || true' EXIT INT TERM
wait_for() { for _ in $(seq 120); do curl -s -o /dev/null "$1" && return; sleep 0.5; done; echo "$1 did not come up"; exit 1; }
PORT=$port node_modules/.bin/cds-serve & pids+=($!)
wait_for "http://127.0.0.1:$port/control/faults"
echo "Mock systems: http://127.0.0.1:$port (user mock, password mock)"
if [ -n "$only" ]; then wait; fi

[ -z "$reset" ] || rm -f mock.db mock.db-*
new=; [ -f mock.db ] || new=1
if [ -n "$fake" ]; then
  "$python" fake_model.py "$model_port" & pids+=($!)
  export MODEL_PROVIDER= OPENAI_BASE_URL="http://127.0.0.1:$model_port/v1" OPENAI_API_KEY=mock OPENAI_MODELS=mock-model DEFAULT_MODEL=openai:mock-model
fi
export MOCK_URL="http://127.0.0.1:$port" LOCAL_DESTINATIONS_FILE="$PWD/destinations.json" DATABASE_URL="sqlite+aiosqlite:///$PWD/mock.db"
export HOST=127.0.0.1 PORT=$app_port PUBLIC_BASE_URL="http://127.0.0.1:$app_port" IDE_SEED=false
(cd .. && exec "mock/$python" app.py) & pids+=($!)
wait_for "http://127.0.0.1:$app_port/admin/api/agents"
[ -z "$new" ] || "$python" load.py "http://127.0.0.1:$app_port" --replace || { rm -f mock.db mock.db-*; exit 1; }
echo "Agent console: http://127.0.0.1:$app_port/console/    Chat: http://127.0.0.1:$app_port/workspace/"
wait
