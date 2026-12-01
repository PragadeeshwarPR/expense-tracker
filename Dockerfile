# API image — build from the repository root:  docker build -t expense-tracker-api .
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY server/package.json server/
COPY web/package.json web/
RUN npm config set maxsockets 4 && npm config set fetch-retries 5 && npm ci --workspace server --workspace @expense-tracker/shared --include-workspace-root
COPY packages/shared packages/shared
COPY server server
RUN npm run build --workspace server \
 && npm prune --omit=dev --workspace server --workspace @expense-tracker/shared --include-workspace-root

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/package.json ./
COPY --from=build /app/server/package.json server/package.json
COPY --from=build /app/server/dist server/dist
# SQL migrations, applied on start when AUTO_MIGRATE=true (or run: node server/dist/migrate-cli.js)
COPY supabase/migrations supabase/migrations
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--enable-source-maps", "server/dist/index.js"]
