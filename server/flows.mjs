// Which ways in are open is decided in UMS alone (design rule 37): its Sign In Flows page says so in
// GET /v1/installation?app=material-shop (no token), for all apps and this one together. There is no
// switch for them here. Two are used: "guest" (playing without an account, quick games) and "school"
// (school accounts). UMS also says the country, which decides the Childline notice (rule 35).
//
// Asked at start and every 30 seconds. While UMS doesn't answer, nobody new gets in; people already
// signed in stay signed in. An answer without our "app" is from a UMS too old to say, so it counts as none.
const EVERY_MS = 30_000;
const TIMEOUT_MS = 5000;
/** How many questions in a row may fail before the last answer no longer counts (a blip isn't an outage). */
const MISSES = 3;

/** The same answers always: for tests. */
export const fixedFlows = ({ guest = true, school = true, answering = true, notice = false } = {}) => ({
  guest: () => answering && guest,
  school: () => answering && school,
  answering: () => answering,
  notice: () => notice,
});

export function createFlows({ umsOrigin, audience, fetchImpl = fetch, log = (m) => console.log(m) }) {
  let answer = null;
  let missed = 0;
  let said = null;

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

  /** Asks UMS now; never throws. */
  async function check() {
    let line;
    try {
      answer = await ask();
      missed = 0;
      line = `guests ${answer.guest ? "on" : "off"}, school accounts ${answer.school ? "on" : "off"}`;
    } catch (e) {
      missed++;
      if (missed >= MISSES) answer = null;
      line = answer ? said : `UMS doesn't say (${e.message}), so nobody new can come in`;
    }
    if (line !== said) log(`[flows] ${line}`);
    said = line;
  }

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
