# Build the static site, then serve it with nginx.
FROM node:22-alpine AS build
# The checks below include tests that run the repo's bash scripts (deploy, preview reset) against a
# throwaway git repo, so the build stage needs bash and git. The served image doesn't carry them.
RUN apk add --no-cache bash git
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# The site's own address: which country's terms and links the public pages carry (scripts/prerender.mjs).
ARG SITE_ORIGIN=https://materials.mr-salih.org
RUN npm run check && SITE_ORIGIN="$SITE_ORIGIN" npm run build

FROM nginx:1.30.9-alpine
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY deploy/security-headers.conf /etc/nginx/security-headers.conf
COPY --from=build /app/dist /usr/share/nginx/html
COPY --chmod=755 deploy/40-config.sh /docker-entrypoint.d/40-config.sh
EXPOSE 8080
HEALTHCHECK CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
