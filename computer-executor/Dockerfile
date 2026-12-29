# Dedicated computer executor sidecar: real Chromium + Xvnc desktop + terminal.
# Run isolated from the platform/database, on the target segment only.
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
      chromium tigervnc-standalone-server fonts-liberation ca-certificates procps iproute2 \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd -r computer && useradd -r -g computer -d /tmp computer
WORKDIR /app
COPY package.json server.js browser.js desktop.js terminal.js guard.js ./
ENV NODE_ENV=production PORT=8792 HOME=/tmp \
    CHROMIUM_PATH=/usr/bin/chromium
USER computer
EXPOSE 8792
# Chromium sandbox stays ON by default. The runtime must allow
# unprivileged user namespaces (or a suitable seccomp profile); only an
# operator who accepts the risk may set COMPUTER_CHROMIUM_NO_SANDBOX=1.
# Recommended: --read-only --cap-drop=ALL
#   --security-opt=no-new-privileges --memory=512m --cpus=1
#   --pids-limit=128 --tmpfs /tmp:rw,nosuid,nodev,size=256m
# Egress: set COMPUTER_ALLOWED_HOSTS and firewall the container so only
# allowlisted https destinations are reachable.
CMD ["node", "server.js"]
