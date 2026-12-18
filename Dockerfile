FROM node:22-alpine AS builder
WORKDIR /app

COPY package*.json ./
COPY prisma ./prisma/
RUN npm ci

COPY . .
RUN npx prisma generate
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
RUN apk add --no-cache coreutils
ENV NODE_ENV=production
ENV PORT=8080
ENV HOST=0.0.0.0
ENV SHOPIFY_API_KEY=07721456ab6ad906a0f4c86db40a398a
ENV SHOPIFY_APP_URL=https://rankpulse-geo-585472031705.europe-west1.run.app
ENV SCOPES=read_products,write_products,write_app_proxy
ENV LLM_API_BASE_URL=https://api.deepseek.com/v1
ENV LLM_MODEL=deepseek-chat

COPY --from=builder /app/package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/build ./build
COPY --from=builder /app/public ./public
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/scripts ./scripts

EXPOSE 8080

# 启动前限时直调 prisma db push（120s 超时 + SIGKILL，绕过 npx shim 防止孤儿进程抢锁），随后同步执行 init-db 强校验并启动服务
CMD ["sh", "-c", "(timeout -k 5 120 ./node_modules/.bin/prisma db push --skip-generate || echo >&2 'Prisma push failed or timed out. Checking schema after bootstrap.') && node scripts/init-db.mjs && exec ./node_modules/.bin/remix-serve ./build/server/index.js"]
