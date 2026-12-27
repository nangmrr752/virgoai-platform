// Shared marker for Studio flow documents. Kept separate from graph.jsx
// so the shell can recognise flow documents without loading the flow
// editor (and its canvas dependency) in the initial bundle.
export const graphPrefix = "virgo-flow:2\n";
