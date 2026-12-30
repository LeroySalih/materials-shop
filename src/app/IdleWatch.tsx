import { useEffect, useState } from "react";
import { clearTab } from "./visit";

// Someone signed in is signed out after 2 hours without using the site (design rule 17). The server
// decides (server/oidc.mjs); a long game sends little, so while someone clicks, types or scrolls the page
// says so now and then. Only that counts, never a timer. When the time is up, or UMS has closed this way
// in, the page is loaded afresh, so nothing of theirs stays on the screen.
const LIMIT_MS = 2 * 3_600_000;
const WARN_MS = 5 * 60_000;
const TELL_MS = 5 * 60_000;
const ASK_MS = 60_000;
const USES = ["pointerdown", "keydown", "wheel"] as const;

const signedOutPage = (why: string) => {
  clearTab();
  window.location.replace(why === "gone" ? "/" : `/?signin_error=${encodeURIComponent(why)}`);
};

export function IdleWatch({ on, onEnded = signedOutPage }: { on: boolean; onEnded?: (why: string) => void }) {
  const [warning, setWarning] = useState(false);
  useEffect(() => {
    if (!on) return;
    let live = true;
    let used = Date.now();
    let told = 0; // the first use of a page is told at once
    const end = (why: string) => {
      if (!live) return;
      live = false;
      onEnded(why);
    };
    const check = async () => {
      let left = LIMIT_MS - (Date.now() - used); // the page's own count, when the server can't be reached
      let ended = "idle";
      try {
        const r = await fetch("/api/auth/left", { cache: "no-store" });
        if (r.ok) {
          const a = (await r.json()) as { left_s: number; ended?: string };
          if (typeof a.left_s !== "number") return;
          // Used since the server was last told: that counts too, unless it has ended the sign-in.
          left = a.ended ? 0 : Math.max(left, a.left_s * 1000);
          ended = a.ended ?? "idle";
        }
      } catch {
        /* offline */
      }
      if (!live) return;
      if (left <= 0) return end(ended);
      setWarning(left <= WARN_MS);
    };
    const onUse = () => {
      const now = Date.now();
      if (now - used >= LIMIT_MS) return void check(); // the computer was asleep: the server says
      used = now;
      setWarning(false);
      if (now - told < TELL_MS) return;
      told = now;
      void fetch("/api/auth/used", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idle_s: 0 }) }).catch(() => {
        told = 0;
      });
    };
    const timer = window.setInterval(() => void check(), ASK_MS);
    for (const e of USES) window.addEventListener(e, onUse, { capture: true, passive: true });
    return () => {
      live = false;
      window.clearInterval(timer);
      for (const e of USES) window.removeEventListener(e, onUse, { capture: true });
    };
  }, [on, onEnded]);
  if (!on || !warning) return null;
  return (
    <p className="notice idle-warning" role="alert">
      Are you still there? You will be signed out soon. <button type="button" className="btn">I'm still here</button>
    </p>
  );
}
