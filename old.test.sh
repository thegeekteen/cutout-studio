#!/bin/sh
# Runs the tests in a container. The two models are replaced by stand-ins, so this is quick.
set -e
cd "$(dirname "$0")"
docker build -q -f old.Dockerfile --target test -t cutout-studio:test . >/dev/null
docker run --rm --network none --memory 6g -e HOME=/tmp -v "$PWD/backend:/srv:ro" cutout-studio:test \
  python -m pytest -q -p no:cacheprovider "$@"
