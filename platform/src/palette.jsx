import React, { useEffect, useRef, useState } from "react";
import { translate } from "./i18n.js";
import {
  BookOpen,
  Bot,
  Headphones,
  LoaderCircle,
  MessageSquare,
  Search,
  ShieldAlert,
} from "lucide-react";

const icons = {
  Conversations: MessageSquare,
  Tickets: Headphones,
  Incidents: ShieldAlert,
  Documents: BookOpen,
  Bots: Bot,
};

// Marks the search words inside a result.
export function Marked({ text, query }) {
  const words = query.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return text;
  const pattern = new RegExp(
    "(" +
      words
        .sort((a, b) => b.length - a.length)
        .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join("|") +
      ")",
    "gi",
  );
  return text
    .split(pattern)
    .map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
}

// One box for pages, actions and everything the person can open.
export function Palette({ actions, api, initial = "", openResult, close, t = (key, params) => translate("en", key, params) }) {
  const [query, setQuery] = useState(initial);
  const [cursor, setCursor] = useState(0);
  const [found, setFound] = useState({ q: "", results: [] });
  const [failed, setFailed] = useState("");
  const list = useRef(null);
  // Read during the first render, before the search box takes focus.
  const [opener] = useState(() => document.activeElement);
  const q = query.trim();
  const searching = q.length >= 2 && found.q !== q && !failed;
  useEffect(() => () => opener?.focus?.(), []);
  useEffect(() => {
    setFailed("");
    if (q.length < 2) return;
    let stale = false;
    const timer = setTimeout(
      () =>
        api("search", { q })
          .then((r) => !stale && setFound({ q, results: r.results }))
          .catch((e) => !stale && setFailed(e.message)),
      220,
    );
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [q]);
  const pages = actions.filter((i) =>
    (i.label + " " + i.hint + " " + (i.keywords || "")).toLowerCase().includes(q.toLowerCase()),
  );
  // Earlier results stay until the new ones arrive, so the list does not flicker.
  const results = q.length >= 2 && !failed ? found.results : [];
  const groups = [
    [t("palette.pagesAndActions"), pages.map((i) => ({ ...i, title: i.label }))],
    ...Object.keys(icons).map((type) => [
      t("palette.group." + type),
      results
        .filter((r) => r.type === type)
        .map((r) => ({ ...r, Icon: icons[type], run: () => openResult(r) })),
    ]),
  ].filter(([, items]) => items.length);
  const items = groups.flatMap(([, group]) => group);
  const active = Math.min(cursor, items.length - 1);
  useEffect(() => {
    list.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [active, items.length]);
  const pick = (item) => {
    if (!item) return;
    close();
    item.run();
  };
  let n = -1;
  return (
    <div className="palette-veil" onClick={close}>
      <div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label={t("palette.label")}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="palette-input">
          {searching ? <LoaderCircle className="spin" /> : <Search />}
          <input
            autoFocus
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-autocomplete="list"
            aria-activedescendant={active >= 0 ? "palette-" + active : undefined}
            aria-label={t("palette.searchEverything")}
            maxLength={100}
            placeholder={t("palette.placeholder")}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setCursor(0);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              const move = { ArrowDown: 1, ArrowUp: -1 }[e.key];
              if (move && items.length) {
                e.preventDefault();
                setCursor((active + move + items.length) % items.length);
              } else if (e.key === "Enter") {
                e.preventDefault();
                pick(items[active]);
              } else if (e.key === "Tab") e.preventDefault();
            }}
          />
          <button className="palette-close" tabIndex={-1} aria-label={t("palette.close")} onClick={close}>
            <kbd>esc</kbd>
          </button>
        </div>
        <div
          className="palette-list"
          id="palette-list"
          role="listbox"
          aria-label={t("palette.results")}
          ref={list}
        >
          {groups.map(([name, group]) => (
            <div key={name} role="group" aria-label={name}>
              <small className="palette-group" aria-hidden="true">
                {name}
              </small>
              {group.map((item) => {
                const index = ++n;
                const { Icon } = item;
                return (
                  <button
                    key={index}
                    id={"palette-" + index}
                    role="option"
                    tabIndex={-1}
                    aria-selected={index === active}
                    className={
                      (index === active ? "active" : "") +
                      (Icon ? " palette-result" : "")
                    }
                    onMouseMove={() => index !== active && setCursor(index)}
                    onClick={() => pick(item)}
                  >
                    {Icon && <Icon />}
                    {Icon ? (
                      <span>
                        <span className="palette-title">
                          <strong>
                            <Marked text={item.title} query={q} />
                          </strong>
                          <small>{item.meta}</small>
                        </span>
                        {item.text && (
                          <small className="palette-text">
                            <Marked text={item.text} query={q} />
                          </small>
                        )}
                      </span>
                    ) : (
                      <>
                        <strong>{item.title}</strong>
                        <small>{item.hint}</small>
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <p className="palette-status" role="status">
          {failed
            ? t("palette.unavailable", { error: failed })
            : searching
              ? t("palette.searching")
              : !items.length
                ? t("palette.noMatches", { query: q })
                : q.length < 2
                  ? t("palette.typeToSearch")
                  : ""}
        </p>
        <footer>
          <span>
            <kbd>↑↓</kbd> {t("palette.navigate")}
          </span>
          <span>
            <kbd>↵</kbd> {t("palette.open")}
          </span>
          <span>
            <kbd>?</kbd> {t("palette.openSearch")}
          </span>
        </footer>
      </div>
    </div>
  );
}
