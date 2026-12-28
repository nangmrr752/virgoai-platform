import React, { useState } from "react";
import { fmtNumber } from "./format.js";
import { compareCosts, outlook } from "./cost-plan.js";

export function CostPlan({ report, money }) {
  const [rates, set] = useState({ input: "", output: "", local: "" });
  const m = report.month,
    estimate = outlook(m, report.end),
    costs = compareCosts(m, rates);
  return (
    <details className="cost-plan">
      <summary>Month-end forecast and cost comparison</summary>
      <div className="stack">
        {estimate ? (
          <>
            <div className="gov-grid">
              <div className="gov-outcome">
                <small>Projected tokens</small>
                <strong>{fmtNumber(estimate.tokens)}</strong>
                {m.limit > 0 && (
                  <small>
                    {fmtNumber(Math.abs(m.limit - estimate.tokens))}{" "}
                    {estimate.tokens > m.limit
                      ? "over limit"
                      : "remaining at month end"}
                  </small>
                )}
              </div>
              <div className="gov-outcome">
                <small>Projected priced usage</small>
                <strong>{money(estimate.usd)}</strong>
                {estimate.usd !== null && m.alert > 0 && (
                  <small>
                    {money(Math.abs(estimate.usd - m.alert))}{" "}
                    {estimate.usd > m.alert
                      ? "above alert"
                      : estimate.usd === m.alert
                        ? "remaining to alert"
                        : "below alert"}
                  </small>
                )}
              </div>
            </div>
            <small>
              Based on the average pace since the start of this UTC month.
              Missing prices are excluded. Actual usage may change.
            </small>
          </>
        ) : (
          <small>
            A forecast needs recorded usage and at least 24 hours of this UTC
            month.
          </small>
        )}
        {m.tokens > 0 && (
          <>
            <strong>Compare local and cloud rates</strong>
            <small>
              Replay this month’s {fmtNumber(m.input)} input and{" "}
              {fmtNumber(m.output)} output tokens at hypothetical USD rates per
              million tokens. Include hardware and power in your blended local
              rate. Values stay on this page.
            </small>
            <div className="cost-rates">
              {[
                ["input", "Cloud input"],
                ["output", "Cloud output"],
                ["local", "Local blended"],
              ].map(([key, label]) => (
                <label key={key}>
                  {label}
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="USD / 1M"
                    value={rates[key]}
                    onChange={(e) => set({ ...rates, [key]: e.target.value })}
                  />
                </label>
              ))}
            </div>
            <output aria-live="polite">
              {costs ? (
                <>
                  Cloud {money(costs.cloud)} · Local {money(costs.local)} ·{" "}
                  {money(Math.abs(costs.cloud - costs.local))} difference
                </>
              ) : (
                "Enter three nonnegative rates to compare this workload."
              )}
            </output>
          </>
        )}
      </div>
    </details>
  );
}
