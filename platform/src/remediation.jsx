import { fmtDate } from "./format.js";
import React, { useEffect, useState } from "react";
import "./remediation.css";

const date = (v) => (v ? fmtDate(v) : "—");
const targetLine = (s) => {
  const p = s.params || {};
  return [p.connection, p.namespace && p.deployment ? p.namespace + "/" + p.deployment : "",
    p.replicas ? "→ " + p.replicas + " replicas" : "",
    p.pipeline ? "pipeline #" + p.pipeline : "",
    p.check || ""].filter(Boolean).join(" · ");
};

export function Remediation({ detail: d, api, user }) {
  const i = d.incident;
  const [data, setData] = useState(null);
  const [busy, lock] = useState(false);
  const [error, warn] = useState("");
  const [note, say] = useState("");
  const base = "security/incidents/" + i.id + "/remediation";
  async function load() {
    try { setData(await api(base)); }
    catch (e) { warn(e.message); setData({ plans: [], templates: [], targets: {} }); }
  }
  useEffect(() => { load(); }, [i.id]);
  async function act(path, body, okMsg) {
    lock(true); warn(""); say("");
    try {
      const r = await api(base + path, body || {});
      if (okMsg) say(okMsg);
      if (r.result) say((r.result.dryRun ? "Dry-run" : "Execution") + ": " +
        r.result.steps.map((s) => s.step + "." + s.action + " " + s.status).join(" · "));
      await load();
      return r;
    } catch (e) { warn(e.message); } finally { lock(false); }
  }
  const plans = data?.plans || [];
  const latest = plans[0];
  const done = ["resolved", "closed"].includes(i.status);
  return (
    <section className="stack remediation">
      <h3>Remediation runbooks</h3>
      <small>
        AI proposes a plan from the root-cause leads using only safe catalog
        actions (restart, bounded scale, pipeline retry, cache webhook,
        checklist, notify, verify). Nothing runs without human approval;
        approvals expire, execution stops at the first failure. No shell
        commands, ever.
      </small>
      {error && <span role="alert">{error}</span>}
      {note && <span role="status">{note}</span>}
      {!done && (
        <div className="row wrap">
          <button className="primary" disabled={busy}
            onClick={() => act("/propose", {}, "Plan proposed — awaiting approval")}>
            {busy ? "Working…" : "Propose remediation plan"}
          </button>
          <button disabled={busy}
            onClick={() => act("/propose", { mode: "template" }, "Template plan proposed")}>
            Template plan
          </button>
          {(data?.templates || []).slice(0, 3).map((t) => (
            <button key={t.name} disabled={busy}
              onClick={() => act("/manual", { template: t.name }, "Plan created from template")}>
              {t.name}
            </button>
          ))}
        </div>
      )}
      {data?.targets && (
        <small>
          Targets: {(data.targets.deployments || []).length} deployments ·{" "}
          {(data.targets.pipelines || []).length} pipelines ·{" "}
          {(data.targets.webhooks || []).length} cache webhooks
          {(data.targets.sources || []).filter((s) => s.status !== "ok")
            .map((s) => " · " + s.kind + " " + s.name + " unavailable").join("")}
        </small>
      )}
      {plans.map((plan) => (
        <div className="response-entry remediation-plan" key={plan.id}>
          <strong>
            v{plan.version} · {plan.title}
          </strong>
          <small>
            {plan.source === "ai" ? "AI · " + (plan.model || "") : plan.source}
            {" · "}{plan.state}
            {" · proposed by "}{plan.created_by_email || "—"}
            {plan.approved_by_email ? " · approved by " + plan.approved_by_email : ""}
            {plan.state === "approved" && plan.approval_expires_at
              ? " · approval expires " + date(plan.approval_expires_at) : ""}
            {plan.executed_at ? " · executed " + date(plan.executed_at) : ""}
          </small>
          {plan.summary && <p>{plan.summary}</p>}
          <ol className="remediation-steps">
            {(plan.steps || []).map((s, n) => (
              <li key={n}>
                <strong>{s.title}</strong>{" "}
                <span className={"risk risk-" + s.risk}>{s.risk}</span>
                <small>
                  {s.action}{targetLine(s) ? " · " + targetLine(s) : ""}
                  {(s.evidence || []).length ? " · cites " + s.evidence.map((r) => "[" + r + "]").join(" ") : ""}
                </small>
                <small>Expected: {s.expected}</small>
                <small>Rollback: {s.rollback}</small>
                {(s.params?.items || []).length > 0 && (
                  <ul>{s.params.items.map((x, k) => <li key={k}>{x}</li>)}</ul>
                )}
              </li>
            ))}
          </ol>
          {plan.result?.steps && (
            <small>
              Audit: {plan.result.steps.map((s) =>
                s.step + "." + s.action + " " + s.status + (s.error ? " (" + s.error + ")" : "")
              ).join(" · ")}
            </small>
          )}
          <div className="row wrap">
            {plan.state === "proposed" && user?.role === "admin" && (
              <>
                <button className="primary" disabled={busy}
                  onClick={() => act("/" + plan.id + "/decision", { decision: "approved" }, "Approved — expires in 60 min")}>
                  Approve
                </button>
                <button disabled={busy}
                  onClick={() => act("/" + plan.id + "/decision", { decision: "rejected" }, "Rejected")}>
                  Reject
                </button>
              </>
            )}
            {["proposed", "approved"].includes(plan.state) && (
              <button disabled={busy}
                onClick={() => act("/" + plan.id + "/execute", { dryRun: true })}>
                Dry-run preview
              </button>
            )}
            {plan.state === "approved" && (
              <button className="primary" disabled={busy}
                onClick={() => confirm("Execute remediation plan v" + plan.version + " now?") &&
                  act("/" + plan.id + "/execute", {})}>
                Execute plan
              </button>
            )}
            {["proposed", "approved"].includes(plan.state) && (
              <button disabled={busy}
                onClick={() => act("/" + plan.id + "/cancel", {}, "Cancelled")}>
                Cancel
              </button>
            )}
          </div>
          {plan.state === "proposed" && user?.role !== "admin" && (
            <small>Waiting for an administrator to approve in Approvals.</small>
          )}
        </div>
      ))}
      {data && !plans.length && <small>No remediation plan yet for this incident.</small>}
      {latest && latest.state === "expired" && (
        <small>Latest approval expired — propose or approve again before executing.</small>
      )}
    </section>
  );
}
