import { describe, expect, it } from "vitest";
import { sortRows } from "./sort";

describe("sortRows", () => {
  const rows = [
    { name: "ben", money: 100 },
    { name: "Ana", money: null },
    { name: "cat", money: 250 },
    { name: "Dee", money: 100 },
  ];
  it("sorts names A to Z ignoring case, and numbers either way with empty values last", () => {
    expect(sortRows(rows, (r) => r.name, "asc").map((r) => r.name)).toEqual(["Ana", "ben", "cat", "Dee"]);
    expect(sortRows(rows, (r) => r.money, "desc").map((r) => r.name)).toEqual(["cat", "ben", "Dee", "Ana"]);
    expect(sortRows(rows, (r) => r.money, "asc").map((r) => r.name)).toEqual(["ben", "Dee", "cat", "Ana"]);
  });
});
