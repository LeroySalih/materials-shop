// What this tab keeps while a game is on (sessionStorage: a player's place in a live game, a quick game's
// host key) is for one visit. Browsers can bring a closed tab back with all of it, so whoever opens it
// next would find it: it is wiped when a new visit starts, at sign-in and at sign-out (design rules 27, 33).
// A refresh, or going to another page of ours, comes back within seconds and is the same visit.
const PREFIX = "materials-shop.";
const LEFT = `${PREFIX}left`;
const SAME_VISIT_MS = 10_000;

export function clearTab(): void {
  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith(PREFIX)) sessionStorage.removeItem(k);
  } catch {
    /* storage switched off: nothing kept */
  }
}

/** Is what the tab kept from the visit going on now? `left` is when a page of ours was last left. */
export function sameVisit(left: string | null, now = Date.now()): boolean {
  const ago = now - Number(left ?? NaN);
  return ago >= 0 && ago < SAME_VISIT_MS;
}

/** Called once, before anything is shown (main.tsx). */
export function startVisit(): void {
  try {
    if (!sameVisit(sessionStorage.getItem(LEFT))) clearTab();
    sessionStorage.removeItem(LEFT);
  } catch {
    /* as above */
  }
  window.addEventListener("pagehide", () => {
    try {
      sessionStorage.setItem(LEFT, String(Date.now()));
    } catch {
      /* as above */
    }
  });
  // Back can show a page just as it was, without loading it: after longer away it starts afresh.
  window.addEventListener("pageshow", (e) => {
    if (e.persisted && !sameVisit(sessionStorage.getItem(LEFT))) {
      clearTab();
      window.location.reload();
    }
  });
}
