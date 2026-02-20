# =============================================================================
# Stage 1: deps — Install all workspace dependencies
# =============================================================================
FROM node:22-alpine AS deps

WORKDIR /app

# Copy root package manifests
COPY package.json package-lock.json ./

# Copy workspace package manifests
COPY server/package.json server/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/packer-app/package.json packages/packer-app/package.json
COPY packages/supervisor-app/package.json packages/supervisor-app/package.json

# Install all dependencies (including devDependencies for build stage)
RUN --mount=type=cache,target=/root/.npm \
    npm ci --include=dev

# =============================================================================
# Stage 2: builder — Build frontend applications
# =============================================================================
FROM deps AS builder

WORKDIR /app

# Copy all source code
COPY . .

# Build-time arguments for frontend configuration
ARG VITE_API_URL=""

# Build shared library first (if build script exists)
RUN npm run build:shared --if-present

# Build packer-app (outputs to packages/packer-app/dist)
RUN npm run build:packer

# Build supervisor-app (outputs to packages/supervisor-app/dist)
RUN npm run build:supervisor

# =============================================================================
# Stage 3: production — Final runtime image
# =============================================================================
FROM node:22-alpine AS production

# OCI standard labels
LABEL org.opencontainers.image.title="is-packer" \
      org.opencontainers.image.description="IS-Packer warehouse packing management system" \
      org.opencontainers.image.vendor="IS-Packer" \
      org.opencontainers.image.source="https://github.com/is-packer/is-packer-poc-prod" \
      org.opencontainers.image.licenses="MIT"

# Install nginx and supervisord
RUN apk add --no-cache nginx supervisor

# Create non-root user and group
RUN addgroup -S packer && adduser -S packer -G packer

# Create required directories with proper ownership
RUN mkdir -p /var/log/supervisor \
    /var/log/nginx \
    /var/lib/nginx \
    /var/lib/nginx/tmp \
    /run/nginx \
    /tmp/nginx \
    /usr/share/nginx/html \
    /usr/share/nginx/html/supervisor \
    && chown -R packer:packer /var/log/supervisor \
    /var/log/nginx \
    /var/lib/nginx \
    /run/nginx \
    /tmp/nginx \
    /usr/share/nginx/html

WORKDIR /app

# Copy production node_modules from deps stage
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/package.json ./package.json

# Copy server application code
COPY server/ ./server/

# Copy shared library (needed at runtime by server)
COPY packages/shared/ ./packages/shared/

# Copy migration files
COPY migrations/ ./migrations/

# Copy built frontend assets from builder
COPY --from=builder /app/packages/packer-app/dist/ /usr/share/nginx/html/
COPY --from=builder /app/packages/supervisor-app/dist/ /usr/share/nginx/html/supervisor/

# Copy nginx and supervisord configuration
COPY nginx.conf /etc/nginx/nginx.conf
COPY supervisord.conf /etc/supervisord.conf

# Set ownership for application files
RUN chown -R packer:packer /app /usr/share/nginx/html

# Switch to non-root user
USER packer

# Expose nginx (80) and Node.js (3002) ports
EXPOSE 80 3002

# Health check
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
    CMD wget -q --spider http://localhost/health/live || exit 1

# Start via supervisord
CMD ["supervisord", "-c", "/etc/supervisord.conf", "-n"]
