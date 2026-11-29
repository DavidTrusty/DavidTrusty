# Build context: repository root.
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY apps/api/package.json apps/api/
RUN npm ci --workspace @khgopay/api --workspace @khgopay/core --include-workspace-root
COPY packages/core packages/core
COPY apps/api apps/api
WORKDIR /app/apps/api
USER node
EXPOSE 4000
# Migrations and seeding are idempotent, so they run on every start.
CMD ["sh", "-c", "npx tsx src/cli/migrate.ts && npx tsx src/cli/seed.ts && npx tsx src/server.ts"]
