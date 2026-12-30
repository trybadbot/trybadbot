ARG NODE_VERSION=24-alpine

FROM node:$NODE_VERSION AS builder

WORKDIR /app

COPY package*.json ./

RUN apk add --no-cache git

RUN --mount=type=cache,target=/root/.npm npm ci

COPY . .

RUN npm run build:production

FROM node:$NODE_VERSION AS prod
ENV NODE_ENV=production
RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 nextjs

WORKDIR /app

COPY --from=builder /app/.env .
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs

ENV PORT=8888

EXPOSE 8888

CMD ["node", "server.js"]
