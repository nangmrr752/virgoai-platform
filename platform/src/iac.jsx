import { words } from "../text.mjs";
import { fmtDate } from "./format.js";
import { FormCard, PageIntro } from "./page.jsx";
import React, { useEffect, useState } from "react";
import { Layers, ShieldAlert, GitCompareArrows, Upload } from "lucide-react";
import "./iac.css";

const SAMPLE_TF = JSON.stringify({ terraform_version: "1.9.0", resource_changes: [
  { address: "aws_security_group.web", type: "aws_security_group", change: { actions: ["update"],
    before: { ingress: [{ cidr_blocks: ["10.0.0.0/8"] }] },
    after: { ingress: [{ cidr_blocks: ["0.0.0.0/0"] }] } } },
  { address: "aws_db_instance.main", type: "aws_db_instance", change: { actions: ["delete", "create"],
    before: { instance_class: "db.t3.micro" }, after: { instance_class: "db.t3.small" } } },
  { address: "aws_s3_bucket.assets", type: "aws_s3_bucket", change: { actions: ["create"],
    before: null, after: { acl: "private" } } },
] }, null, 2);

export function Iac({ api }) {
  const [data, setData] = useState(null), [error, warn] = useState(""),
    [note, say] = useState(""), [busy, lock] = useState(false),
    [openId, setOpenId] = useState(null), [reason, setReason] = useState("");
  const [form, setForm] = useState({ kind: "terraform", name: "", service: "",
    environment: "production", content: "" });
  async function load() {
    try { setData(await api("operations/iac")); }
    catch (e) { warn(e.message); setData({ plans: [], admin: false }); }
  }
  useEffect(() => { load(); }, []);
  async function act(body, ok) {
    lock(true); warn(""); say("");
    try {
      const r = await api("operations/iac", body);
      if (r.plans) setData((d) => ({ ...d, plans: r.plans }));
      if (ok) say(ok);
      return r;
    } catch (e) { warn(e.message); } finally { lock(false); }
  }
  if (!data) return <p>Loading IaC plans…</p>;
  const plans = data.plans || [];
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const onFile = async (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    setForm({ ...form, content: await f.text(),
      name: form.name || f.name.replace(/\.[^.]+$/, "") });
  };
  return (
    <section className="stack iac">
      <PageIntro note="never applies">
        Paste or upload <code>terraform show -json &lt;planfile&gt;</code> or{" "}
        <code>ansible-playbook --check --diff</code> output. Virgo scores
        destructive, replacement and public-exposure risk, compares with
        the previous snapshot for drift, links the plan to the change
        calendar and records approval. Raw attribute values are never
        stored, and Virgo never runs terraform or ansible.
      </PageIntro>
      
      {error && <p role="alert">{error}</p>}
      {note && <p role="status">{note}</p>}
      <FormCard title="Import a plan" open={!plans.length}><form className="stack iac-form" onSubmit={(e) => {
        e.preventDefault();
        act({ action: "ingest", ...form }, "Plan ingested — review the gate, then approve or reject.")
          .then(() => setForm({ ...form, content: "" }));
      }}>
        <div className="field-grid">
          <label>Kind
            <select value={form.kind} onChange={set("kind")}>
              <option value="terraform">Terraform plan JSON</option>
              <option value="ansible">Ansible check output</option>
            </select>
          </label>
          <label>Name<input required value={form.name} onChange={set("name")} placeholder="prod-network" /></label>
          <label>Service<input value={form.service} onChange={set("service")} placeholder="checkout" /></label>
          <label>Environment<input value={form.environment} onChange={set("environment")} /></label>
        </div>
        <label>Plan output
          <textarea required rows={7} value={form.content} onChange={set("content")}
            placeholder={form.kind === "terraform" ? '{"resource_changes":[…]}' : "TASK [..]  changed: [host]"} />
        </label>
        <div className="row wrap">
          <button className="primary" disabled={busy}>{busy ? "Scoring…" : "Ingest & score plan"}</button>
          <label className="upload"><Upload size={15} /> Upload file
            <input type="file" accept=".json,.txt,.log" onChange={onFile} />
          </label>
          {form.kind === "terraform" &&
            <button type="button" onClick={() => setForm({ ...form, name: form.name || "prod-network", service: form.service || "checkout", content: SAMPLE_TF })}>
              Load sample plan
            </button>}
        </div>
      </form></FormCard>
      {!plans.length && <p className="card empty-state">No IaC plans yet. Ingest your first Terraform plan or Ansible check run above.</p>}
      {plans.map((p) => (
        <article className="card stack iac-plan" key={p.id}>
          <div className="row wrap">
            <strong>{p.kind === "terraform" ? "Terraform" : "Ansible"} · {p.name}</strong>
            <span className={"iac-risk iac-" + p.risk_level}>{p.risk_score} · {p.risk_level}</span>
            <span className={"iac-gate iac-gate-" + p.gate}>{p.gate}</span>
            <span className={"iac-approval iac-" + p.approval_status}>{p.approval_status}</span>
            <small className="right">{p.service} · {p.environment} · {fmtDate(p.created_at)}</small>
          </div>
          <div className="iac-counts">
            <span>{p.summary.total} changes</span><span>+{p.summary.create} create</span>
            <span>~{p.summary.update} update</span><span>−{p.summary.delete} delete</span>
            <span>↻{p.summary.replace} replace</span>
            {p.summary.public_exposure > 0 && <span className="iac-warn"><ShieldAlert size={14} /> {p.summary.public_exposure} public exposure</span>}
            {p.summary.failed > 0 && <span className="iac-warn">{p.summary.failed} failed</span>}
            {p.drift && <span><GitCompareArrows size={14} /> drift vs previous: {p.drift.drifted}
              {" "}(+{p.drift.added.length} −{p.drift.removed.length} ~{p.drift.changed.length})</span>}
            {p.change_id && <span>change calendar #{p.change_id}</span>}
          </div>
          {(p.summary.factors || []).map((f) => (
            <small key={f.key}><b>{f.label}</b> +{f.points} — {f.detail}</small>
          ))}
          <button onClick={() => setOpenId(openId === p.id ? null : p.id)}>
            {openId === p.id ? "Hide resources" : `Show ${p.resources.length} resources`}
          </button>
          {openId === p.id && (
            <div className="iac-resources">
              {p.resources.map((r, i) => (
                <div key={i} className="iac-resource">
                  <code>{r.address}</code>
                  <span className={"iac-action iac-act-" + r.action}>{words(r.action)}</span>
                  {r.public_exposure && <span className="iac-warn">public</span>}
                  {r.destructive && <span className="iac-warn">destructive</span>}
                  <small>{(r.changed_attrs || []).join(", ")}</small>
                </div>
              ))}
              {p.drift && <small>Drift — added: {p.drift.added.join(", ") || "none"} ·
                removed: {p.drift.removed.join(", ") || "none"} ·
                changed: {p.drift.changed.join(", ") || "none"}</small>}
            </div>
          )}
          {p.approval && <small>{p.approval_status} by {p.approval.by || "admin"}
            {p.approval.reason ? " — " + p.approval.reason : ""}</small>}
          {p.approval_status === "pending" && data.admin && (
            <div className="row wrap">
              <input value={reason} onChange={(e) => setReason(e.target.value)}
                aria-label="Decision reason" placeholder={p.gate === "block" ? "Reason required to approve a blocked plan" : "Approval / rejection reason"} />
              <button className="primary" disabled={busy}
                onClick={() => act({ action: "approve", id: p.id, reason }, "Approved — apply outside Virgo with your normal pipeline.")}>
                Approve plan
              </button>
              <button disabled={busy}
                onClick={() => act({ action: "reject", id: p.id, reason }, "Plan rejected.")}>
                Reject
              </button>
            </div>
          )}
          {p.approval_status === "pending" && !data.admin &&
            <small>Waiting for an administrator to approve or reject.</small>}
        </article>
      ))}
    </section>
  );
}
