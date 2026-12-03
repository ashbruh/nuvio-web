# syntax=docker/dockerfile:1.7

# ---- build ----
FROM --platform=$BUILDPLATFORM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ARG APP_VERSION=dev
ENV APP_VERSION=$APP_VERSION
RUN npm run build

# ---- serve ----
FROM nginx:1.29-alpine
LABEL org.opencontainers.image.source="https://github.com/ashbruh/nuvio-web" \
      org.opencontainers.image.description="Nuvio Web: a browser client for the Nuvio sync backend"

ENV BACKEND_URL="https://api.nuvio.tv" \
    BACKEND_FALLBACK_URL="" \
    PUBLISHABLE_KEY="" \
    ALLOW_CUSTOM_BACKEND="true" \
    APP_NAME="Nuvio" \
    DEBRID_ENABLED="true" \
    MDBLIST_API_KEY="" \
    NGINX_ENTRYPOINT_LOCAL_RESOLVERS="1"

COPY docker/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY docker/security-headers.conf docker/relay.conf /etc/nginx/snippets/
COPY docker/40-nuvio-env.sh /docker-entrypoint.d/40-nuvio-env.sh
COPY --from=build /app/dist /usr/share/nginx/html
RUN chmod +x /docker-entrypoint.d/40-nuvio-env.sh \
 && chown -R nginx:nginx /usr/share/nginx/html

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --retries=3 CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
