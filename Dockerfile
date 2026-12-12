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
COPY --from=builder /app/prisma ./prisma

EXPOSE 8080

# 后台异步同步表结构，主进程直接秒启监听 8080 端口
CMD ["sh", "-c", "(npx prisma db push --skip-generate || true) & exec ./node_modules/.bin/remix-serve ./build/server/index.js"]
