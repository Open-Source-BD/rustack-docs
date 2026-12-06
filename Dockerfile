# syntax=docker/dockerfile:1
# Rustack Docs: build the static site with Node, serve it with Nginx.
#   docker build -t rustack-docs .
#   docker run -p 8080:80 rustack-docs   ->  http://localhost:8080

# ---- Build stage ---------------------------------------------------------
FROM node:24-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# Install dependencies first so this layer is cached until the lockfile changes.
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

# Build: generates app/scheme.css, copies PGlite, exports to out/ and indexes Pagefind.
COPY . .
ARG NEXT_PUBLIC_SITE_URL
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL
RUN npm run build

# ---- Runtime stage -------------------------------------------------------
FROM nginx:1.30-alpine
COPY deploy/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY deploy/nginx/locations.conf /etc/nginx/conf.d/locations.inc
COPY --from=build /app/out /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1/healthz || exit 1
