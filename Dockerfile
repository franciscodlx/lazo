# One image for every Lazo site: the three demo places and the family desk (deploy/compose.yaml
# runs it four times). Sites are built here, with the challenge's build_network.mjs; servers are
# bundled with esbuild. Only better-sqlite3 (native) is installed in the final image.
#   docker build -t lazo .   (context = repo root)

FROM node:22-bookworm-slim AS toolchain
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/* && npm install -g pnpm@12.4.2 && npm cache clean --force
WORKDIR /app

FROM toolchain AS build
COPY . .
RUN pnpm install --frozen-lockfile
# Who may open a place's leave_request window (ADR 0009), and which directory the desk is built for.
ARG LAZO_DESK_ORIGINS=https://lazo.franciscodlx.dev
ARG LAZO_DIRECTORY=production
RUN LAZO_DESK_ORIGINS=$LAZO_DESK_ORIGINS SITES_DIR=/out/sites pnpm --filter @lazo/shelter build:site --all \
  && SITE_DIR=/out/desk pnpm --filter @lazo/desk build:site --directory $LAZO_DIRECTORY \
  && node scripts/bundle-servers.mjs /out/server \
  && cp -r apps/shelter/shelters /out/shelters \
  && mkdir -p /out/directory && cp apps/desk/directory/*.json /out/directory/

FROM toolchain AS native
WORKDIR /native
RUN npm init -y >/dev/null && npm install --omit=dev better-sqlite3@12.4.1 && npm cache clean --force

FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    TRUST_PROXY=1 \
    SHELTERS_DIR=/app/shelters \
    SEED_DIR=/app/shelters/seed \
    DATA_DIR=/data \
    NODE_OPTIONS=--enable-source-maps
WORKDIR /app
COPY --from=native /native/node_modules node_modules
COPY --from=build /out .
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
# Each service sets SHELTER/PORT/SITE_DIR (places) or DIRECTORY/DIRECTORY_FILE/SITE_DIR (desk).
CMD ["node", "server/shelter.mjs"]
