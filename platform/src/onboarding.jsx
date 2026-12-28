import React, { useEffect, useRef, useState } from "react";
import { Building2, Check, Cpu, FlaskConical, Plug, ShieldCheck,
  Sparkles, Users, X } from "lucide-react";
import { fmtNumber } from "./format.js";
import "./onboarding.css";

const ICONS = { organization: Building2, model: Cpu, connectors: Plug,
  security: ShieldCheck, team: Users, demo: FlaskConical };

// Guided onboarding: Overview checklist card + first-run overlay wizard.
// Progress lives on the server (per person + workspace), so closing,
// skipping or dismissing always resumes at the saved step. Steps deep
// link into the real feature pages; the wizard changes nothing else.
export function Onboarding({ api, t = (key) => key, fail }) {
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const dialogRef = useRef(null);
  // Modal behaviour: focus moves in, Tab cycles, Escape dismisses,
  // focus returns to the opener (same contract as the phone drawer).
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement;
    const controls = () => [...(dialogRef.current?.querySelectorAll(
      "button:not([disabled]), a[href]") || [])];
    controls()[0]?.focus();
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        act({ action: "dismiss" }).then(() => setOpen(false));
        return;
      }
      if (e.key !== "Tab") return;
      const list = controls();
      if (!list.length) return;
      const first = list[0], last = list[list.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault(); first.focus();
      }
    };
    addEventListener("keydown", onKey);
    return () => { removeEventListener("keydown", onKey); opener?.focus?.(); };
  }, [open]);
  useEffect(() => {
    let live = true;
    api("onboarding").then((x) => {
      if (!live) return;
      setData(x);
      // First run: a fresh workspace (admin alone, nothing connected yet)
      // opens the wizard once; dismissal/completion persist server-side.
      if (x.status === "not_started" && x.admin &&
          x.signals?.fresh_workspace) setOpen(true);
    }).catch(() => {});
    return () => { live = false; };
  }, []);
  if (!data) return null;
  const act = async (body) => {
    setBusy(true);
    try {
      const next = await api("onboarding", body);
      setData(next);
      return next;
    } catch (e) { fail?.(e); return null; }
    finally { setBusy(false); }
  };
  const compact = ["completed", "dismissed"].includes(data.status);
  const steps = data.steps || [];
  const current = steps.find((s) => s.id === data.current_step) || steps[0];
  const index = Math.max(0, steps.indexOf(current));
  const stateOf = (id) => data.completed_steps.includes(id) ? "done"
    : data.skipped_steps.includes(id) ? "skipped" : "todo";
  const openWizard = async () => {
    if (data.status === "completed") await act({ action: "reset" });
    else if (data.status !== "in_progress") await act({ action: "resume" });
    setOpen(true);
  };
  const advance = async (action) => {
    const next = await act({ action, step: current.id });
    if (next?.status === "completed") setOpen(false);
  };
  return (
    <>
      {compact ? (
        <button className="setup-resume" data-no-localize disabled={busy} onClick={openWizard}>
          <Sparkles size={16} /> {t("onboarding.title")}
          <small>{data.status === "completed" ? t("onboarding.restart") : t("onboarding.resume")}</small>
        </button>
      ) : (
      <section className="card onboarding-card" data-no-localize
        aria-label={t("onboarding.title")}>
        <div className="onboarding-card-head">
          <span className="onboarding-badge"><Sparkles /></span>
          <div>
            <h2>{t("onboarding.title")}</h2>
            <small>{t("onboarding.subtitle")}</small>
          </div>
          <button className="primary right" disabled={busy}
            onClick={openWizard}>
            {data.done > 0 || data.status === "in_progress" ? t("onboarding.resume") : t("onboarding.start")}
          </button>
        </div>
        <div className="onboarding-progress" role="progressbar"
          aria-label={t("onboarding.title")}
          aria-valuenow={data.percent} aria-valuemin="0" aria-valuemax="100">
          <i style={{ width: data.percent + "%" }} />
        </div>
        <small>{t("onboarding.progress", {
          done: fmtNumber(data.done), total: fmtNumber(data.total),
          percent: fmtNumber(data.percent) })}</small>
        <ol className="onboarding-steps">
          {steps.map((step) => {
            const Icon = ICONS[step.id] || Sparkles;
            const state = stateOf(step.id);
            return (
              <li key={step.id} data-state={state}>
                <span>{state === "done" ? <Check /> : <Icon />}</span>
                {t(`onboarding.${step.id}.title`)}
                {state !== "todo" && (
                  <small>{t(state === "done"
                    ? "onboarding.done" : "onboarding.skipped")}</small>)}
              </li>);
          })}
        </ol>
      </section>)}
      {open && current && (
        <div className="onboarding-overlay" role="dialog" aria-modal="true" ref={dialogRef}
          aria-label={t("onboarding.title")} data-no-localize>
          <div className="onboarding-dialog">
            <div className="row">
              <small>{t("onboarding.stepOf", {
                current: fmtNumber(index + 1),
                total: fmtNumber(steps.length) })}</small>
              <button className="right" aria-label={t("onboarding.dismiss")}
                disabled={busy}
                onClick={async () => {
                  await act({ action: "dismiss" }); setOpen(false);
                }}><X /></button>
            </div>
            <div className="onboarding-progress" role="progressbar"
              aria-label={t("onboarding.title")}
              aria-valuenow={data.percent} aria-valuemin="0"
              aria-valuemax="100">
              <i style={{ width: data.percent + "%" }} />
            </div>
            <ol className="onboarding-dots">
              {steps.map((step) => (
                <li key={step.id} data-state={stateOf(step.id)}
                  data-current={step.id === current.id || undefined}>
                  <button disabled={busy}
                    aria-current={step.id === current.id ? "step" : undefined}
                    aria-label={t(`onboarding.${step.id}.title`)}
                    onClick={() => act({ action: "goto", step: step.id })}>
                    {stateOf(step.id) === "done" ? <Check /> : null}
                  </button>
                </li>))}
            </ol>
            <h2>{t(`onboarding.${current.id}.title`)}</h2>
            <p>{t(`onboarding.${current.id}.body`)}</p>
            {current.id === "organization" && data.signals?.organization && (
              <p className="onboarding-signal">{data.signals.organization}</p>)}
            {current.id === "model" && data.signals?.model && (
              <p className="onboarding-signal">{data.signals.model}</p>)}
            {current.id === "team" && data.signals?.people != null && (
              <p className="onboarding-signal">
                {fmtNumber(data.signals.people)}</p>)}
            <div className="row wrap onboarding-actions">
              <a className="button" href={current.hash}
                onClick={() => setOpen(false)}>
                {t(`onboarding.${current.id}.action`)}</a>
              <button disabled={busy}
                onClick={() => advance("skip_step")}>
                {t("onboarding.skipStep")}</button>
              <button className="primary right" disabled={busy}
                onClick={() => advance("complete_step")}>
                {index === steps.length - 1
                  ? t("onboarding.finish") : t("onboarding.markDone")}
              </button>
            </div>
            <div className="row">
              <button disabled={busy || index === 0}
                onClick={() => act({ action: "goto",
                  step: steps[index - 1].id })}>
                {t("action.back")}</button>
              <button className="right" disabled={busy}
                onClick={async () => {
                  const next = await act({ action: "finish" });
                  if (next) setOpen(false);
                }}>{t("onboarding.finish")}</button>
            </div>
          </div>
        </div>)}
    </>
  );
}
