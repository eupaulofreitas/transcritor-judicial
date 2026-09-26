# Multi-stage build for Cloud Run Job worker
# Stage 1: Build worker bundle
FROM node:24-bookworm-slim AS builder

WORKDIR /app

# Install all dependencies (including devDependencies required for bundling)
COPY package*.json ./
RUN npm ci

# Copy source code and TypeScript config
COPY tsconfig.json ./
COPY src ./src

# Bundle worker into dist/worker/job.js
RUN npm run build:worker

# Stage 2: Production runtime image for Cloud Run Jobs
FROM node:24-bookworm-slim AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV FFMPEG_PATH=/usr/bin/ffmpeg
ENV FFPROBE_PATH=/usr/bin/ffprobe

# Install system FFmpeg and CA certificates from Debian repositories
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Install production dependencies only
COPY package*.json ./
RUN npm ci --omit=dev

# Copy compiled job bundle from builder
COPY --from=builder /app/dist/worker/job.js ./dist/worker/job.js

# Create temporary directories for audio processing with permissions for non-root user 'node'
RUN mkdir -p /tmp/transcritor-media-temp /tmp/transcritor-media-chunks \
  && chown -R node:node /app /tmp/transcritor-media-temp /tmp/transcritor-media-chunks

USER node

# Cloud Run Job Entrypoint: runs the worker job batch task and exits
ENTRYPOINT ["node", "dist/worker/job.js"]
