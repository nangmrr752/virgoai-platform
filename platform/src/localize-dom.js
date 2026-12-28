// Apply the shared phrase catalog to feature-page chrome that predates the
// catalog: headings, buttons, labels, table heads, options, status/empty/
// error text and placeholder/title/aria-label attributes. Only exact catalog
// phrases (plus safe patterns in translatePhrase) change; everything else
// falls back to the original English. User content is left alone: code,
// editors, markdown/chat/document bodies and [data-no-localize] subtrees are
// skipped, and input values are never touched (placeholders only).
import { loadPhrases, normalizeLocale, translatePhrase } from "./i18n.js";

const SKIP_SELECTOR =
  "code, pre, kbd, samp, script, style, textarea, [contenteditable='true'], " +
  ".markdown, .agent-answer, .doc-editor, .ws-editor, " +
  "[data-no-localize]";
const TEXT_SELECTOR =
  "h1, h2, h3, h4, h5, h6, a, button, label, th, option, legend, summary, " +
  "[role='alert'], [role='status'], [class*='empty'], [class*='error'], " +
  "[class*='pill'], [class*='finding'], [class*='badge'], [class*='status'], p, small, span, " +
  "strong, em, li, td, dt, dd, caption";
const ATTRS = ["placeholder", "title", "aria-label"];

const originalText = new WeakMap(); // text node -> { original, translated }
const originalAttrs = new WeakMap(); // element -> Map(attr -> { original, translated })

function skipped(node) {
  const el = node.nodeType === 1 ? node : node.parentElement;
  return !el || Boolean(el.closest(SKIP_SELECTOR));
}

function localizeTextNode(node, locale) {
  if (skipped(node)) return;
  const parent = node.parentElement;
  if (!parent?.closest(TEXT_SELECTOR)) return;
  const current = node.nodeValue;
  const known = originalText.get(node);
  if (locale !== "km") {
    if (known && current === known.translated) node.nodeValue = known.original;
    return;
  }
  // React may have replaced the text since we translated it; then the new
  // value is the original to translate from.
  const original = known && current === known.translated ? known.original : current;
  const translated = translatePhrase(locale, original);
  if (translated !== current) {
    // Without a value attribute an option submits its text; keep the original.
    if (parent.tagName === "OPTION" && !parent.hasAttribute("value"))
      parent.setAttribute("value", original.trim());
    node.nodeValue = translated;
  }
  originalText.set(node, { original, translated });
}

function localizeAttrs(el, locale) {
  // A text box's content is the user's, but its placeholder is ours.
  if (skipped(el.tagName === "TEXTAREA" ? el.parentElement : el)) return;
  let known = originalAttrs.get(el);
  for (const attr of ATTRS) {
    const current = el.getAttribute?.(attr);
    if (current == null) continue;
    const entry = known?.get(attr);
    if (locale !== "km") {
      if (entry && current === entry.translated) el.setAttribute(attr, entry.original);
      continue;
    }
    const original = entry && current === entry.translated ? entry.original : current;
    // Placeholders may add example data on the following lines.
    const translated = original.split("\n").map((line) => translatePhrase(locale, line)).join("\n");
    if (translated !== current) el.setAttribute(attr, translated);
    if (!known) originalAttrs.set(el, (known = new Map()));
    known.set(attr, { original, translated });
  }
}

function walk(root, locale) {
  if (!root) return;
  if (root.nodeType === 3) return localizeTextNode(root, locale);
  if (root.nodeType !== 1) return;
  localizeAttrs(root, locale);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) localizeTextNode(node, locale);
  for (const el of root.querySelectorAll("[placeholder], [title], [aria-label]"))
    localizeAttrs(el, locale);
}

// Localize `root` now and keep localizing as React renders new feature-page
// content. Returns a cleanup function. Switching back to English restores
// every string this layer changed.
export function localizeDom(root, locale) {
  const active = normalizeLocale(locale);
  if (!root || typeof MutationObserver === "undefined") return () => {};
  let observer;
  const apply = (target) => {
    observer?.disconnect();
    try {
      walk(target, active);
    } finally {
      observer?.observe(root, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ATTRS,
      });
    }
  };
  // Batch: one disconnect/reconnect per mutation batch, not per node.
  // In English there is nothing to translate and nothing this layer
  // changed in this mount, so mutations are ignored entirely.
  observer = new MutationObserver((mutations) => {
    if (active !== "km") return;
    const targets = new Set();
    for (const mutation of mutations) {
      if (mutation.type === "childList")
        for (const node of mutation.addedNodes) targets.add(node);
      else targets.add(mutation.target);
    }
    observer.disconnect();
    try {
      for (const target of targets) walk(target, active);
    } finally {
      observer.observe(root, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ATTRS,
      });
    }
  });
  apply(root);
  if (active !== "km") return () => observer.disconnect();
  let live = true;
  loadPhrases().then(() => live && apply(root), () => {}); // built-in phrases still work
  // Questions before a risky action must be readable too.
  const ask = window.confirm;
  const askLocalized = (message) => ask.call(window, translatePhrase(active, message));
  window.confirm = askLocalized;
  const enter = window.prompt;
  const enterLocalized = (message, value) => enter.call(window, translatePhrase(active, message), value);
  window.prompt = enterLocalized;
  return () => {
    live = false;
    if (window.confirm === askLocalized) window.confirm = ask;
    if (window.prompt === enterLocalized) window.prompt = enter;
    observer.disconnect();
  };
}
