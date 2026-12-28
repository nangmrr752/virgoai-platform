// One date/number style for the whole product, in the language chosen in
// the shell (English / Khmer) and the viewer's own time zone. The shell
// calls setFormatLocale whenever the language switcher changes, so every
// page using these helpers follows without threading props through.
import { INTL_LOCALE, normalizeLocale } from "./i18n.js";

let currentLocale = "en";
export function setFormatLocale(locale) {
  currentLocale = normalizeLocale(locale);
  return currentLocale;
}
export function getFormatLocale() {
  return currentLocale;
}
const intl = () => INTL_LOCALE[currentLocale];
const isKm = () => currentLocale === "km";

const parse = (value) =>
  new Date(
    // A plain date has no time zone, so keep the calendar day as written.
    typeof value === "string" && /^\d{4}-\d\d-\d\d$/.test(value)
      ? value + "T00:00"
      : value,
  );
const format = (value, options) =>
  value ? parse(value).toLocaleString(intl(), options) : "—";

// Khmer formatting is deterministic instead of relying on the browser's ICU
// data: some Chromium builds ship without km data and silently fall back to
// en-US, which would show English dates under a Khmer shell.
const KHMER_DIGITS = "០១២៣៤៥៦៧៨៩";
const KHMER_MONTHS = [
  "មករា", "កុម្ភៈ", "មីនា", "មេសា", "ឧសភា", "មិថុនា",
  "កក្កដា", "សីហា", "កញ្ញា", "តុលា", "វិច្ឆិកា", "ធ្នូ",
];
const khmerDigits = (text) =>
  String(text).replace(/\d/g, (d) => KHMER_DIGITS[Number(d)]);
const kmDay = (d) =>
  khmerDigits(d.getDate()) + " " + KHMER_MONTHS[d.getMonth()] + " " +
  khmerDigits(d.getFullYear());
const kmTime = (d) => {
  const h24 = d.getHours();
  return khmerDigits(h24 % 12 || 12) + ":" +
    khmerDigits(String(d.getMinutes()).padStart(2, "0")) +
    (h24 < 12 ? " AM" : " PM");
};

export const fmtDate = (value) =>
  !value ? "—" : isKm()
    ? kmDay(parse(value)) + ", " + kmTime(parse(value))
    : format(value, { dateStyle: "medium", timeStyle: "short" });
export const fmtDay = (value) =>
  !value ? "—" : isKm() ? kmDay(parse(value)) : format(value, { dateStyle: "medium" });
export const fmtTime = (value) =>
  !value ? "—" : isKm() ? kmTime(parse(value)) : format(value, { timeStyle: "short" });
// Log and evidence lines, where seconds matter.
export const fmtStamp = (value) => {
  if (!value) return "—";
  if (!isKm()) return format(value, { dateStyle: "medium", timeStyle: "medium" });
  const d = parse(value), [clock, half] = kmTime(d).split(" ");
  return kmDay(d) + ", " + clock + ":" +
    khmerDigits(String(d.getSeconds()).padStart(2, "0")) + " " + half;
};
// Short form for lists, where the year adds nothing.
export const fmtShort = (value) => {
  if (!value) return "—";
  if (!isKm())
    return format(value, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  const d = parse(value);
  return khmerDigits(d.getDate()) + " " + KHMER_MONTHS[d.getMonth()] +
    ", " + kmTime(d);
};
// Axis/list label: "Dec 27" / "២៧ ធ្នូ".
export const fmtMonthDay = (value) => {
  if (!value) return "—";
  if (!isKm()) return format(value, { month: "short", day: "numeric" });
  const d = parse(value);
  return khmerDigits(d.getDate()) + " " + KHMER_MONTHS[d.getMonth()];
};

// km grouping is "." and the decimal mark is "," (១.២៣៤,៥).
const kmNumber = (text) =>
  khmerDigits(
    text.replace(/,/g, "\u0001").replace(/\./g, ",").replace(/\u0001/g, "."),
  );
export const fmtNumber = (value, options) =>
  value == null || Number.isNaN(Number(value))
    ? "—"
    : isKm()
      ? kmNumber(new Intl.NumberFormat("en-US", options).format(Number(value)))
      : new Intl.NumberFormat(intl(), options).format(Number(value));
export const fmtPercent = (value, digits = 0) =>
  value == null || Number.isNaN(Number(value))
    ? "—"
    : isKm()
      ? kmNumber(new Intl.NumberFormat("en-US", {
          style: "percent",
          minimumFractionDigits: digits,
          maximumFractionDigits: digits,
        }).format(Number(value)))
      : new Intl.NumberFormat(intl(), {
          style: "percent",
          minimumFractionDigits: digits,
          maximumFractionDigits: digits,
        }).format(Number(value));
export const fmtCurrency = (value, currency = "USD") => {
  if (value == null || Number.isNaN(Number(value))) return "—";
  if (!isKm())
    return new Intl.NumberFormat(intl(), { style: "currency", currency }).format(
      Number(value),
    );
  const text = new Intl.NumberFormat("en-US", { style: "currency", currency })
    .format(Number(value));
  // Khmer puts the symbol after the amount: ១.២៣៤,៥០$
  const symbol = text.replace(/[\d.,\s-]/g, "");
  const amount = kmNumber(text.replace(/[^\d.,-]/g, ""));
  return amount + symbol;
};

// "1 file", "3 files". Khmer has no plural suffix, so the noun is unchanged
// and only the numeral localizes.
export const plural = (n, word, many = word + "s") =>
  fmtNumber(n) +
  " " +
  (currentLocale === "km" || Number(n) === 1 ? word : many);
