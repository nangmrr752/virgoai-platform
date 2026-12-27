// Approval request shaping shared by the Approvals page, My work and
// Notices. Kept out of approvals.jsx so the shell does not load the
// full Approvals page for this helper. See docs/performance.md.
export function requests(
  agents,
  { studio, security, remediation, runbooks, executions, remediationRuns = [] },
) {
  return [
    ...agents.map((a) => ({
      source: "Agents",
      id: a.id,
      title: a.tool,
      time: a.created_at,
      context: a.agent + " · Requested by " + a.requested_by,
      detail: a.reason + "\n\n" + JSON.stringify(a.arguments, null, 2),
      effect:
        "Approval lets the agent call this tool. Rejection returns a denial to the agent.",
      expires: a.expires_at,
      path: "agents/approvals/" + a.id,
      payload: (ok) => ({ decision: ok ? "approve" : "deny" }),
    })),
    ...studio.map((s) => ({
      source: "Studio",
      id: s.id,
      title: s.title,
      time: s.updated,
      context: s.owner + " · Stage " + (s.stage + 1) + " · " + s.trigger_type,
      detail: s.input,
      paused: !s.enabled,
      effect: s.enabled
        ? "Approval queues this stage for execution."
        : "This workflow is paused. Resume it in Studio to approve.",
      path: "studio-automation/" + s.id,
      payload: (ok) => ({ action: ok ? "approve" : "reject" }),
    })),
    ...executions.map((r) => ({
      source: "Execution",
      id: r.id,
      title: r.environment + " · " + r.title,
      time: r.created_at,
      context: r.email + " · Version " + r.version +
        (r.target_incident ? " · Incident #" + r.target_incident : ""),
      detail: [
        ...(r.connector
          ? [
              "Required before first and final completion · " +
                r.connector.kind +
                " / " +
                r.connector.name +
                " (read only)",
            ]
          : []),
        ...r.steps.map((step, i) => i + 1 + ". " + step),
        "Rollback\n" + r.rollback,
      ].join("\n\n"),
      effect:
        "Allows the requester to record manual steps. No commands run automatically.",
      path: "executions/" + r.id,
      payload: (ok) => ({ action: ok ? "approve" : "reject" }),
    })),
    ...runbooks.map((b) => ({
      source: "Runbook",
      id: b.id,
      title: b.title,
      time: b.created_at,
      context: "Incident #" + b.incident_id + " · Version " + b.version,
      detail: b.body,
      effect:
        "Approval shares the title and procedure with this workspace, including Chat, agents and Studio knowledge search. Check for sensitive details before publishing.",
      path: "runbooks/review/" + b.id,
      payload: (ok) => ({ decision: ok ? "approved" : "rejected" }),
    })),
    ...remediation.map((t) => ({
      source: "Remediation",
      id: t.id,
      title: t.title,
      time: t.created_at,
      context: "Incident #" + t.incident_id + " · Requested by " + t.email,
      detail: t.plan,
      effect:
        "Authorize manual work. The responder records the outcome in Security. No commands will run.",
      path: "security/incidents/" + t.incident_id + "/decision",
      payload: (ok) => ({ task: t.id, decision: ok ? "approved" : "rejected" }),
    })),
    ...remediationRuns.map((p) => ({
      source: "Remediation run",
      id: p.id,
      title: p.title,
      time: p.created_at,
      context: "Incident #" + p.incident_id + " · " + p.incident_title +
        " · " + p.severity + " · proposed by " + p.email + " (" + p.source + ")",
      detail: (p.summary ? p.summary + "\n\n" : "") +
        (p.steps || []).map((s, n) =>
          (n + 1) + ". [" + s.risk + "] " + s.title + " (" + s.action + ")" +
          "\n   Expected: " + s.expected + "\n   Rollback: " + s.rollback
        ).join("\n"),
      effect:
        "Approval lets a responder execute these catalog actions for 60 minutes. No shell commands run; execution stops at the first failure and is audited.",
      path: "security/incidents/" + p.incident_id + "/remediation/" + p.id + "/decision",
      payload: (ok) => ({ decision: ok ? "approved" : "rejected" }),
    })),
    ...security.map((t) => ({
      source: "Security",
      id: t.id,
      title: t.title,
      time: t.created_at,
      context: "Incident #" + t.incident_id + " · " + t.severity + " severity",
      detail: t.summary + "\n\nRecommendation\n" + t.recommendation,
      effect: "This records a triage decision. No remediation will run.",
      path: "security/triage/" + t.id + "/decision",
      payload: (ok) => ({ decision: ok ? "approved" : "rejected" }),
    })),
  ].sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
}

