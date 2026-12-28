import { fmtDate, fmtDay, plural } from "./format.js";
import { FormCard, PageIntro } from "./page.jsx";
import React, { useEffect, useState } from "react";
import { Coins, TriangleAlert, Upload, Sparkles } from "lucide-react";
import "./cost.css";

const SAMPLE = [
  "lineItem/ProductCode,lineItem/ResourceId,lineItem/UnblendedCost,product/instanceType,product/region,cpu_util_percent,status,age_days,resourceTags/user:environment,resourceTags/user:owner",
  "AmazonEC2,i-0idle123,182.40,m5.xlarge,ap-southeast-1,2,running,,production,platform",
  "AmazonEC2,i-0big456,365.00,m5.2xlarge,ap-southeast-1,14,running,,production,platform",
  "AmazonEC2,i-0dev789,121.00,t3.large,ap-southeast-1,38,running,,dev,",
  "AmazonEBS,vol-0unattached,48.60,gp3,ap-southeast-1,,available,,production,platform",
  "AmazonEBS,vol-0legacy,60.00,gp2,ap-southeast-1,,in-use,,production,platform",
  "AmazonEC2,snap-0old999,36.00,snapshot,ap-southeast-1,,,210,production,platform",
  "AmazonRDS,db-main,420.00,db.r6g.large,ap-southeast-1,55,available,,production,data",
].join("\n");

const money = (n) => "$" + Number(n || 0).toLocaleString(undefined,
  { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function Cost({ api }) {
  const [data, setData] = useState(null), [error, warn] = useState(""),
    [note, say] = useState(""), [busy, lock] = useState(false);
  const [form, setForm] = useState({ provider: "auto", name: "", period_days: 30, content: "" });
  const [budget, setBudget] = useState({ provider: "all", service: "", monthly_limit: "", threshold_pct: 80 });
  async function load() {
    try { setData(await api("operations/cost")); }
    catch (e) { warn(e.message); setData({ imports: [], budgets: [], admin: false }); }
  }
  useEffect(() => { load(); }, []);
  async function act(body, ok) {
    lock(true); warn(""); say("");
    try {
      const r = await api("operations/cost", body);
      if (r.imports) setData((d) => ({ ...d, imports: r.imports, budgets: r.budgets }));
      if (ok) say(ok);
      return r;
    } catch (e) { warn(e.message); } finally { lock(false); }
  }
  if (!data) return <p>Loading cloud cost…</p>;
  const imports = data.imports || [], latest = imports[0];
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const setB = (k) => (e) => setBudget({ ...budget, [k]: e.target.value });
  const onFile = async (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    setForm({ ...form, content: await f.text(),
      name: form.name || f.name.replace(/\.[^.]+$/, "") });
  };
  return (
    <section className="stack cost">
      <PageIntro note="never modifies cloud">
        Paste or upload an <b>AWS CUR</b>, <b>GCP billing</b> or <b>Azure cost</b> export
        (CSV or JSON). Virgo finds idle, oversized, unattached and old-snapshot
        waste, estimates monthly savings and checks budgets. Add optional{" "}
        <code>cpu_util_percent</code>, <code>status</code> and <code>age_days</code>{" "}
        columns for sharper detection. Recommendations only — Virgo holds no
        cloud credentials and never changes a resource.
      </PageIntro>
      
      {error && <p role="alert">{error}</p>}
      {note && <p role="status">{note}</p>}
      {latest && (
        <div className="cost-kpis">
          <div className="card cost-kpi"><small>Monthly spend</small>
            <strong>{money(latest.summary.monthly_total)}</strong>
            <small>{latest.summary.resources} resources · {latest.provider.toUpperCase()}</small></div>
          <div className="card cost-kpi cost-kpi-save"><small>Est. savings</small>
            <strong>{money(latest.summary.savings_monthly)}/mo</strong>
            <small>{money(latest.summary.savings_yearly)}/yr · {latest.summary.savings_pct}% of spend</small></div>
          <div className="card cost-kpi"><small>Waste findings</small>
            <strong>{latest.summary.findings}</strong>
            <small>{latest.name} · {fmtDay(latest.created_at)}</small></div>
          <div className="card cost-kpi"><small>Budget alerts</small>
            <strong>{latest.budgets.filter((b) => b.status !== "ok").length}</strong>
            <small>{plural(data.budgets.length, "budget")} configured</small></div>
        </div>
      )}
      <FormCard title="Import a billing export" open={!imports.length}><form className="stack cost-form" onSubmit={(e) => {
        e.preventDefault();
        act({ action: "ingest", ...form, period_days: Number(form.period_days) },
          "Billing import analysed — review the savings below.")
          .then(() => setForm({ ...form, content: "" }));
      }}>
        <div className="field-grid">
          <label>Provider
            <select value={form.provider} onChange={set("provider")}>
              <option value="auto">Auto-detect</option>
              <option value="aws">AWS CUR</option>
              <option value="gcp">GCP billing</option>
              <option value="azure">Azure cost</option>
              <option value="generic">Generic CSV/JSON</option>
            </select>
          </label>
          <label>Name<input value={form.name} onChange={set("name")} placeholder="June billing" /></label>
          <label>Period (days)<input type="number" min="1" max="366" value={form.period_days} onChange={set("period_days")} /></label>
        </div>
        <label>Billing export
          <textarea required rows={6} value={form.content} onChange={set("content")}
            placeholder="lineItem/ProductCode,lineItem/ResourceId,lineItem/UnblendedCost,…" />
        </label>
        <div className="row wrap">
          <button className="primary" disabled={busy}>{busy ? "Analysing…" : "Analyse waste & savings"}</button>
          <label className="upload"><Upload size={15} /> Upload file
            <input type="file" accept=".csv,.json,.txt" onChange={onFile} />
          </label>
          <button type="button" onClick={() => setForm({ ...form, name: form.name || "Sample AWS billing", content: SAMPLE })}>
            Load sample billing
          </button>
        </div>
      </form></FormCard>
      <FormCard title="Budgets &amp; alerts"><form className="stack" onSubmit={(e) => {
        e.preventDefault();
        act({ action: "budget", ...budget, monthly_limit: Number(budget.monthly_limit),
          threshold_pct: Number(budget.threshold_pct) }, "Budget saved — alerts show on every import.");
      }}>
        
        <div className="field-grid">
          <label>Provider
            <select value={budget.provider} onChange={setB("provider")}>
              <option value="all">All providers</option><option value="aws">AWS</option>
              <option value="gcp">GCP</option><option value="azure">Azure</option>
            </select>
          </label>
          <label>Service contains<input value={budget.service} onChange={setB("service")} placeholder="optional, e.g. EC2" /></label>
          <label>Monthly limit $<input required type="number" min="1" value={budget.monthly_limit} onChange={setB("monthly_limit")} placeholder="1000" /></label>
          <label>Alert at %<input type="number" min="1" max="100" value={budget.threshold_pct} onChange={setB("threshold_pct")} /></label>
        </div>
        <div className="row"><button className="primary" disabled={busy}>Add budget</button></div>
        {(latest?.budgets || []).map((b) => (
          <div key={b.id} className="cost-budget">
            <span>{b.provider}{b.service ? " · " + b.service : ""}</span>
            <span>{money(b.spend)} / {money(b.monthly_limit)} ({b.pct}%)</span>
            <span className={"cost-status cost-" + b.status}>
              {b.status !== "ok" && <TriangleAlert size={13} />} {b.status}
            </span>
            <span className="cost-bar"><i style={{ width: Math.min(100, b.pct) + "%" }} /></span>
          </div>
        ))}
        {!data.budgets.length && <small>No budgets yet. Add one and every import is checked against it.</small>}
      </form></FormCard>
      {!imports.length && <p className="card empty-state">No billing imports yet. Load the sample or paste your first export above.</p>}
      {imports.map((imp) => (
        <article className="card stack cost-import" key={imp.id}>
          <div className="row wrap">
            <strong>{imp.provider.toUpperCase()} · {imp.name}</strong>
            <span className="cost-pill">{money(imp.summary.monthly_total)}/mo</span>
            <span className="cost-pill cost-save">save {money(imp.summary.savings_monthly)}/mo</span>
            <small className="right">{imp.summary.resources} resources · {fmtDate(imp.created_at)}</small>
          </div>
          <div className="cost-services">
            {(imp.summary.top_services || []).map((s) => (
              <span key={s.service}>{s.service} <b>{money(s.monthly_cost)}</b></span>
            ))}
          </div>
          {imp.findings.length > 0 && (
            <div className="cost-findings">
              {imp.findings.map((f) => (
                <div key={f.ref} className="cost-finding">
                  <span className="cost-ref">[{f.ref}]</span>
                  <div>
                    <b>{f.title}</b> — <code>{f.resource}</code>
                    <small>{f.detail} {f.action}</small>
                  </div>
                  <span className="cost-save-amt">
                    {f.savings_monthly ? money(f.savings_monthly) + "/mo" : "governance"}
                    <small>{f.confidence} confidence</small>
                  </span>
                </div>
              ))}
            </div>
          )}
          {!imp.findings.length && <small>No waste rules fired. Add cpu/status/age columns for idle &amp; unattached detection.</small>}
          {imp.ai_summary && <p className="cost-summary"><Sparkles size={14} /> {imp.ai_summary}
            <small> ({imp.ai_model ? "AI, cited" : "template"})</small></p>}
          <div className="row wrap">
            <button disabled={busy} onClick={() => act({ action: "summarize", id: imp.id }, "Summary ready.")}>
              <Sparkles size={14} /> AI summary (cited)
            </button>
            {data.admin && <button disabled={busy}
              onClick={() => act({ action: "delete", id: imp.id }, "Import deleted.")}>Delete import</button>}
          </div>
        </article>
      ))}
    </section>
  );
}
