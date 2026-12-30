import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { startVisit } from "./app/visit";
import "./app/styles.css";

startVisit();

// A public page arrives as HTML made at build time (src/prerender.tsx); the app draws the same page
// over it, so it is replaced, not hydrated (the app knows who is signed in; the build didn't).
const root = document.getElementById("root") as HTMLElement;
root.removeAttribute("data-prerendered");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
