# Build context: repository root.
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY apps/admin/package.json apps/admin/
RUN npm ci --workspace @khgopay/admin --workspace @khgopay/core --include-workspace-root
COPY packages/core packages/core
COPY apps/admin apps/admin
WORKDIR /app/apps/admin
RUN npm run build
USER node
EXPOSE 3000
CMD ["npm", "run", "start"]
