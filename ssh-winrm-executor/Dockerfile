# Dedicated SSH/WinRM executor sidecar (real fixed-profile reads).
# Run isolated from the platform/database, on the management segment
# only, with outbound access only to allowlisted hosts.
FROM node:22-alpine
RUN apk add --no-cache openssh-client \
 && addgroup -S sshwinrm && adduser -S sshwinrm -G sshwinrm
WORKDIR /app
COPY package.json server.js profiles.js ntlm.js askpass.js guard.js ./
RUN chmod 755 askpass.js
ENV NODE_ENV=production PORT=8793 HOME=/tmp
USER sshwinrm
EXPOSE 8793
# Recommended: --read-only --cap-drop=ALL --security-opt=no-new-privileges
#   --memory=256m --cpus=0.5 --pids-limit=64 --tmpfs /tmp:rw,nosuid,nodev,size=32m
# Required env: SSH_WINRM_EXECUTOR_ENABLED=1, SSH_WINRM_EXECUTOR_TOKEN,
#   SSH_WINRM_CREDENTIAL_BINDINGS (mandatory ref->protocol/host/port
#   policy), plus one credential env var per credential_ref used.
CMD ["node", "server.js"]
