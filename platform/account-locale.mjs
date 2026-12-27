// Account language sync: the EN/KM choice persists server-side per
// person + workspace, so signing in on another device restores it.
// Signed-out screens keep the browser/localStorage fallback; the account
// preference wins once a session exists. Clearing the preference returns
// the account to that browser fallback. Only the two shipped locales are
// accepted — anything else is refused, never silently coerced.
export const ACCOUNT_LOCALES = ["en", "km"];

export function normalizeAccountLocale(value) {
  if (value == null || value === "") return null;
  const tag = String(value).trim().toLowerCase();
  if (tag === "en" || tag.startsWith("en-") || tag.startsWith("en_")) return "en";
  if (tag === "km" || tag.startsWith("km-") || tag.startsWith("km_")) return "km";
  return undefined; // unsupported: caller refuses
}

// Resolution order after sign-in: account preference, then the choice
// stored on this browser, then the browser language, then English.
export function resolveAccountLocale({ account, stored, browser } = {}) {
  const fromAccount = normalizeAccountLocale(account);
  if (fromAccount) return { locale: fromAccount, source: "account" };
  const fromStored = normalizeAccountLocale(stored);
  if (fromStored) return { locale: fromStored, source: "browser" };
  const fromBrowser = normalizeAccountLocale(browser);
  if (fromBrowser) return { locale: fromBrowser, source: "browser" };
  return { locale: "en", source: "browser" };
}

export async function accountLocaleState({ one }, user) {
  if (!user) return { locale: null, source: "browser", supported: ACCOUNT_LOCALES };
  const row = await one(
    "select locale,updated_at from account_locale_preferences where team=$1 and person_id=$2",
    user.team, user.id,
  ).catch(() => null);
  const locale = normalizeAccountLocale(row?.locale) || null;
  return {
    locale,
    source: locale ? "account" : "browser",
    supported: ACCOUNT_LOCALES,
    updated_at: row?.updated_at || null,
  };
}

export function installAccountLocale(app, { one, check }) {
  const base = "/api/account/locale";
  app.get(base, async (req, res) => {
    res.json(await accountLocaleState({ one }, req.user));
  });
  app.post(base, async (req, res) => {
    const raw = req.body?.locale;
    const locale = normalizeAccountLocale(raw);
    check(locale !== undefined,
      `locale must be one of ${ACCOUNT_LOCALES.join(", ")} or null for browser default`,
      400);
    if (locale === null) {
      await one(
        "delete from account_locale_preferences where team=$1 and person_id=$2 returning id",
        req.user.team, req.user.id,
      ).catch(() => null);
    } else {
      await one(
        `insert into account_locale_preferences (team,person_id,locale)
         values($1,$2,$3)
         on conflict(team,person_id) do update
          set locale=excluded.locale, updated_at=now()
         returning id`,
        req.user.team, req.user.id, locale,
      );
    }
    res.json(await accountLocaleState({ one }, req.user));
  });
}
