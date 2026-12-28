// Extrapolate only after a full day. No assumptions about future price changes.
export function outlook(month, snapshot) {
  const end = new Date(snapshot);
  const y = end.getUTCFullYear(),
    m = end.getUTCMonth();
  const start = Date.UTC(y, m, 1);
  const elapsed = end.getTime() - start;
  if (!(elapsed >= 86400000) || !month.tokens) return null;
  const factor = (Date.UTC(y, m + 1, 1) - start) / elapsed;
  return {
    tokens: Math.round(month.tokens * factor),
    usd: month.pricedModels ? month.usd * factor : null,
  };
}

export function compareCosts(month, rates) {
  const values = [rates.input, rates.output, rates.local];
  if (
    !month.tokens ||
    !values.every(
      (v) =>
        typeof v === "string" &&
        v.trim() &&
        Number.isFinite(Number(v)) &&
        Number(v) >= 0,
    )
  )
    return null;
  const cloud =
    (month.input * Number(rates.input) + month.output * Number(rates.output)) /
    1e6;
  if (!Number.isFinite(cloud)) return null;
  const local = (month.tokens * Number(rates.local)) / 1e6;
  return Number.isFinite(local) ? { cloud, local } : null;
}
