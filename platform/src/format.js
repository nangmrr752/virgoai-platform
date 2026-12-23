// One date style for the whole product, in the viewer's own language and time zone.
const parse = (value) =>
  new Date(
    // A plain date has no time zone, so keep the calendar day as written.
    typeof value === "string" && /^\d{4}-\d\d-\d\d$/.test(value)
      ? value + "T00:00"
      : value,
  );
const format = (value, options) =>
  value ? parse(value).toLocaleString([], options) : "—";

export const fmtDate = (value) =>
  format(value, { dateStyle: "medium", timeStyle: "short" });
export const fmtDay = (value) => format(value, { dateStyle: "medium" });
export const fmtTime = (value) => format(value, { timeStyle: "short" });
// "1 file", "3 files"
export const plural = (n, word, many = word + "s") =>
  n + " " + (Number(n) === 1 ? word : many);
// Short form for lists, where the year adds nothing.
export const fmtShort = (value) =>
  format(value, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
