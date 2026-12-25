# Dedicated computer executor sidecar (stub contract implementation).
# Run isolated from the platform/database, on the target segment only.
# Replace server.js simulate() with a real controller adapter (e.g. an
# operator-installed NOCA/OpenShell) behind the same contract.
FROM node:22-alpine
RUN addgroup -S computer && adduser -S computer -G computer
WORKDIR /app
COPY package.json server.js ./
ENV NODE_ENV=production PORT=8792 HOME=/tmp
USER computer
EXPOSE 8792
# Recommended: --read-only --cap-drop=ALL --security-opt=no-new-privileges
#   --memory=256m --cpus=0.5 --pids-limit=64 --tmpfs /tmp:rw,nosuid,nodev,size=32m
CMD ["node", "server.js"]
