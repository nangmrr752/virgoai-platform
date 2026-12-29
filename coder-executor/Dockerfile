FROM node:26-alpine
RUN apk add --no-cache git docker-cli docker-cli-buildx
WORKDIR /app
COPY --chown=node:node package.json server.js docker.js docker-policy.js guard.js ./
ENV NODE_ENV=production PORT=8788 HOME=/home/node
EXPOSE 8788
# Non-root (UID 1000, matching the sandbox containers). This only limits the
# executor process itself: access to a rootful Docker socket is still
# host-root equivalent, so run against a rootless or dedicated daemon and
# grant socket access via its group — see README.md.
USER node
CMD ["node", "server.js"]
