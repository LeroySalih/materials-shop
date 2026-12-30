// Which ways in are open, as UMS says (server/flows.mjs), and which country's pages show (src/app/place.ts).
import { describe, expect, it } from "vitest";
import { createFlows } from "../server/flows.mjs";
import { quickGamesAt } from "../server/leaderboard.mjs";
import { placeFor } from "../src/app/place";
import { sameVisit } from "../src/app/visit";

const answer = (over: object = {}) => ({ app: "material-shop", country: "UK", show_monitoring_notice: false, flows: { guest: true, school: true }, ...over });

function flowsWith(reply: () => Response | Promise<Response>) {
  const asked: string[] = [];
  const flows = createFlows({
    umsOrigin: "https://ums.test",
    audience: "material-shop",
    fetchImpl: (async (u: string) => {
      asked.push(u);
      return reply();
    }) as unknown as typeof fetch,
    log: () => {},
    retryMs: [1, 1],
  });
  const now = () => [flows.guest(), flows.school(), flows.answering(), flows.notice()];
  return { flows, asked, now };
}

describe("UMS's sign-in flows", () => {
  it("everything is closed, with the notice on, until UMS has answered", async () => {
    const { flows, asked, now } = flowsWith(() => Response.json(answer()));
    expect(now()).toEqual([false, false, false, true]);
    await flows.check();
    expect(asked).toEqual(["https://ums.test/v1/installation?app=material-shop"]);
    expect(now()).toEqual([true, true, true, false]);
  });

  it("only a plain true opens a way in, and only a plain false drops the notice", async () => {
    const { flows, now } = flowsWith(() => Response.json(answer({ flows: { guest: "yes", school: true }, show_monitoring_notice: null })));
    await flows.check();
    expect(now()).toEqual([false, true, true, true]);
  });

  it("an answer that isn't about this app counts as none", async () => {
    for (const a of [{ country: "SA" }, answer({ app: "maths-ranger" }), answer({ flows: null })]) {
      const { flows, now } = flowsWith(() => Response.json(a));
      await flows.check();
      expect(now()).toEqual([false, false, false, true]);
    }
  });

  it("one lost request doesn't close the door; three quick tries with no answer close every way in", async () => {
    let failing = 0;
    const { flows, asked, now } = flowsWith(() => (failing-- > 0 ? new Response("", { status: 502 }) : Response.json(answer())));
    failing = 0;
    await flows.check();
    failing = 2;
    await flows.check();
    expect(now()).toEqual([true, true, true, false]);
    expect(asked).toHaveLength(4);
    failing = 3;
    await flows.check();
    expect(now()).toEqual([false, false, false, true]);
    failing = 0;
    await flows.check();
    expect(now()).toEqual([true, true, true, false]);
  });
});

describe("quick class games by country", () => {
  it("are off on the UK's sites, and the pages say the same as the server does", () => {
    for (const h of ["materials.mr-salih.uk", "materials-preview.mr-salih.uk", "materials.mr-salih.org", "localhost"]) {
      expect(quickGamesAt(`https://${h}`), h).toBe(placeFor(h).quickGames);
    }
    expect(quickGamesAt("https://materials.mr-salih.uk")).toBe(false);
    expect(quickGamesAt("")).toBe(true);
  });
});

describe("the country's own pages", () => {
  it("the UK site is the UK company's and never names Saudi Arabia; the other is the Saudi one", () => {
    for (const h of ["materials.mr-salih.uk", "materials-preview.mr-salih.uk"]) {
      const uk = placeFor(h);
      expect(uk).toMatchObject({ uk: true, seller: "MR-SALIH LTD", ums: "https://ums.mr-salih.uk" });
      expect(JSON.stringify(uk)).not.toMatch(/Saudi|mr-salih\.org\/|ums\.mr-salih\.org/);
    }
    for (const h of ["materials.mr-salih.org", "evil-mr-salih.uk", ""]) expect(placeFor(h).uk).toBe(false);
  });
});

describe("one visit", () => {
  it("a refresh is the same visit; a tab brought back later, or a clock set back, is a new one", () => {
    expect(sameVisit("1000", 4000)).toBe(true);
    expect(sameVisit("1000", 60_000)).toBe(false);
    expect(sameVisit("9000", 1000)).toBe(false);
    expect(sameVisit(null, 1000)).toBe(false);
  });
});
