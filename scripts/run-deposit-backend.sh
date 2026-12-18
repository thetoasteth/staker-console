#!/bin/sh
set -eu
set -f

network="${NETWORK_NAME:-mainnet}"
bin="${DEPOSIT_BACKEND_BIN:-/deposit-backend}"

case "$network" in
  mainnet)
    raw_urls="${MAINNET_BEACON_URL:-}"
    external_url="${VITE_MAINNET_API_URL:-${MAINNET_API_URL:-}}"
    api_key="${MAINNET_BEACON_API_KEY:-}"
    ;;
  hoodi)
    raw_urls="${HOODI_BEACON_URL:-}"
    external_url="${VITE_HOODI_API_URL:-${HOODI_API_URL:-}}"
    api_key="${HOODI_BEACON_API_KEY:-}"
    ;;
  *)
    echo "[deposit-backend] unsupported NETWORK_NAME: ${network}" >&2
    exit 1
    ;;
esac

idle() {
  sleep_pid=""
  trap 'if [ -n "$sleep_pid" ]; then kill "$sleep_pid" 2>/dev/null || true; fi; exit 0' TERM INT
  sleep 3600 </dev/null >/dev/null 2>&1 &
  sleep_pid=$!
  echo "[deposit-backend:${network}] idle ($1)"
  while :; do
    wait "$sleep_pid" 2>/dev/null || true
    sleep 3600 </dev/null >/dev/null 2>&1 &
    sleep_pid=$!
  done
}

# Match the console's HTTP(S) URL handling without sending secrets to an
# external parser in command arguments. Preserve case in credentials and paths.
normalize_urls() {
  LC_ALL=C awk '
    {
      sub(/^[[:space:]]+/, "")
      sub(/[[:space:]]+$/, "")
      if ($0 ~ /[[:space:]]/ || !match(tolower($0), /^https?:\/\//)) next
      scheme = tolower(substr($0, 1, RLENGTH))
      rest = substr($0, RLENGTH + 1)
      authority = rest
      sub(/[\/?#].*$/, "", authority)
      path = substr(rest, length(authority) + 1)
      if (path == "/") path = ""
      auth = ""
      if (match(authority, /^.*@/)) {
        auth = substr(authority, 1, RLENGTH)
        authority = substr(authority, RLENGTH + 1)
      }
      host = tolower(authority)
      if (host !~ /^([a-z0-9._-]+|\[[0-9a-f:.]+\])(:[0-9]+)?$/) next
      if (match(host, /:[0-9]+$/)) {
        port = substr(host, RSTART + 1) + 0
        if (port > 65535) next
        host = substr(host, 1, RSTART - 1)
        if (!(scheme == "http://" && port == 80 || scheme == "https://" && port == 443))
          host = host ":" port
      }
      url = scheme auth host path
      if (!seen[url]++) print url
    }
  '
}

if [ -n "$(printf '%s\n' "$external_url" | normalize_urls)" ]; then
  idle "external API override configured"
fi

set -- -host 0.0.0.0 -port "${DEPOSIT_BACKEND_PORT:-8080}" -log-level info
count=0
urls=$(printf '%s\n' "$raw_urls" | tr ',[:space:]' '\n' | normalize_urls)
for url in $urls; do
  set -- "$@" -beacon-url "$url"
  count=$((count + 1))
done

if [ "$count" -eq 0 ]; then
  idle "no beacon URL configured"
fi

if [ -n "$api_key" ]; then
  set -- "$@" -api-key "$api_key"
fi

if [ -n "${DEPOSIT_BACKEND_REFRESH_SLOTS:-}" ]; then
  case "$DEPOSIT_BACKEND_REFRESH_SLOTS" in
    *[!0-9]*|""|0) ;;
    *) set -- "$@" -refreshInterval "$DEPOSIT_BACKEND_REFRESH_SLOTS" ;;
  esac
fi

# Keep the real process exit status and forward signals while filtering both
# output streams. /dev/shm is writable even with a read-only container root.
filter_logs() {
  while IFS= read -r line || [ -n "$line" ]; do
    if [ -n "$api_key" ] && [ "${line#*"$api_key"}" != "$line" ]; then
      line="[redacted API key]"
    fi
    case "$line" in
      *://*) line=$(printf '%s\n' "$line" | sed -E 's|[Hh][Tt][Tt][Pp][Ss]?://[^[:space:]"]+|[redacted endpoint]|g') ;;
    esac
    printf '[deposit-backend:%s] %s\n' "$network" "$line"
  done
}

tmp="${TMPDIR:-/tmp}"
if [ -d /dev/shm ] && [ -w /dev/shm ]; then tmp=/dev/shm; fi
dir=$(mktemp -d "$tmp/deposit-backend.XXXXXXXX")
trap 'rm -f "$dir/log"; rmdir "$dir"' EXIT
mkfifo "$dir/log"
filter_logs <"$dir/log" &
logger_pid=$!

echo "[deposit-backend:${network}] starting with ${count} beacon endpoint(s)"
"$bin" "$@" >"$dir/log" 2>&1 &
backend_pid=$!
shutdown() {
  trap '' TERM INT
  kill -TERM "$backend_pid" 2>/dev/null || true
  wait "$backend_pid" || true
  wait "$logger_pid" || true
  exit 0
}
trap shutdown TERM INT
status=0
wait "$backend_pid" || status=$?
wait "$logger_pid"
if [ "$status" -eq 137 ]; then
  echo "[deposit-backend:${network}] exit 137 (possible SIGKILL). Check memory limits and OOM events." >&2
  if [ -r /sys/fs/cgroup/memory.events ]; then
    awk '$1 == "oom_kill" { print "Container OOM kills:", $2 }' /sys/fs/cgroup/memory.events >&2
  fi
elif [ "$status" -ne 0 ]; then
  echo "[deposit-backend:${network}] exited with status $status" >&2
fi
exit "$status"
