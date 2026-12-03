// Sortable tables: click a column heading to sort by it, click again to reverse. Empty values
// (null) always go last.
import { useMemo, useState, type ReactNode } from "react";

export type SortValue = string | number | null;
export type Dir = "asc" | "desc";

export function sortRows<T>(rows: T[], value: (row: T) => SortValue, dir: Dir): T[] {
  const sign = dir === "asc" ? 1 : -1;
  return rows
    .map((row, i) => ({ row, v: value(row), i }))
    .sort((a, b) => {
      if (a.v === null || b.v === null) return (a.v === null ? 1 : 0) - (b.v === null ? 1 : 0) || a.i - b.i;
      const c = typeof a.v === "string" && typeof b.v === "string" ? a.v.localeCompare(b.v, undefined, { sensitivity: "base" }) : Number(a.v) - Number(b.v);
      return sign * c || a.i - b.i;
    })
    .map((x) => x.row);
}

/**
 * `columns` gives each sortable column's value. Text columns start A to Z; numbers start biggest
 * first. Rows that tie keep their order, so a ranked list stays ranked within a tie.
 */
export function useSort<T, K extends string>(rows: T[], columns: Record<K, (row: T) => SortValue>, initial: NoInfer<K>, initialDir?: Dir) {
  const [key, setKey] = useState<K>(initial);
  const [dir, setDir] = useState<Dir>(initialDir ?? "desc");
  const sorted = useMemo(() => sortRows(rows, columns[key], dir), [rows, columns, key, dir]);
  const sortBy = (k: K, firstDir: Dir) => {
    if (k === key) setDir(dir === "asc" ? "desc" : "asc");
    else {
      setKey(k);
      setDir(firstDir);
    }
  };
  return { sorted, key, dir, sortBy };
}

/** A column heading that sorts the table. */
export function SortHeader<K extends string>({
  k,
  sort,
  first = "desc",
  children,
}: {
  k: NoInfer<K>;
  sort: { key: K; dir: Dir; sortBy: (k: K, firstDir: Dir) => void };
  /** The direction a first click sorts in. */
  first?: Dir;
  children: ReactNode;
}) {
  const active = sort.key === k;
  return (
    <th scope="col" aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" className="sortbtn" onClick={() => sort.sortBy(k, first)}>
        {children}
        <span aria-hidden="true" className="sortmark">
          {active ? (sort.dir === "asc" ? " ▲" : " ▼") : ""}
        </span>
      </button>
    </th>
  );
}
