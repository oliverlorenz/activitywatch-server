# syntax=docker/dockerfile:1

FROM node:26-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
# The token is only needed for private @oliverlorenz packages and never ends up in a layer.
RUN --mount=type=secret,id=npmtoken \
    NPM_CONFIG_USERCONFIG=/tmp/npmrc sh -c '\
      echo "//npm.pkg.github.com/:_authToken=$(cat /run/secrets/npmtoken 2>/dev/null)" > /tmp/npmrc && \
      npm ci --ignore-scripts && rm /tmp/npmrc'
COPY tsconfig.json ./
COPY src/ ./src/
RUN npm run build && npm prune --omit=dev --ignore-scripts

# No shell, no package manager; runs as uid 65532. Nothing writes to the file system,
# so run it with --read-only (see compose.yaml).
FROM gcr.io/distroless/nodejs26-debian13:nonroot@sha256:1999add58ac3e8267655ac284abb7a518edd4bc39c2d41fa77beb50844421661
ARG APP_VERSION=dev
ENV NODE_ENV=production APP_VERSION=$APP_VERSION
WORKDIR /app
# Owned by root, so the process cannot modify its own code.
COPY package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
USER 65532:65532
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["/nodejs/bin/node", "dist/healthcheck.js"]
CMD ["dist/index.js"]
