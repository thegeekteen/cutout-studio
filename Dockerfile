# The app as static files. Needs no graphics card, neither to build nor to run: the browser does the work.

# ---------- the models, from the published weights ----------
FROM python:3.12-slim AS weights
ADD --checksum=sha256:8dc7edb9ac80ccdc30c3a5dca6616509367f05fbc184ad95b731f05bece96292 \
    https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesr-general-x4v3.pth /pth/
ADD --checksum=sha256:4fa0d38905f75ac06eb49a7951b426670021be3018265fd191d2125df9d682f1 \
    https://github.com/xinntao/Real-ESRGAN/releases/download/v0.1.0/RealESRGAN_x4plus.pth /pth/
ADD --checksum=sha256:11341a6a1c12646627e8d28da025bfec8aad027929d377cbe8fd4759636cc77c \
    https://github.com/ZhengPeng7/BiRefNet/releases/download/v1/BiRefNet-general-epoch_244.pth /pth/
ADD --checksum=sha256:6a1e050c6ec2697e5ed268455df544782b023acf8643ab771250979094875ab1 \
    https://github.com/ZhengPeng7/BiRefNet/releases/download/v1/BiRefNet-general-bb_swin_v1_tiny-epoch_232.pth /pth/
RUN pip install --no-cache-dir torch==2.15.0 torchvision==0.29.2 --index-url https://download.pytorch.org/whl/cpu
COPY tools/models/requirements.txt /w/
RUN pip install --no-cache-dir -r /w/requirements.txt && pip install --no-cache-dir --no-deps spandrel==0.4.2
COPY tools/models/export.py tools/models/birefnet.py /w/
RUN cd /w && python export.py /pth /models

FROM node:24-alpine AS node
WORKDIR /web
ENV NUXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-fund --no-audit

FROM node AS packed
COPY tools/pack-models.mjs /
COPY --from=weights /models /raw
RUN node /pack-models.mjs /models /raw/* node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm

# ---------- the page ----------
FROM node AS source
COPY nuxt.config.ts tsconfig.json vitest.config.ts ./
COPY modules modules
COPY public public
COPY bench bench
COPY test test
COPY app app

FROM source AS test
CMD ["npx", "vitest", "run"]

FROM source AS page
RUN npm run build

# ---------- everything a web host needs, as a folder: docker build --target site -o site . ----------
FROM scratch AS site
COPY --from=page /web/.output/public /
COPY --from=packed /models /models

FROM nginxinc/nginx-unprivileged:alpine-slim AS app
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=packed /models /site/models
COPY --from=page /web/.output/public /site
