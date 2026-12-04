// Homework on a class page (docs/HOMEWORK.md): set the class a game with a due date, and see each
// homework's completion list: who has done it, who is late, who has started and who hasn't, with
// their results. The teacher plan and the school licence (`limits.homework`); on the free plan the
// section says what it would do. Another teacher's class in the school shows its homework read-only.
import { useCallback, useEffect, useId, useState } from "react";
import { SortHeader, useSort } from "../app/sort";
import type { Settings } from "../engine/game";
import { describeSettings } from "../results/leaderboard";
import {
  changeHomework,
  deleteHomework,
  fmtDate,
  getHomework,
  listHomework,
  setHomework,
  type Homework as HomeworkInfo,
  type HomeworkCounts,
  type HomeworkPupil,
  type HomeworkStatus,
} from "./api";
import { SettingsPicker } from "./SettingsPicker";
import type { Teacher } from "./useTeacher";

const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
export const dueText = (iso: string) => `${new Date(iso).toLocaleDateString(undefined, { weekday: "short" })} ${fmtDate(iso)} ${clock(iso)}`;

/** A local date and time for <input type="datetime-local">: "2026-12-11T17:00". */
function localInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** A week today at 5 pm. */
function defaultDue(): string {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  d.setHours(17, 0, 0, 0);
  return localInput(d);
}

export const STATUS_LABEL: Record<HomeworkStatus, string> = {
  done: "Done",
  "done-late": "Done late",
  started: "Started",
  "not-started": "Not started",
  late: "Late",
};

/** The order the completion list puts pupils in: those who need chasing first. */
const STATUS_ORDER: Record<HomeworkStatus, number> = { late: 0, "not-started": 1, started: 2, "done-late": 3, done: 4 };

const homeworkName = (hw: HomeworkInfo) => hw.title || describeSettings(hw.settings);
const gamesText = (n: number) => (n === 1 ? "1 game" : `${n} games`);

function countsText(c: HomeworkCounts, overdue: boolean): string {
  const parts = [`${c.done} done`];
  if (c.doneLate) parts.push(`${c.doneLate} done late`);
  if (overdue) parts.push(`${c.late} late`);
  else parts.push(`${c.started} started`, `${c.notStarted} not started`);
  return parts.join(", ");
}

export function HomeworkSection({
  teacher,
  classId,
  className,
  mine,
  active,
  allowed,
  startSettings,
  onAccount,
}: {
  teacher: Teacher;
  classId: string;
  className: string;
  /** The teacher's own class (another class in the school is read-only). */
  mine: boolean;
  /** Within the plan: homework can be set and changed. */
  active: boolean;
  /** The plan includes homework. */
  allowed: boolean;
  startSettings: Settings;
  onAccount: () => void;
}) {
  const id = useId();
  const [list, setList] = useState<(HomeworkInfo & { counts: HomeworkCounts })[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [game, setGame] = useState<Settings>(startSettings);
  const [title, setTitle] = useState("");
  const [games, setGames] = useState(1);
  const [due, setDue] = useState(defaultDue);
  const [busy, setBusy] = useState(false);
  const [setOk, setSetOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!allowed) return;
    try {
      const r = await listHomework(await teacher.token(), classId);
      setList(r.homework);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the homework.");
    }
  }, [teacher.token, classId, allowed]);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async () => {
    const when = new Date(due);
    if (!due || Number.isNaN(when.getTime())) return setError("Choose a due date.");
    if (when.getTime() <= Date.now()) return setError("Choose a due date in the future.");
    setBusy(true);
    setError(null);
    setSetOk(null);
    try {
      const hw = await setHomework(await teacher.token(), classId, { title: title.trim(), settings: game, games, dueAt: when.toISOString() });
      setTitle("");
      setSetOk(`Homework set: ${homeworkName(hw)}, due ${dueText(hw.dueAt)}. Pupils see it on their start screen.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't set the homework.");
    } finally {
      setBusy(false);
    }
  };

  const act = async (fn: (token: string) => Promise<unknown>) => {
    setError(null);
    try {
      await fn(await teacher.token());
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work.");
    }
  };

  return (
    <section className="livegames homework" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>Homework</h2>
      {!allowed ? (
        <div className="licence ok" role="status">
          <p>
            Set the class a game as homework with a due date, and see who has done it, who is late and who hasn't started, with their results. Homework comes with the
            teacher plan.
          </p>
          {mine && (
            <button type="button" className="btn" onClick={onAccount}>
              Upgrade: homework, pupil history and 5 classes for £20 a year
            </button>
          )}
        </div>
      ) : (
        <>
          <p className="hint">
            Pupils in this class see their homework on their start screen and play it on their own. A game counts when they play it to the end (all 8 customers, out of
            stars, or until the clock runs out), not if they stop early.
          </p>
          {mine && active && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              <fieldset>
                <legend>Set homework</legend>
                <SettingsPicker value={game} onChange={setGame} />
                <label className="field inline" htmlFor={`${id}-games`}>
                  Games to play to the end{" "}
                  <select id={`${id}-games`} value={games} onChange={(e) => setGames(Number(e.target.value))}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field" htmlFor={`${id}-due`}>
                  Due
                  <input id={`${id}-due`} type="datetime-local" required value={due} onChange={(e) => setDue(e.target.value)} />
                </label>
                <label className="field" htmlFor={`${id}-title`}>
                  Name (optional, pupils see it)
                  <input id={`${id}-title`} value={title} maxLength={60} placeholder="e.g. Timbers before Friday's test" onChange={(e) => setTitle(e.target.value)} />
                </label>
                <p className="hint">
                  Pupils play: {describeSettings(game)}, {gamesText(games)}.
                </p>
                <button type="submit" className="btn" disabled={busy}>
                  {busy ? "Setting…" : "Set the homework"}
                </button>
              </fieldset>
            </form>
          )}
          {mine && !active && <p className="hint">This class is paused, so it can't be set homework. Upgrade in Your account to use it again.</p>}
          {setOk && <p role="status">{setOk}</p>}
          {error && (
            <p className="notice" role="alert">
              {error}
            </p>
          )}
          {list === null && !error && <p role="status">Loading…</p>}
          {list?.length === 0 && <p>No homework set yet.</p>}
          {list && list.length > 0 && (
            <ul className="sessions">
              {list.map((hw) => {
                const overdue = new Date(hw.dueAt).getTime() < Date.now();
                return (
                  <li key={hw.id}>
                    <span>
                      <b>{homeworkName(hw)}</b>
                      <br />
                      <small>
                        Due {dueText(hw.dueAt)}
                        {overdue ? " (past)" : ""} · {gamesText(hw.games)} · {describeSettings(hw.settings)}
                      </small>
                      <br />
                      <small>{countsText(hw.counts, overdue)}</small>
                    </span>
                    <span className="row">
                      <button type="button" className="btn ghost" aria-expanded={open === hw.id} onClick={() => setOpen(open === hw.id ? null : hw.id)}>
                        {open === hw.id ? "Hide the list" : "Who has done it"}
                        <span className="visually-hidden"> for {homeworkName(hw)}</span>
                      </button>
                      {mine && active && (
                        <>
                          <button
                            type="button"
                            className="linkbtn"
                            onClick={() => {
                              const next = window.prompt("New due date and time (DD-MM-YYYY HH:MM)", `${fmtDate(hw.dueAt)} ${clock(hw.dueAt)}`);
                              const m = next ? /^\s*(\d{1,2})-(\d{1,2})-(\d{4})(?:\s+(\d{1,2}):(\d{2}))?\s*$/.exec(next) : null;
                              if (next && !m) return setError("Type the date as DD-MM-YYYY HH:MM, e.g. 12-12-2026 17:00.");
                              if (!m) return;
                              const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4] ?? 17), Number(m[5] ?? 0));
                              void act((t) => changeHomework(t, classId, hw.id, { dueAt: d.toISOString() }));
                            }}
                          >
                            Change due date<span className="visually-hidden"> for {homeworkName(hw)}</span>
                          </button>{" "}
                          <button
                            type="button"
                            className="linkbtn"
                            onClick={() =>
                              window.confirm(`Delete the homework "${homeworkName(hw)}"? Pupils' games stay in their history.`) &&
                              void act((t) => deleteHomework(t, classId, hw.id))
                            }
                          >
                            Delete<span className="visually-hidden"> {homeworkName(hw)}</span>
                          </button>
                        </>
                      )}
                    </span>
                    {open === hw.id && <CompletionList teacher={teacher} classId={classId} className={className} homeworkId={hw.id} />}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

const COLUMNS = {
  name: (p: HomeworkPupil) => p.name,
  status: (p: HomeworkPupil) => STATUS_ORDER[p.status],
  best: (p: HomeworkPupil) => p.best?.money ?? null,
  percent: (p: HomeworkPupil) => p.best?.percent ?? null,
  games: (p: HomeworkPupil) => p.games,
  done: (p: HomeworkPupil) => p.doneAt,
};

function statusText(p: HomeworkPupil): string {
  if (p.status === "late") return p.started ? "Late: started, not finished" : "Late: not started";
  return STATUS_LABEL[p.status];
}

const csvCell = (v: string | number | null) => {
  const s = v === null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function downloadCsv(className: string, hw: HomeworkInfo, pupils: HomeworkPupil[]) {
  const rows = [
    ["Pupil", "Status", "Games played", "Played to the end", "Best takings (£)", "%", "Customers", "Full sales", "Done at"],
    ...pupils.map((p) => [
      p.name,
      statusText(p),
      p.games,
      p.completed,
      p.best?.money ?? null,
      p.best?.percent ?? null,
      p.best?.served ?? null,
      p.best?.full ?? null,
      p.doneAt ? `${fmtDate(p.doneAt)} ${clock(p.doneAt)}` : null,
    ]),
  ];
  const blob = new Blob([rows.map((r) => r.map(csvCell).join(",")).join("\r\n")], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${`${className} ${homeworkName(hw)}`.replace(/[^\w -]+/g, "").trim() || "homework"}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Every pupil in the class and how they're getting on with one homework. */
function CompletionList({ teacher, classId, className, homeworkId }: { teacher: Teacher; classId: string; className: string; homeworkId: string }) {
  const [data, setData] = useState<{ homework: HomeworkInfo; pupils: HomeworkPupil[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sort = useSort(data?.pupils ?? [], COLUMNS, "status", "asc");
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const r = await getHomework(await teacher.token(), classId, homeworkId);
        if (live) setData(r);
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : "Couldn't load the list.");
      }
    })();
    return () => {
      live = false;
    };
  }, [teacher.token, classId, homeworkId]);
  if (error) return <p className="notice">{error}</p>;
  if (!data) return <p role="status">Loading…</p>;
  if (data.pupils.length === 0) return <p>No pupils in the class yet.</p>;
  return (
    <div className="hwlist">
      <div className="tablewrap">
        <table className="pupils">
          <caption className="visually-hidden">Who has done {homeworkName(data.homework)}</caption>
          <thead>
            <tr>
              <SortHeader k="name" sort={sort} first="asc">
                Pupil
              </SortHeader>
              <SortHeader k="status" sort={sort} first="asc">
                Status
              </SortHeader>
              <SortHeader k="best" sort={sort}>
                Best takings
              </SortHeader>
              <SortHeader k="percent" sort={sort}>
                %
              </SortHeader>
              <SortHeader k="games" sort={sort}>
                Games
              </SortHeader>
              <SortHeader k="done" sort={sort}>
                Done at
              </SortHeader>
            </tr>
          </thead>
          <tbody>
            {sort.sorted.map((p) => (
              <tr key={p.id}>
                <th scope="row">{p.name}</th>
                <td>
                  <span className={`hwstatus ${p.status}`}>{statusText(p)}</span>
                </td>
                <td>
                  {p.best ? `£${p.best.money}` : "–"}
                  {p.best && !p.best.completed ? <small className="muted"> (stopped early)</small> : null}
                </td>
                <td>{p.best?.percent === null || p.best?.percent === undefined ? "–" : `${p.best.percent}%`}</td>
                <td>
                  {p.games ? `${p.completed} of ${p.games} to the end` : "–"}
                </td>
                <td>{p.doneAt ? `${fmtDate(p.doneAt)} ${clock(p.doneAt)}` : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint small">
        Needs {gamesText(data.homework.games)} played to the end. Best takings is their best game for this homework; % is the share of the money on offer.{" "}
        <button type="button" className="linkbtn" onClick={() => downloadCsv(className, data.homework, data.pupils)}>
          Download as a spreadsheet (CSV)
        </button>
      </p>
    </div>
  );
}
