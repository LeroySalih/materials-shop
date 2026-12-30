// Which ways in are open, as UMS says (server/flows.mjs), and which country's pages show (src/app/place.ts).
import { describe, expect, it } from "vitest";
import { createFlows } from "../server/flows.mjs";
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

  it("keeps the last answer through two failures in a row, not three", async () => {
    let up = true;
    const { flows, now } = flowsWith(() => (up ? Response.json(answer()) : new Response("", { status: 502 })));
    await flows.check();
    up = false;
    await flows.check();
    await flows.check();
    expect(now()).toEqual([true, true, true, false]);
    await flows.check();
    expect(now()).toEqual([false, false, false, true]);
    up = true;
    await flows.check();
    expect(now()).toEqual([true, true, true, false]);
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
