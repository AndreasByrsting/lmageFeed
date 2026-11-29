# ---------- 1. frontend ----------
FROM node:22-alpine AS web
WORKDIR /app/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
# vite writes to ../server/internal/web/dist
RUN npm run build

# ---------- 2. backend ----------
FROM golang:1.26-alpine AS build
WORKDIR /app/server
RUN apk add --no-cache git ca-certificates
COPY server/go.mod server/go.sum ./
RUN go mod download
COPY server/ ./
COPY --from=web /app/server/internal/web/dist ./internal/web/dist
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/imagefeed ./cmd/server

# ---------- 3. runtime ----------
FROM alpine:3.21

# Build metadata (fed by CI, harmless when absent).
ARG VERSION=dev
ARG COMMIT=unknown
ARG BUILD_TIME=
LABEL org.opencontainers.image.title="Image Feed" \
      org.opencontainers.image.description="Self-hosted image/video feed with async SQLite indexing" \
      org.opencontainers.image.source="https://github.com/AndreasByrsting/lmageFeed" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.revision="${COMMIT}" \
      org.opencontainers.image.created="${BUILD_TIME}"

# Set WITH_FFMPEG=1 to enable real video posters (adds ~120MB).
ARG WITH_FFMPEG=0
RUN apk add --no-cache ca-certificates tzdata \
    && if [ "$WITH_FFMPEG" = "1" ]; then apk add --no-cache ffmpeg; fi

COPY --from=build /out/imagefeed /usr/local/bin/imagefeed

ENV PORT=8080 \
    MEDIA_ROOT=/media \
    DATA_DIR=/data \
    ADMIN_PASSWORD=123456 \
    PRELOAD_COUNT=3

RUN mkdir -p /data
VOLUME ["/data"]
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=4s --start-period=15s \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/index-status" >/dev/null 2>&1 || exit 1

ENTRYPOINT ["/usr/local/bin/imagefeed"]
