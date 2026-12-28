FROM node:24-slim AS builder

ENV CI=true

WORKDIR /app

RUN corepack enable && corepack prepare pnpm@10.28.1 --activate

COPY package.json tsconfig*.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY libs/types ./libs/types
COPY libs/utilities ./libs/utilities
COPY services/booking ./services/booking

RUN pnpm install
RUN pnpm build:libs
RUN pnpm install
RUN pnpm run --filter @onecore/booking build
RUN pnpm install --only=prod
RUN pnpm deploy --filter @onecore/booking --prod /out

FROM node:24-slim AS runner

RUN corepack enable && corepack prepare pnpm@10.28.1 --activate

WORKDIR /app
COPY --from=builder /out ./

ENV PORT=80
EXPOSE 80

CMD ["pnpm", "run", "start"]
