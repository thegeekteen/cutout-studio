#!/bin/sh
# ./start.sh          start (the first time it builds, which takes some minutes)
# ./start.sh stop     stop
#
# Pictures and projects are in the browser, not here. They belong to the address: another port is
# another, empty Cutout Studio.
set -e
cd "$(dirname "$0")"
port=${CUTOUT_PORT:-8701}

if [ "$1" = stop ]; then
  exec docker compose down
fi

docker compose up -d --build --wait
echo "Cutout Studio: http://localhost:$port"
