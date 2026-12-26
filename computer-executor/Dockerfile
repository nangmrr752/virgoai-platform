# Dedicated computer executor sidecar: real Chromium browser tools.
# Run isolated from the platform/database, on the target segment only.
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
      chromium fonts-liberation ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd -r computer && useradd -r -g computer -d /tmp computer
WORKDIR /app
COPY package.json server.js browser.js ./
ENV NODE_ENV=production PORT=8792 HOME=/tmp \
    CHROMIUM_PATH=/usr/bin/chromium COMPUTER_CHROMIUM_NO_SANDBOX=1
USER computer
EXPOSE 8792
# Chromium sandbox is disabled inside this image (unprivileged user
# namespaces are unavailable in most container runtimes); the container
# is the isolation boundary. Recommended: --read-only --cap-drop=ALL
#   --security-opt=no-new-privileges --memory=512m --cpus=1
#   --pids-limit=128 --tmpfs /tmp:rw,nosuid,nodev,size=256m
# Egress: set COMPUTER_ALLOWED_HOSTS and firewall the container so only
# allowlisted https destinations are reachable.
CMD ["node", "server.js"]
