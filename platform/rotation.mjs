// On-call rotation: one ordered roster per workspace, handing over daily or
// weekly at local midnight in the rotation's timezone. Pure date math on
// day ordinals (days since the Unix epoch, UTC), so DST and the server's own
// timezone never shift a handover. Settings live in
// workspace_notifications.config.rotation next to the escalation settings;
// who is on call is computed on read, never stored, so there is no scheduler
// to keep in sync. Date overrides (swaps, holidays) win over the roster.

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

function bad(message) {
  throw Object.assign(Error(message), { status: 400, public: true });
}

// "YYYY-MM-DD" -> day ordinal, or null when it is not a real calendar date.
export function dateToOrdinal(value) {
  if (typeof value !== "string" || !DATE.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const ms = Date.UTC(year, month - 1, day);
  const date = new Date(ms);
  // Reject overflow dates such as 2026-02-30, which Date.UTC rolls over.
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return null;
  return ms / DAY_MS;
}

export function ordinalToDate(ordinal) {
  return new Date(ordinal * DAY_MS).toISOString().slice(0, 10);
}

// The calendar date an instant falls on in a timezone, as a day ordinal.
export function localDateOrdinal(at, timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at);
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return Date.UTC(get("year"), get("month") - 1, get("day")) / DAY_MS;
}

function validTimezone(value) {
  if (typeof value !== "string" || !value.trim() || value.length > 64)
    return null;
  try {
    // Canonicalizes aliases and case ("utc" -> "UTC"); throws on unknown zones.
    return new Intl.DateTimeFormat("en", { timeZone: value.trim() })
      .resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

function memberId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// Validate and normalize a rotation save. eligibleIds (a Set of people ids
// who may own incidents in the workspace) gates members and override users;
// pass null to skip that check when re-reading stored settings, where a
// member may since have left — resolution then simply finds nobody.
export function validateRotation(input = {}, eligibleIds = null) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    bad("Rotation settings must be an object");
  const enabled = input.enabled === true;
  if (!Array.isArray(input.members ?? [])) bad("Rotation members must be a list");
  const members = [];
  for (const raw of input.members ?? []) {
    const id = memberId(raw);
    if (!id) bad("Rotation members must be people in this workspace");
    if (eligibleIds && !eligibleIds.has(id))
      bad("Rotation members must be eligible incident owners in this workspace");
    if (!members.includes(id)) members.push(id);
  }
  if (members.length > 20) bad("A rotation holds at most 20 members");
  if (enabled && !members.length)
    bad("Add at least one member before enabling the rotation");
  const period = input.period ?? "weekly";
  if (!["daily", "weekly"].includes(period))
    bad("Rotation period must be daily or weekly");
  const startDate =
    input.start_date ?? ordinalToDate(Math.floor(Date.now() / DAY_MS));
  if (dateToOrdinal(startDate) === null)
    bad("Rotation start date must be a real date (YYYY-MM-DD)");
  const timezone = validTimezone(input.timezone ?? "UTC");
  if (!timezone) bad("Rotation timezone must be an IANA timezone, e.g. Asia/Phnom_Penh");
  if (!Array.isArray(input.overrides ?? [])) bad("Rotation overrides must be a list");
  if ((input.overrides ?? []).length > 50)
    bad("A rotation holds at most 50 overrides");
  const overrides = (input.overrides ?? []).map((raw) => {
    const userId = memberId(raw?.user_id);
    if (!userId) bad("Each override needs a person");
    if (eligibleIds && !eligibleIds.has(userId))
      bad("Override people must be eligible incident owners in this workspace");
    const from = dateToOrdinal(raw?.from);
    const to = dateToOrdinal(raw?.to);
    if (from === null || to === null)
      bad("Override dates must be real dates (YYYY-MM-DD)");
    if (from > to) bad("An override must end on or after it starts");
    return { user_id: userId, from: raw.from, to: raw.to };
  });
  return {
    enabled,
    members,
    period,
    start_date: startDate,
    timezone,
    auto_assign: input.auto_assign === true,
    overrides,
  };
}

// Stored settings, normalized defensively; null when absent or unreadable.
export function rotationSettings(config = {}) {
  if (!config?.rotation) return null;
  try {
    return validateRotation(config.rotation, null);
  } catch {
    return null;
  }
}

const periodDays = (rotation) => (rotation.period === "daily" ? 1 : 7);

// Who holds a given local date: { user_id, override } or null. The last
// override covering the date wins, so a later swap can supersede an earlier
// one without deleting it.
export function onCallForOrdinal(rotation, ordinal) {
  if (!rotation?.enabled || !rotation.members?.length) return null;
  const start = dateToOrdinal(rotation.start_date);
  if (start === null || ordinal < start) return null;
  let override = null;
  for (const entry of rotation.overrides ?? []) {
    const from = dateToOrdinal(entry.from);
    const to = dateToOrdinal(entry.to);
    if (from !== null && to !== null && ordinal >= from && ordinal <= to)
      override = entry.user_id;
  }
  if (override) return { user_id: override, override: true };
  const index =
    Math.floor((ordinal - start) / periodDays(rotation)) %
    rotation.members.length;
  return { user_id: rotation.members[index], override: false };
}

// The member on call at an instant (default now), or null when the rotation
// is off, empty, or has not started yet in its own timezone.
export function effectiveOnCall(rotation, at = new Date()) {
  if (!rotation?.enabled || !rotation.members?.length) return null;
  let ordinal;
  try {
    ordinal = localDateOrdinal(at, rotation.timezone || "UTC");
  } catch {
    return null;
  }
  return onCallForOrdinal(rotation, ordinal)?.user_id ?? null;
}

// The next shifts from the current period (or from start_date when the
// rotation starts in the future). An override is reflected when it covers a
// period's first day; a mid-period override still wins day by day in
// effectiveOnCall, it just is not previewed here.
export function upcomingShifts(rotation, at = new Date(), count = 5) {
  if (!rotation?.enabled || !rotation.members?.length) return [];
  const start = dateToOrdinal(rotation.start_date);
  if (start === null) return [];
  let today;
  try {
    today = localDateOrdinal(at, rotation.timezone || "UTC");
  } catch {
    return [];
  }
  const days = periodDays(rotation);
  const first =
    today < start
      ? start
      : start + Math.floor((today - start) / days) * days;
  const shifts = [];
  for (let i = 0; i < count; i++) {
    const from = first + i * days;
    const holder = onCallForOrdinal(rotation, from);
    if (!holder) continue;
    shifts.push({
      user_id: holder.user_id,
      from_date: ordinalToDate(from),
      to_date: ordinalToDate(from + days - 1),
      override: holder.override,
    });
  }
  return shifts;
}
