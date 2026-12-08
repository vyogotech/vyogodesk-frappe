# syntax=docker/dockerfile:1
FROM docker.io/library/node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

FROM docker.io/nginxinc/nginx-unprivileged:1.27-alpine
USER root

COPY --from=builder /app/dist /usr/share/nginx/html
COPY container/nginx.conf /etc/nginx/conf.d/default.conf
COPY container/entrypoint.sh /docker-entrypoint.d/40-frappe-config.sh

RUN chmod +x /docker-entrypoint.d/40-frappe-config.sh \
    && touch /usr/share/nginx/html/config.json \
    && chown -R 101:0 /usr/share/nginx/html \
    && chmod -R g+rwX /usr/share/nginx/html

USER 101
EXPOSE 8080
