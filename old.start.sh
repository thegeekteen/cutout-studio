#!/bin/sh
# ./old.start.sh          start (builds the first time)
# ./old.start.sh cpu      start without the graphics card
# ./old.start.sh stop     stop; pictures and edits are kept in data/
set -e
cd "$(dirname "$0")"
port=${CUTOUT_PORT:-8700}
CUTOUT_USER="$(id -u):$(id -g)"
export CUTOUT_USER

if [ "$1" = stop ]; then
  exec docker compose -f old.compose.yaml down
fi

files="-f old.compose.yaml"
if [ "$1" != cpu ] && [ -e /dev/dxg ] && [ -e /usr/lib/wsl/lib/libdxcore.so ]; then
  files="$files -f old.compose.gpu.yaml"
fi

mkdir -p data/home
# shellcheck disable=SC2086
docker compose $files up -d --build

printf 'Starting'
i=0
until curl -fs "http://localhost:$port/api/health" >/dev/null 2>&1; do
  i=$((i + 1))
  if [ $i -gt 60 ]; then
    echo; echo "It did not start. This is what it said:"
    docker compose -f old.compose.yaml logs --tail 30
    exit 1
  fi
  printf .; sleep 1
done
echo; echo "Cutout Studio: http://localhost:$port"
