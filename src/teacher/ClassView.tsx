// One class: its join code, settings, and each pupil's games. The teacher can rename or remove
// pupils, stop new pupils joining, make a new code, or delete the class.
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { SortHeader, useSort } from "../app/sort";
import type { Settings } from "../engine/game";
import { describeSettings, formatCode } from "../results/leaderboard";
import {
  deleteClass,
  fmtDate,
  getClass,
  getClassGames,
  getPupil,
  newClassCode,
  removePupil,
  renamePupil,
  updateClass,
  type ClassInfo,
  type ClassGame,
  type Licence,
  type PupilGame,
  type PupilRow,
} from "./api";
import { LicenceBanner } from "./TeacherHome";
import type { Teacher } from "./useTeacher";

const pct = (full: number, served: number) => (served ? `${Math.round((100 * full) / served)}%` : "–");

const PUPIL_COLUMNS = {
  name: (p: PupilRow) => p.name,
  games: (p: PupilRow) => p.games,
  sales: (p: PupilRow) => (p.games ? p.money : null),
  best: (p: PupilRow) => p.bestDay,
  full: (p: PupilRow) => (p.served ? p.full / p.served : null),
  last: (p: PupilRow) => p.lastPlayed,
};

/** "Live game: 10D materials", "Class game ABC-DEF", or "On their own". */
function where(g: PupilGame): string {
  if (!g.sessionCode) return "On their own";
  const kind = g.sessionLive ? "Live game" : "Class game";
  return g.sessionTitle ? `${kind}: ${g.sessionTitle}` : `${kind} ${formatCode(g.sessionCode)}`;
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

/** One game on a line: "£125 (83%) from 3 customers, 2 full sales". */
function GameLine({ g }: { g: PupilGame }) {
  return (
    <>
      <b>£{g.money}</b>
      {g.percent === null ? "" : ` (${g.percent}%)`} from {g.served} customer{g.served === 1 ? "" : "s"}, {g.full} full sale{g.full === 1 ? "" : "s"}
      {g.finished ? "" : " (not finished)"}
      <br />
      <small>
        {fmtDate(g.startedAt)} {clock(g.startedAt)} · {where(g)} · {describeSettings(g.settings)}
      </small>
    </>
  );
}

const csvCell = (v: string | number | null) => {
  const s = v === null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Every game as a spreadsheet: one row per game. */
function downloadCsv(className: string, games: ClassGame[]) {
  const rows = [
    ["Pupil", "Date", "Time", "Takings (£)", "%", "Customers", "Full sales", "Finished", "Where", "Game"],
    ...games.map((g) => [g.pupil, fmtDate(g.startedAt), clock(g.startedAt), g.money, g.percent, g.served, g.full, g.finished ? "yes" : "no", where(g), describeSettings(g.settings)]),
  ];
  const blob = new Blob([rows.map((r) => r.map(csvCell).join(",")).join("\r\n")], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${className.replace(/[^\w -]+/g, "").trim() || "class"} games.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function ClassView({ teacher, classId, settings, onBack, onAccount }: { teacher: Teacher; classId: string; settings: Settings; onBack: () => void; onAccount: () => void }) {
  const [cls, setCls] = useState<ClassInfo | null>(null);
  const [pupils, setPupils] = useState<PupilRow[]>([]);
  const [licence, setLicence] = useState<Licence | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const sort = useSort(pupils, PUPIL_COLUMNS, "name", "asc");
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();

  const load = useCallback(async () => {
    try {
      const r = await getClass(await teacher.token(), classId);
      setCls(r.class);
      setPupils(r.pupils);
      setLicence(r.licence);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the class.");
    }
  }, [teacher.token, classId]);

  useEffect(() => {
    heading.current?.focus();
    void load();
  }, [load]);

  const act = async (fn: (token: string) => Promise<unknown>) => {
    setError(null);
    try {
      await fn(await teacher.token());
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work.");
    }
  };

  const link = cls ? `${window.location.origin}/?join=${cls.code}` : "";
  const active = Boolean(licence?.active);
  return (
    <main className="wrap">
      <section className="panel" aria-labelledby={`${id}-h`}>
        <div className="row spread">
          <h2 id={`${id}-h`} ref={heading} tabIndex={-1}>
            {cls ? cls.name : "Class"}
          </h2>
          <button type="button" className="btn ghost" onClick={onBack}>
            Back to your classes
          </button>
        </div>
        {licence && !licence.active && <LicenceBanner licence={licence} onAccount={onAccount} />}
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}
        {cls && (
          <>
            <div className="classgame">
              <p>
                Class code: <b className="code bigcode">{formatCode(cls.code)}</b>
              </p>
              <p className="hint">
                Pupils type it under <b>Join your class</b> on the start screen, or open <span className="code">{link}</span>.
                {cls.joining ? "" : " New pupils can't join at the moment."}
              </p>
              <p className="hint">Game: {cls.settings ? describeSettings(cls.settings) : "pupils choose their own"}.</p>
              {active && (
                <div className="row">
                  <button type="button" className="btn ghost" onClick={() => void act((t) => updateClass(t, cls.id, { joining: !cls.joining }))}>
                    {cls.joining ? "Stop new pupils joining" : "Let new pupils join"}
                  </button>
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => window.confirm("Make a new code? The old one stops working. Pupils already in the class stay in it.") && void act((t) => newClassCode(t, cls.id))}
                  >
                    New code
                  </button>
                  <button type="button" className="btn ghost" onClick={() => void act((t) => updateClass(t, cls.id, { settings: cls.settings ? null : settings }))}>
                    {cls.settings ? "Let pupils choose their game" : "Everyone plays the start screen's game"}
                  </button>
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => {
                      const name = window.prompt("Class name", cls.name);
                      if (name && name.trim()) void act((t) => updateClass(t, cls.id, { name }));
                    }}
                  >
                    Rename the class
                  </button>
                </div>
              )}
            </div>

            <h2>Pupils ({pupils.length})</h2>
            {pupils.length === 0 ? (
              <p>No pupils yet. Put the code on the board.</p>
            ) : (
              <div className="tablewrap">
                <table className="pupils">
                  <thead>
                    <tr>
                      <SortHeader k="name" sort={sort} first="asc">
                        Pupil
                      </SortHeader>
                      <SortHeader k="games" sort={sort}>
                        Games
                      </SortHeader>
                      <SortHeader k="sales" sort={sort}>
                        Sales
                      </SortHeader>
                      <SortHeader k="best" sort={sort}>
                        Best day
                      </SortHeader>
                      <SortHeader k="full" sort={sort}>
                        Full sales
                      </SortHeader>
                      <SortHeader k="last" sort={sort}>
                        Last played
                      </SortHeader>
                      <th scope="col">
                        <span className="visually-hidden">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {sort.sorted.map((p) => (
                      <tr key={p.id}>
                        <th scope="row">
                          <button type="button" className="linkbtn" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}>
                            {p.name}
                          </button>
                          {p.dino ? <small className="muted"> DINO</small> : null}
                        </th>
                        <td>{p.games}</td>
                        <td>{p.games ? `£${p.money}` : "–"}</td>
                        <td>{p.bestDay === null ? "–" : `£${p.bestDay}`}</td>
                        <td>{pct(p.full, p.served)}</td>
                        <td>{p.lastPlayed ? fmtDate(p.lastPlayed) : "–"}</td>
                        <td className="actions">
                          {active && (
                            <button
                              type="button"
                              className="linkbtn"
                              onClick={() => {
                                const name = window.prompt(`New name for ${p.name}`, p.name);
                                if (name && name.trim()) void act((t) => renamePupil(t, cls.id, p.id, name));
                              }}
                            >
                              Rename<span className="visually-hidden"> {p.name}</span>
                            </button>
                          )}{" "}
                          <button
                            type="button"
                            className="linkbtn"
                            onClick={() => window.confirm(`Remove ${p.name} and their games from the class?`) && void act((t) => removePupil(t, cls.id, p.id))}
                          >
                            Remove<span className="visually-hidden"> {p.name}</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {pupils.length > 0 && (
              <p className="hint small">
                Click a column heading to sort, and a pupil's name to see every game they've played. Sales is the takings from all
                their games; best day is their best finished day of 8 customers; full sales is the share of customers given the
                best answer.
              </p>
            )}
            {open && <PupilGames teacher={teacher} classId={cls.id} pupilId={open} name={pupils.find((p) => p.id === open)?.name ?? ""} />}
            {pupils.length > 0 && (
              <p>
                <button type="button" className="btn ghost" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
                  {showAll ? "Hide every pupil's games" : "Every pupil's games"}
                </button>
              </p>
            )}
            {showAll && <AllGames teacher={teacher} classId={cls.id} className={cls.name} />}

            <p className="hint small">
              <button
                type="button"
                className="linkbtn"
                onClick={() => {
                  if (window.confirm(`Delete ${cls.name}, its pupils and all their games? This can't be undone.`)) {
                    void (async () => {
                      try {
                        await deleteClass(await teacher.token(), cls.id);
                        onBack();
                      } catch (e) {
                        setError(e instanceof Error ? e.message : "Couldn't delete the class.");
                      }
                    })();
                  }
                }}
              >
                Delete this class
              </button>
            </p>
          </>
        )}
      </section>
    </main>
  );
}

function PupilGames({ teacher, classId, pupilId, name }: { teacher: Teacher; classId: string; pupilId: string; name: string }) {
  const [games, setGames] = useState<PupilGame[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setGames(null);
    (async () => {
      try {
        const r = await getPupil(await teacher.token(), classId, pupilId);
        if (live) setGames(r.games);
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : "Couldn't load the games.");
      }
    })();
    return () => {
      live = false;
    };
  }, [teacher.token, classId, pupilId]);
  return (
    <section className="pupilgames" aria-label={`${name}'s games`}>
      <h3>{name}'s games</h3>
      {error && <p className="notice">{error}</p>}
      {games === null && !error && <p role="status">Loading…</p>}
      {games?.length === 0 && <p>No games yet.</p>}
      {games && games.length > 0 && (
        <ul className="sessions">
          {games.map((g) => (
            <li key={g.gameId}>
              <span>
                <GameLine g={g} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Every game every pupil in the class has played, newest first, with a spreadsheet download. */
function AllGames({ teacher, classId, className }: { teacher: Teacher; classId: string; className: string }) {
  const [games, setGames] = useState<ClassGame[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const r = await getClassGames(await teacher.token(), classId);
        if (live) setGames(r.games);
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : "Couldn't load the games.");
      }
    })();
    return () => {
      live = false;
    };
  }, [teacher.token, classId]);
  return (
    <section className="pupilgames" aria-label="Every pupil's games">
      <div className="row spread">
        <h3>Every pupil's games{games ? ` (${games.length})` : ""}</h3>
        {games && games.length > 0 && (
          <button type="button" className="btn ghost" onClick={() => downloadCsv(className, games)}>
            Download as a spreadsheet (CSV)
          </button>
        )}
      </div>
      {error && <p className="notice">{error}</p>}
      {games === null && !error && <p role="status">Loading…</p>}
      {games?.length === 0 && <p>No games yet.</p>}
      {games && games.length > 0 && (
        <ul className="sessions">
          {games.map((g) => (
            <li key={`${g.pupilId}-${g.gameId}`}>
              <span>
                <b>{g.pupil}</b>: <GameLine g={g} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
