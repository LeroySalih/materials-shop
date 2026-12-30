// Which ways in are open is decided in UMS alone (design rule 37): its Sign In Flows page says so in
// GET /v1/installation?app=material-shop (no token), for all apps and this one together. There is no
// switch for them here. Two are used: "guest" (playing without an account, quick games) and "school"
// (school accounts). UMS also says the country, which decides the Childline notice (rule 35).
//
// Asked at start and every 30 seconds, each time up to 3 times within a few seconds. While UMS doesn't
// answer, every way in is off for anyone new, and no earlier answer is used (UMS's integration rule 7a);
// people already signed in stay signed in. An answer without our "app" is from a UMS too old to say, so
// it counts as none.
const EVERY_MS = 30_000;
const TIMEOUT_MS = 5000;
/** The waits before asking again, so that one lost request doesn't close the door. */
const RETRY_MS = [1000, 2000];

/** The same answers always: for tests. */
export const fixedFlows = ({ guest = true, school = true, answering = true, notice = false } = {}) => ({
  guest: () => answering && guest,
  school: () => answering && school,
  answering: () => answering,
  notice: () => notice,
});

export function createFlows({ umsOrigin, audience, fetchImpl = fetch, log = (m) => console.log(m), retryMs = RETRY_MS }) {
  let answer = null;
  let said = null;
  let running = null;

  async function ask() {
    let r;
    try {
      r = await fetchImpl(`${umsOrigin}/v1/installation?${new URLSearchParams({ app: audience })}`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new Error("no_answer");
    }
    if (!r.ok) throw new Error(`http_${r.status}`);
    const a = await r.json().catch(() => null);
    if (a?.app !== audience || !a.flows || typeof a.flows !== "object") throw new Error("not_for_this_app");
    return { guest: a.flows.guest === true, school: a.flows.school === true, notice: a.show_monitoring_notice !== false };
  }

  async function run() {
    let line;
    for (let i = 0; ; i++) {
      try {
        answer = await ask();
        line = `guests ${answer.guest ? "on" : "off"}, school accounts ${answer.school ? "on" : "off"}`;
        break;
      } catch (e) {
        // Closed already: it is asked again soon anyway.
        if (answer && i < retryMs.length) {
          await new Promise((ok) => setTimeout(ok, retryMs[i]));
          continue;
        }
        answer = null;
        line = `UMS doesn't say (${e.message}), so nobody new can come in`;
        break;
      }
    }
    if (line !== said) log(`[flows] ${line}`);
    said = line;
  }

  /** Asks UMS now; never throws. A question already on its way is waited for, not doubled. */
  const check = () => (running ??= run().finally(() => (running = null)));

  return {
    check,
    guest: () => answer?.guest === true,
    school: () => answer?.school === true,
    answering: () => answer !== null,
    /** Unknown counts as the UK, so a UK pupil never misses the notice. */
    notice: () => answer?.notice !== false,
    start() {
      void check();
      const t = setInterval(() => void check(), EVERY_MS);
      t.unref();
      return () => clearInterval(t);
    },
  };
}
