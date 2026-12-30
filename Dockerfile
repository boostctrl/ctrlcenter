# Node 24 (active LTS), pinned by digest so rebuilding a release tag gives the
# same base image; Dependabot proposes digest bumps (.github/dependabot.yml).
FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
# Docker auto-sets HOSTNAME to the container ID; without this the Next.js
# standalone server binds to that hostname's private IP instead of all
# interfaces, so the published port and the healthcheck can't reach it.
ENV HOSTNAME=0.0.0.0
ENV CONFIG_PATH=/config/config.yaml
# Node looks names up on half of these threads. With its own default of 4,
# two addresses no DNS server answers for held up every other lookup for as
# long as 15 seconds, and healthy apps read as down.
ENV UV_THREADPOOL_SIZE=16
# Which build this is, when it isn't a release (#815): the nightly passes
# "nightly-YYYYMMDD <commit>", and the admin's Overview shows it beside the
# version. Empty for a release, whose version says it all.
ARG CTRLCENTER_BUILD=""
ENV CTRLCENTER_BUILD=$CTRLCENTER_BUILD

# su-exec lets the entrypoint drop from root to the app user after fixing
# permissions on the bind-mounted /config volume.
RUN apk add --no-cache su-exec \
  && addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 nextjs \
  && mkdir -p /config \
  && chown nextjs:nodejs /config

COPY --from=builder /app/public ./public
# The notices name what the image itself brings too (#912): Node.js and the
# base image's own packages, read here where they're installed, with where
# each one's source is and the text of each GPL, LGPL and MPL licence.
COPY scripts/image-notices.mjs /tmp/notices/image-notices.mjs
COPY licenses /tmp/notices/licenses
RUN node /tmp/notices/image-notices.mjs ./public/third-party-notices.txt /tmp/notices/licenses \
  && rm -rf /tmp/notices
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
# The production entry wraps Next's server.js to hand the app each request's
# real socket address (login throttling, #257); see the file for why.
COPY --chown=nextjs:nodejs scripts/server-entry.mjs ./server-entry.mjs
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

EXPOSE 3000
VOLUME ["/config"]

# Liveness for plain `docker run` and orchestrators, not just compose. Honors a
# PORT override; HOSTNAME=0.0.0.0 above means localhost reaches the server.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://localhost:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

# Start as root so the entrypoint can chown /config, then it drops to `nextjs`.
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "server-entry.mjs"]
