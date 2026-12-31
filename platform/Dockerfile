FROM node:26-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY public public
COPY src src
COPY text.mjs ./
COPY index.html ./
RUN npm run build && npm prune --omit=dev

FROM node:26.14.0-alpine3.23
LABEL org.opencontainers.image.title="Virgo AI Platform" \
      org.opencontainers.image.description="Self-hosted AI workspace platform"
WORKDIR /app
ENV NODE_ENV=production PORT=3080
COPY --from=build --chown=node:node /app/dist dist
COPY --chown=node:node src/mask.js ./src/mask.js
COPY --from=build --chown=node:node /app/node_modules node_modules
COPY --chown=node:node alertmanager.mjs slo.mjs incident-notify.mjs oncall.mjs rotation.mjs log-search.mjs monitoring.mjs gitlab-ci.mjs operations.mjs service-desk.mjs search.mjs my-work.mjs notices.mjs ai-operations.mjs dlp.mjs governance.mjs gateway.mjs routing.mjs knowledge.mjs access.mjs api.mjs automations.mjs metrics.mjs workflow.mjs agents.mjs runbooks.mjs execution.mjs incident-response.mjs postmortem.mjs status-page.mjs commands.mjs security.mjs pentest.mjs root-cause.mjs slack-jira.mjs remediation.mjs commander.mjs change-intelligence.mjs iac.mjs cloud-cost.mjs dr-drills.mjs compliance.mjs capacity.mjs chaos.mjs vendor-risk.mjs cert-watch.mjs db-health.mjs feature-flags.mjs secrets-rotation.mjs api-shield.mjs uptime.mjs journeys.mjs sbom.mjs gitops.mjs weekly-brief.mjs brief-delivery.mjs cloud-assets.mjs threat-intel.mjs alert-noise.mjs log-anomaly.mjs ai-defense.mjs prompt-firewall.mjs agent-identity.mjs ai-honeypot.mjs ai-red-team.mjs ai-response.mjs mcp-gateway.mjs ai-output-guard.mjs lan-relay.mjs executor-provenance.mjs msp-console.mjs airgap-bundle.mjs enterprise-sso.mjs retention.mjs mobile-pwa.mjs ha-workers.mjs backup-dr.mjs plugin-marketplace.mjs vendor-validation.mjs text.mjs onboarding.mjs demo-studio.mjs release-automation.mjs load-test.mjs live-proof.mjs upgrade-assistant.mjs pentest-mission.mjs pentest-planner.mjs pentest-evidence.mjs pentest-report.mjs pentest-report-pdf.mjs outbound-fetch.mjs executor-transport.mjs rate-limit.mjs account-locale.mjs computer-agent.mjs connector-hub.mjs connector-network.mjs connector-server-security.mjs connector-devops-apps.mjs features.mjs capabilities.mjs integrations.mjs mcp.mjs settings.mjs notify.mjs mfa.mjs duo.mjs workspace.mjs schema.sql migrate.mjs ./
COPY --chown=node:node migrations ./migrations
COPY --chown=node:node fonts ./fonts
USER node
EXPOSE 3080
HEALTHCHECK --interval=15s --timeout=3s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3080/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
STOPSIGNAL SIGTERM
CMD ["node","api.mjs"]
