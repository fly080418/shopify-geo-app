FROM node:20-alpine AS builder
WORKDIR /app

COPY package*.json ./
COPY prisma ./prisma/
RUN npm ci

COPY . .
RUN npx prisma generate
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080
ENV HOST=0.0.0.0

COPY --from=builder /app/package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/build ./build
COPY --from=builder /app/prisma ./prisma

EXPOSE 8080

# 启动前尝试同步数据库表（不阻塞服务监听 8080 端口）
CMD ["sh", "-c", "npx prisma db push --skip-generate || echo 'prisma db push skipped'; exec npx remix-serve ./build/server/index.js"]
