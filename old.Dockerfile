# One file, two flavours: --build-arg FLAVOUR=cpu (default) or gpu
ARG FLAVOUR=cpu

FROM node:24-alpine AS page
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-fund --no-audit
COPY frontend .
RUN npm run build

FROM python:3.12-slim AS cpu-base
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir torch==2.15.0 torchvision==0.29.2 --index-url https://download.pytorch.org/whl/cpu

# AMD GPU inside WSL. librocdxg lets ROCm talk to the Windows driver through /dev/dxg.
FROM rocm/pytorch:rocm7.2.1_ubuntu24.04_py3.12_pytorch_release_2.9.1 AS gpu-base
USER root
ADD https://github.com/ROCm/librocdxg/releases/download/v1.2.0/rocdxg-roct_1.2.0_amd64.deb /tmp/rocdxg.deb
RUN dpkg -i /tmp/rocdxg.deb && rm /tmp/rocdxg.deb
# without MIOPEN_FIND_MODE=FAST convolutions fail
ENV HSA_ENABLE_DXG_DETECTION=1 MIOPEN_FIND_MODE=FAST CUTOUT_DEVICE=gpu

FROM ${FLAVOUR}-base AS deps
COPY backend/requirements.txt /tmp/requirements.txt
# spandrel asks for its own torch; --no-deps keeps the one from the base image
RUN pip install --no-cache-dir -r /tmp/requirements.txt && pip install --no-cache-dir --no-deps spandrel==0.4.2
# pymatting compiles itself on first use, which takes up to a minute: do that now
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 NUMBA_CACHE_DIR=/opt/numba
RUN python3 -c "import numpy as np; from pymatting import estimate_foreground_ml as f; f(np.random.rand(64, 64, 3), np.random.rand(64, 64))" \
    && chmod -R a+rwX /opt/numba
ENV HOME=/data/home
WORKDIR /srv

FROM deps AS test
COPY backend/requirements-dev.txt /tmp/requirements-dev.txt
RUN pip install --no-cache-dir -r /tmp/requirements-dev.txt

FROM deps AS app
COPY backend/app ./app
COPY --from=page /web/dist ./page
CMD ["python3", "-m", "app"]
