# SPDX-License-Identifier: MPL-2.0
#
# One image for both the web app and the worker; docker-compose.yml picks the command.
FROM node:24-bookworm-slim

WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# Install dependencies first, so this layer is cached when only source code changes.
# Install scripts are skipped: better-sqlite3 ships prebuilt binaries, and the build tools
# a source build needs are not in this image.
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY packages/worker/package.json packages/worker/
COPY apps/web/package.json apps/web/
RUN npm ci --ignore-scripts

COPY . .
RUN npm run build -w @tend/web

ENV NODE_ENV=production \
    TEND_DATA_DIR=/data \
    TEND_LOCAL_REPO_DIR=/app/demo-app \
    PORT=3000

# Run as the image's unprivileged "node" user. The data folder belongs to it, so a new Docker
# volume mounted there does too. A volume created by an older image belongs to root; see
# docs/OPERATIONS.md for the one-line fix.
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 3000
CMD ["npm", "run", "start", "-w", "@tend/web"]
