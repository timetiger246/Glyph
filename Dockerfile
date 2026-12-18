# Glypha: one container serves the app and live collaboration.
#
#   docker build -t glypha .
#   docker run -p 8080:8080 -v glypha-data:/app/data \
#     -e PUBLIC_URL=https://glypha.example.com -e TRUST_PROXY=1 glypha
#
# Put it behind HTTPS (Caddy, Nginx, Cloudflare, or your host's own); see docs/PRODUCTION.md.

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm test

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
# Only the server's own packages (the app itself is already bundled into dist/).
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY server ./server
RUN mkdir -p /app/data && chown node:node /app/data
USER node
ENV PORT=8080 DATA_DIR=/app/data
VOLUME /app/data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
# Node itself as PID 1 handles SIGTERM, so `docker stop` saves live boards before exiting.
CMD ["node", "server/index.mjs"]
