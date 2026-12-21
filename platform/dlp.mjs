import { maskDraft } from "./src/mask.js";

const email =
  /[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})+/gi;
const card = /\b\d(?:[ -]?\d){12,18}\b/g;
const classified = /\b(?:confidential|restricted|internal use only)\b/i;

function paymentNumber(value) {
  const digits = value.replace(/\D/g, "");
  if (/^(\d)\1+$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let n = Number(digits[digits.length - i - 1]);
    if (i % 2) n *= 2;
    sum += n > 9 ? n - 9 : n;
  }
  return sum % 10 === 0;
}

// Inspect the final provider payload. Never rewrite tool schemas, arguments,
// routing IDs or message roles. Reject sensitive structured data instead.
export function protect(data, mode, local) {
  if (data instanceof FormData)
    return { reason: "Data protection requires text input" };
  let reason,
    changed = false,
    confidential = false;
  function visit(value, path) {
    if (Array.isArray(value)) return value.map((v) => visit(v, path + "[]"));
    if (value && typeof value === "object")
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [
          k,
          visit(v, path ? path + "." + k : k),
        ]),
      );
    if (typeof value !== "string") return value;
    if (!local && classified.test(value)) confidential = true;
    const clean = maskDraft(value)
      .replace(email, "[email]")
      .replace(card, (number) =>
        paymentNumber(number) ? "[payment number]" : number,
      );
    if (clean === value) return value;
    changed = true;
    if (mode === "block") reason = "Sensitive data in model input";
    else if (
      ![
        "messages[].content",
        "messages[].content[].text",
        "input",
        "input[]",
      ].includes(path)
    )
      reason = "Sensitive data in structured input";
    return clean;
  }
  const payload = visit(data, "");
  if (confidential) reason = "Confidential text requires a private endpoint";
  return { payload, changed, reason };
}

// Preserve document labels when retrieval returns a later page or sheet.
export function labeledText(doc, text) {
  return (classified.test(doc.title) || classified.test(doc.body)) &&
    !classified.test(text)
    ? "[Confidential]\n" + text
    : text;
}
