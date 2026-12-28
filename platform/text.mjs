// "1 event", "29 events", "2 policies": counts in reports, reasons and history.
// `words` marks the plural ending the way the catalog does: "attack chain(s)".
export const many = (n, words) => {
  const one = Number(n) === 1;
  return `${n} ` + words
    .replace(/y\(ies\)/g, one ? "y" : "ies")
    .replace(/is\(es\)/g, one ? "is" : "es")
    .replace(/\((s|es)\)/g, one ? "" : "$1");
};

// "pending_approval" is a stored code; people read "pending approval".
export const words = (code) => String(code ?? "").replaceAll("_", " ");
