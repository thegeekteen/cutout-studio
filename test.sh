#!/bin/sh
# Runs the tests in a container. The models are replaced by stand-ins.
set -e
cd "$(dirname "$0")"
docker build -q --target test -t cutout-studio:web-test . >/dev/null
docker run --rm --network none --memory 6g cutout-studio:web-test npx vitest run "$@"
