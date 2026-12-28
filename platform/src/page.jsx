import React, { Children, isValidElement, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Info, Plus, RefreshCw, X } from "lucide-react";

// Shared building blocks for feature pages. The shell shows the page title and
// a one-line description, so a page starts with its background notes (closed),
// its numbers, and then its content.

// Buttons belong beside the page title. The shell renders #page-actions there;
// without it (a feature shown inside another page) they stay where they are.
function HeaderActions({ children, className }) {
  const [slot, setSlot] = useState(null);
  useLayoutEffect(() => setSlot(document.getElementById("page-actions")), []);
  const body = <div className={"page-actions " + className}>{children}</div>;
  return slot ? createPortal(body, slot) : body;
}

/** Longer background about a feature, opened from beside the title. */
export function PageIntro({ note, actions, children }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <HeaderActions className="act-about">
        <button className="about-toggle" aria-expanded={open} aria-controls={id}
          onClick={() => setOpen(!open)}>
          <Info size={15} /> <span>How this works</span>
        </button>
      </HeaderActions>
      {actions && <HeaderActions className="act-page">{actions}</HeaderActions>}
      <div id={id} className="page-about card" hidden={!open}>
        {note && <strong>{note}</strong>}
        <p>{children}</p>
      </div>
    </>
  );
}

const ALERT = /(-bad|-warn|-critical|-overdue|-due|-off-target)\b/;
// Refresh is on nearly every page; its icon is enough beside the title.
const compact = (node) => {
  const inner = Children.toArray(node.props.children);
  const text = inner.filter((x) => typeof x === "string").join("").trim();
  return text === "Refresh" && inner.some((x) => x.type === RefreshCw)
    ? React.cloneElement(node, { "aria-label": "Refresh", title: "Refresh", className: "icon-only" },
        <RefreshCw size={16} />)
    : node;
};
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

// Numbers that arrive inside a phrase: "worst risk 70/100", "6/6 policies on",
// "USD 1,200.00/mo fees".
function splitPhrase(node) {
  const parts = Children.toArray(node.props.children);
  if (!parts.length || parts.some(isValidElement)) return null;
  const text = parts.join("").replace(/\s+/g, " ").trim();
  let m = text.match(/^(\d+d [a-z ]+?) ([\d.,]+%|—)$/);
  if (m) return [m[2], m[1]];
  m = text.match(/^((?:[A-Z]{3} )?[\d០-៩.,]+(?:\/\d+|%)?)(?:\s+(\D.*)|(\/mo .*))$/);
  if (m) return [m[1], m[2] || m[3]];
  m = text.match(/^([^\d·]*[^\d·\s])\s+(~?[\d០-៩.,]+(?:\/\d+|%)?)$/);
  return m && [m[2], m[1]];
}

function Stat({ node }) {
  const pair = isValidElement(node) && splitPhrase(node);
  if (!pair)
    return <span className="stat-note">{isValidElement(node) ? node.props.children : node}</span>;
  const wide = pair[0].length > 8 ? " wide" : "";
  const value = Number(pair[0].replace(/[,%]/g, "").replace(/[០-៩]/g, (d) => "០១២៣៤៥៦៧៨៩".indexOf(d)));
  const tone = value === 0 ? " zero"
    : ALERT.test(node.props.className || "") ? " alert" : "";
  return (
    <span className={"stat-item" + tone + wide}>
      <strong>{pair[0]}</strong>
      <span>{plural(pair[1], value)}</span>
    </span>
  );
}

/** A page's numbers. Its buttons move beside the page title. Colour is used
 *  only for a non-zero count that needs attention. */
export function StatBar({ children }) {
  const all = Children.toArray(children).filter((x) => typeof x !== "string" || x.trim());
  const stats = all.filter((x) => !isAction(x));
  const buttons = all.filter((x) => isAction(x) && x.type !== "label");
  const controls = all.filter((x) => isAction(x) && x.type === "label");
  return (
    <div className="stat-bar">
      <div className="stat-list">{stats.map((x, i) => <Stat key={x.key ?? i} node={x} />)}</div>
      {controls}
      {!!buttons.length && <HeaderActions className="act-page">{buttons.map(compact)}</HeaderActions>}
    </div>
  );
}

const CREATES = /^(New|Add|Register|Create|Plant|Place|Link)\b/;

/** A form that is open while a page is still empty. Once the page has something
 *  to show, it opens from a button beside the title. `pinned` keeps it open. */
export function FormCard({ title, note, open = false, pinned = false, className = "", children }) {
  const [shown, setShown] = useState(open || pinned);
  const card = useRef(null);
  const trigger = useRef(null);
  const id = useId();
  const show = () => {
    setShown(true);
    requestAnimationFrame(() => {
      card.current?.scrollIntoView({ block: "nearest" });
      card.current?.querySelector(".form-body :is(input, select, textarea):not(:disabled)")
        ?.focus({ preventScroll: true });
    });
  };
  const hide = () => {
    setShown(false);
    requestAnimationFrame(() => trigger.current?.focus());
  };
  return (
    <>
      {!pinned && (
        <HeaderActions className="act-form">
          <button ref={trigger} aria-expanded={shown} aria-controls={id} onClick={shown ? hide : show}>
            {typeof title === "string" && CREATES.test(title) && <Plus size={15} />} {title}
          </button>
        </HeaderActions>
      )}
      <section ref={card} id={id} className={"card form-card " + className} hidden={!shown}>
        <div className="form-head">
          <h2>{title}</h2>
          {note && <small>{note}</small>}
          {!pinned && (
            <button className="form-close" aria-label="Close form" onClick={hide}><X size={16} /></button>
          )}
        </div>
        <div className="stack form-body">{children}</div>
      </section>
    </>
  );
}
