import React, { Suspense } from "react";

// Code-split a named export so feature pages (and their CSS) load on
// first visit instead of in the initial bundle. See docs/performance.md.
export const lazyNamed = (loader, name) =>
  React.lazy(async () => ({ default: (await loader())[name] }));

export function Lazy({ children }) {
  return (
    <Suspense
      fallback={
        <p className="lazy-loading" role="status" aria-live="polite">
          Loading…
        </p>
      }
    >
      {children}
    </Suspense>
  );
}
