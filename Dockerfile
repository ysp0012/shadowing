# ---- build ----
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

# ---- offline dictionary (ECDICT, MIT) ----
FROM node:22-bookworm-slim AS dict
WORKDIR /dict
COPY server/scripts/build-dict.mjs ./
RUN npm pack ecdict@0.0.4 --silent && tar -xzf ecdict-0.0.4.tgz \
  && node --no-warnings build-dict.mjs package/assets/ecdict.csv package/assets/lemma.en.txt ecdict.db \
  && rm -rf package ecdict-0.0.4.tgz

# ---- runtime ----
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg tini \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production PORT=8080 MEDIA_DIR=/media DATA_DIR=/data WEB_DIR=/app/web/dist
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/server/package.json ./server/
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/web/dist ./web/dist
COPY --from=dict /dict/ecdict.db ./dict/ecdict.db
VOLUME ["/data"]
EXPOSE 8080
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "--no-warnings=ExperimentalWarning", "server/dist/index.js"]
