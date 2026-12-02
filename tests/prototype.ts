// Loads the prototype's CONTENT and ENGINE from prototype/materials-shop.html, for parity tests.
import { readFileSync } from "node:fs";
import vm from "node:vm";

export function loadPrototype(): { CONTENT: any; ENGINE: any } {
  const html = readFileSync(new URL("../prototype/materials-shop.html", import.meta.url), "utf8");
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1] as string);
  const run = (src: string) => {
    const ctx: any = { module: { exports: {} } };
    vm.runInNewContext(src, ctx);
    return ctx.module.exports;
  };
  return { CONTENT: run(scripts[0] as string), ENGINE: run(scripts[1] as string) };
}
