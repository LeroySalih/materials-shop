import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Runs scripts/reset-preview-data.sh with a fake `docker` that only logs its arguments.
function run(args: string[], input = "") {
  const bin = mkdtempSync(join(tmpdir(), "reset-"));
  const log = join(bin, "docker.log");
  writeFileSync(join(bin, "docker"), `#!/bin/sh\necho "$*" >> "${log}"\n`);
  chmodSync(join(bin, "docker"), 0o755);
  const res = spawnSync("bash", ["scripts/reset-preview-data.sh", ...args], {
    input,
    encoding: "utf8",
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
  });
  let calls: string[] = [];
  try {
    calls = readFileSync(log, "utf8").trim().split("\n");
  } catch {
    /* docker never called */
  }
  return { status: res.status, out: res.stdout + res.stderr, calls };
}

describe("scripts/reset-preview-data.sh", () => {
  it("changes nothing unless the answer is yes", () => {
    const r = run([], "no\n");
    expect(r.status).not.toBe(0);
    expect(r.out).toContain("Nothing changed");
    expect(r.calls).toEqual([]);
  });

  it("wipes only the preview project's volume, then seeds it again", () => {
    const r = run(["--yes"]);
    const down = r.calls.find((c) => c.includes(" down "));
    expect(down).toBeDefined();
    expect(down).toContain("-f deploy/preview.compose.yml");
    expect(down).toContain("down -v");
    expect(r.calls.some((c) => c.includes("/repo/scripts/seed.mjs"))).toBe(true);
    expect(readFileSync("deploy/preview.compose.yml", "utf8")).toMatch(/^name: materials-shop-preview$/m);
  });
});
