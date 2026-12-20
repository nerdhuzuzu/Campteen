# Multi-stage production Dockerfile for Campteen Backend (Node.js + Express + Socket.IO)
FROM node:22-alpine AS builder
WORKDIR /app/campteen/backend
COPY backend/package*.json ./
RUN npm ci
COPY backend/ ./
COPY database/ /app/campteen/database/
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app/campteen/backend
ENV NODE_ENV=production
ENV PORT=5002

COPY --from=builder /app/campteen/backend/package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/campteen/backend/dist ./dist
COPY --from=builder /app/campteen/database /app/campteen/database

RUN mkdir -p uploads && chown -R node:node /app/campteen

USER node
EXPOSE 5002

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 5002) + '/api/v2/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/server.js"]
