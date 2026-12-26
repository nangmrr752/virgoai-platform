# LAN relay agent sidecar (real fixed-profile executor; stub only via RELAY_EXECUTOR=stub).
# Run INSIDE the site LAN. Outbound HTTPS to Virgo only; it listens on
# no port and needs no inbound firewall rule.
FROM node:22-alpine
RUN addgroup -S relay && adduser -S relay -G relay
WORKDIR /app
COPY package.json agent.js executor.js ./
ENV NODE_ENV=production HOME=/tmp
USER relay
# Recommended: --read-only --cap-drop=ALL --security-opt=no-new-privileges
#   --memory=128m --cpus=0.25 --pids-limit=64 --tmpfs /tmp:rw,nosuid,nodev,size=16m
# Required env: VIRGO_URL=https://your-virgo RELAY_TOKEN=virgo_relay_…
CMD ["node", "agent.js"]
