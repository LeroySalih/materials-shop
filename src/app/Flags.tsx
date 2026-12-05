import { useCallback, useEffect, useRef, useState } from "react";
import type { Auth } from "../auth/useAuth";
import { CONTENT } from "../content";
import { FLAG_REASONS, listFlags, setChecked, type FlagReason, type StoredFlag } from "../results/flags";

const jobOf = (id: string) => CONTENT.jobs.find((j) => j.id === id);
const matName = (id: string) => CONTENT.materials.find((m) => m.id === id)?.name ?? id;
const propName = (id: string) => CONTENT.properties.find((p) => p.id === id)?.name.toLowerCase() ?? id;
const OUTCOME = { full: "full sale", partial: "smaller sale", lost: "no sale" } as const;
/** How many of a group's flags gave each reason, most first. */
function countReasons(flags: StoredFlag[]): [FlagReason, number][] {
  const n = new Map<FlagReason, number>();
  for (const f of flags) if (f.reason && f.reason in FLAG_REASONS) n.set(f.reason, (n.get(f.reason) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1]);
}
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

interface Group {
  key: string;
  jobId: string;
  matId: string;
  propId: string;
  outcome: StoredFlag["outcome"];
  flags: StoredFlag[];
}

/** Flags grouped by the same answer to the same job, most-flagged first. */
export function groupFlags(flags: StoredFlag[]): Group[] {
  const groups = new Map<string, Group>();
  for (const f of flags) {
    const key = `${f.jobId}|${f.matId}|${f.propId}`;
    const g = groups.get(key) ?? { key, jobId: f.jobId, matId: f.matId, propId: f.propId, outcome: f.outcome, flags: [] };
    g.flags.push(f);
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => b.flags.length - a.flags.length || (b.flags[0]?.at ?? "").localeCompare(a.flags[0]?.at ?? ""));
}

export function Flags({ auth, onBack }: { auth: Auth; onBack: () => void }) {
  const [flags, setFlags] = useState<StoredFlag[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showChecked, setShowChecked] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const token = await auth.userToken();
      if (!token) throw new Error(`Sign in with your school account as a teacher to see flagged answers.`);
      setFlags(await listFlags(token));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load flagged answers.");
    }
  }, [auth]);

  useEffect(() => {
    heading.current?.focus();
    void load();
  }, [load]);

  const mark = async (g: Group, checked: boolean) => {
    try {
      const token = await auth.userToken();
      if (!token) throw new Error("Your sign-in has ended. Sign in again.");
      const at = new Date().toISOString();
      for (const f of g.flags) if (Boolean(f.checkedAt) !== checked) await setChecked(token, f.id, checked);
      setFlags((all) => all?.map((f) => (g.flags.some((x) => x.id === f.id) ? { ...f, checkedAt: checked ? at : null } : f)) ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
    }
  };

  const groups = groupFlags(flags ?? []).filter((g) => showChecked || g.flags.some((f) => !f.checkedAt));
  const open = (flags ?? []).filter((f) => !f.checkedAt).length;

  return (
    <main className="wrap">
      <section className="panel" aria-labelledby="flags-h">
        <h2 id="flags-h" ref={heading} tabIndex={-1}>
          Flagged answers
        </h2>
        <p className="hint">
          Answers players think the game got wrong, with the reason they picked. Nothing says who flagged them. The same answer to the same customer is grouped.
        </p>
        <div className="row">
          <button type="button" className="btn ghost" onClick={onBack}>
            Back to the start
          </button>
          <button type="button" className="btn ghost" onClick={() => void load()}>
            Refresh
          </button>
          <label className="check">
            <input type="checkbox" checked={showChecked} onChange={(e) => setShowChecked(e.target.checked)} /> Show checked
          </label>
        </div>
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}
        {flags === null && !error && <p role="status">Loading…</p>}
        {flags !== null && (
          <p role="status">
            {open === 0 ? "Nothing waiting to be checked." : `${open} flag${open === 1 ? "" : "s"} waiting to be checked.`}
          </p>
        )}
        <ul className="flaglist">
          {groups.map((g) => {
            const job = jobOf(g.jobId);
            const checked = g.flags.every((f) => f.checkedAt);
            const reasons = countReasons(g.flags);
            const comments = g.flags.filter((f) => f.comment);
            return (
              <li key={g.key} className={checked ? "done" : ""}>
                <p>
                  <b>{job?.customer ?? g.jobId}</b>: {job?.text ?? "(this customer is no longer in the game)"}
                </p>
                <p>
                  Answer: <b>{matName(g.matId)}</b> because of its {propName(g.propId)}, scored as a {OUTCOME[g.outcome]}.
                  {job && (
                    <>
                      {" "}
                      Best answers: {job.good.map(matName).join(", ")}. Needs: {job.needs.map(propName).join(", ")}.
                    </>
                  )}
                </p>
                <p className="hint">
                  Flagged {g.flags.length} time{g.flags.length === 1 ? "" : "s"}, last on {when(g.flags[0]!.at)} (content {g.flags[0]!.contentVersion}).
                </p>
                {reasons.length > 0 && (
                  <ul className="reasons">
                    {reasons.map(([r, n]) => (
                      <li key={r}>
                        {FLAG_REASONS[r]}: {n}
                      </li>
                    ))}
                  </ul>
                )}
                {comments.length > 0 && (
                  <ul className="comments" aria-label="Comments typed before December 2026">
                    {comments.map((f) => (
                      <li key={f.id}>“{f.comment}”</li>
                    ))}
                  </ul>
                )}
                <button type="button" className="btn ghost" onClick={() => void mark(g, !checked)}>
                  {checked ? "Mark as not checked" : "Mark as checked"}
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </main>
  );
}
