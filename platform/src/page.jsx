import React, { Children, isValidElement } from "react";

// Shared building blocks for feature pages. The shell shows the page title and
// a one-line description, so a page starts with its background notes (closed),
// its numbers, and then its content.

/** Longer background about a feature, closed until someone wants it. */
export function PageIntro({ note, actions, children }) {
  return (
    <div className="page-intro">
      <details className="page-about">
        <summary>How this works</summary>
        <div>
          {note && <strong>{note}</strong>}
          <p>{children}</p>
        </div>
      </details>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

const ALERT = /(-bad|-warn|-critical|-overdue|-due|-off-target)\b/;
const isAction = (node) =>
  isValidElement(node) && node.type !== "span" && node.type !== "small";

// "3 target(s)" reads as "3 targets". Khmer keeps the original phrase, which is
// the key its catalog translates.
function plural(text, value) {
  if (typeof text !== "string" || document.documentElement.lang === "km") return text;
  return text
    .replace(/y\(ies\)/g, value === 1 ? "y" : "ies")
    .replace(/is\(es\)/g, value === 1 ? "is" : "es")
    .replace(/\((s|es)\)/g, value === 1 ? "" : "$1");
}

/** `{count(n, "target(s)")}` in place of `{n} target(s)`. */
export const count = (value, words) => [value, " ", plural(words, Number(value))];

function Stat({ node }) {
  if (!isValidElement(node)) return <span className="stat-note">{node}</span>;
  // "12 domains" can arrive as one string; "3/9" is a phrase, not a count.
  const parts = Children.toArray(node.props.children).flatMap((x) => {
    const split = typeof x === "string" && x.match(/^\s*(\d[\d.,]*%?)(\s+.*)$/s);
    return split ? [split[1], split[2]] : [x];
  });
  const at = parts.findIndex((x) => !isValidElement(x));
  const first = parts[at];
  const number = typeof first === "number" ? String(first)
    : /^[\d.,]+%?$/.test(String(first ?? "").trim()) ? String(first).trim() : null;
  if (number === null || String(parts[at + 1] ?? "").trim().startsWith("/"))
    return <span className="stat-note">{node.props.children}</span>;
  const value = Number(number.replace(/[,%]/g, ""));
  const tone = value !== 0 && ALERT.test(node.props.className || "") ? " alert" : "";
  return (
    <span className={"stat-item" + tone}>
      <strong>{number}</strong>
      <span>{parts.slice(at + 1).map((x, i) =>
        <React.Fragment key={i}>{plural(x, value)}</React.Fragment>)}</span>
    </span>
  );
}

/** A page's numbers on the left, its buttons on the right. Colour is used only
 *  for a non-zero count that needs attention. */
export function StatBar({ children }) {
  const all = Children.toArray(children).filter((x) => typeof x !== "string" || x.trim());
  const stats = all.filter((x) => !isAction(x));
  const actions = all.filter(isAction);
  return (
    <div className="stat-bar">
      <div className="stat-list">{stats.map((x, i) => <Stat key={x.key ?? i} node={x} />)}</div>
      {!!actions.length && <div className="page-actions">{actions}</div>}
    </div>
  );
}

/** A form that is open while a page is still empty and closed once it has
 *  something to show. */
export function FormCard({ title, note, open = false, className = "", children }) {
  const [start] = React.useState(open);
  return (
    <details className={"card form-card " + className} open={start}>
      <summary>
        <strong>{title}</strong>
        {note && <small>{note}</small>}
      </summary>
      <div className="stack">{children}</div>
    </details>
  );
}
