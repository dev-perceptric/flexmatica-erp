# Flexmatica: build the app, then keep only what it needs to run.
FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:22-bookworm-slim
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY public ./public
# deploy/deploy.sh takes the database files and the server's own files from here, so each version brings its own.
COPY db ./db
COPY deploy ./deploy
# Which commit this is, for /api/version. Last, so it never spoils the cache above.
ARG GIT_COMMIT=""
ENV GIT_COMMIT=$GIT_COMMIT
USER node
EXPOSE 3000
CMD ["node", "server.js"]
