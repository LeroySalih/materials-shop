// One class: its join code, settings, live games, homework (Homework.tsx), and (with pupil
// history, the teacher plan and up) each pupil's games. The teacher can rename or remove pupils, stop new pupils joining, make a new
// code, or delete the class. On a school licence another teacher's class in the school opens here
// read-only, and the results by material type are shown.
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { SortHeader, useSort } from "../app/sort";
import type { Settings } from "../engine/game";
import { describeSettings, formatCode, listSessions, startSession, type ClassSession } from "../results/leaderboard";
import { SettingsPicker } from "./SettingsPicker";
import {
  deleteClass,
  fmtDate,
  getClass,
  getClassAnalysis,
  getClassGames,
  getPupil,
  moveClassToUms,
  newClassCode,
  resetPupilPin,
  removePupil,
  renamePupil,
  updateClass,
  type ClassInfo,
  type ClassGame,
  type Licence,
  type PupilGame,
  type PupilRow,
  type UmsClassSide,
} from "./api";
import { UmsClassPanel } from "./UmsClass";
import { HomeworkSection } from "./Homework";
import { MaterialResults } from "./MaterialResults";
import { LicenceBanner } from "./TeacherHome";
import type { Teacher } from "./useTeacher";

const pct = (full: number, served: number) => (served ? `${Math.round((100 * full) / served)}%` : "–");

const PUPIL_COLUMNS = {
  name: (p: PupilRow) => p.name,
  games: (p: PupilRow) => p.games ?? null,
  sales: (p: PupilRow) => (p.games ? (p.money ?? null) : null),
  best: (p: PupilRow) => p.bestDay ?? null,
  full: (p: PupilRow) => (p.served ? (p.full ?? 0) / p.served : null),
  last: (p: PupilRow) => p.lastPlayed ?? null,
  joined: (p: PupilRow) => p.joinedAt,
};

/** "Live game: 10D materials", "Class game ABC-DEF", or "On their own". */
function where(g: PupilGame): string {
  if (!g.sessionCode) return "On their own";
  const kind = g.sessionLive ? "Live game" : "Class game";
  return g.sessionTitle ? `${kind}: ${g.sessionTitle}` : `${kind} ${formatCode(g.sessionCode)}`;
}

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });

/** One game on a line: "£125 (83%) from 3 customers, 2 full sales". */
function GameLine({ g }: { g: PupilGame }) {
  return (
    <>
      <b>£{g.money}</b>
      {g.percent === null ? "" : ` (${g.percent}%)`} from {g.served} customer
      {g.served === 1 ? "" : "s"}, {g.full} full sale{g.full === 1 ? "" : "s"}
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
    ...games.map((g) => [
      g.pupil,
      fmtDate(g.startedAt),
      clock(g.startedAt),
      g.money,
      g.percent,
      g.served,
      g.full,
      g.finished ? "yes" : "no",
      where(g),
      describeSettings(g.settings),
    ]),
  ];
  const blob = new Blob([rows.map((r) => r.map(csvCell).join(",")).join("\r\n")], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${className.replace(/[^\w -]+/g, "").trim() || "class"} games.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function ClassView({
  teacher,
  classId,
  settings,
  onBack,
  onSchool,
  onAccount,
  onBoard,
  leaderboardOn = true,
}: {
  teacher: Teacher;
  classId: string;
  settings: Settings;
  onBack: () => void;
  /** The school's classes (school licence). */
  onSchool?: () => void;
  onAccount: () => void;
  /** Show a class game's board (a live game's lobby first). */
  onBoard: (code: string) => void;
  /** Class games are switched on for this site (LEADERBOARD). */
  leaderboardOn?: boolean;
}) {
  const [cls, setCls] = useState<ClassInfo | null>(null);
  const [pupils, setPupils] = useState<PupilRow[]>([]);
  const [licence, setLicence] = useState<Licence | null>(null);
  const [umsSide, setUmsSide] = useState<UmsClassSide | undefined>(undefined);
  const [pinShown, setPinShown] = useState<string | null>(null);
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
      setUmsSide(r.ums);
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

  const link = cls ? `${window.location.origin}/play?join=${cls.code}` : "";
  // A class past the plan's number of classes (after a licence ends) can be seen, not used.
  // Another teacher's class in the school (school licence): its results only, nothing to change.
  const mine = cls?.mine !== false;
  const active = Boolean(cls?.tracking) && mine;
  const history = Boolean(licence?.limits.history);
  const umsTeacher = teacher.me?.via === "ums";
  const resetPin = (p: PupilRow) =>
    void act(async (t) => {
      const r = await resetPupilPin(t, classId, p.id);
      setPinShown(`${r.name}'s new PIN is ${r.pin} (pupil ID on their card: ${r.username.split(".").pop() ?? r.username}). It is shown only now.`);
    });
  const rowActions = (p: PupilRow) => (
    <>
      {mine && (
        <PupilActions
          p={p}
          active={active}
          onRename={(name) => void act((t) => renamePupil(t, classId, p.id, name))}
          onRemove={() => void act((t) => removePupil(t, classId, p.id))}
        />
      )}
      {mine && active && p.pinCard && (
        <>
          {" "}
          <button type="button" className="linkbtn" onClick={() => window.confirm(`Give ${p.name} a new PIN? Their old card stops working.`) && resetPin(p)}>
            New PIN<span className="visually-hidden"> for {p.name}</span>
          </button>
        </>
      )}
    </>
  );
  return (
    <main className="wrap">
      <section className="panel" aria-labelledby={`${id}-h`}>
        <div className="row spread">
          <h2 id={`${id}-h`} ref={heading} tabIndex={-1}>
            {cls ? cls.name : "Class"}
          </h2>
          {mine || !onSchool ? (
            <button type="button" className="btn ghost" onClick={onBack}>
              Back to your classes
            </button>
          ) : (
            <button type="button" className="btn ghost" onClick={onSchool}>
              Back to the school's classes
            </button>
          )}
        </div>
        {cls && !mine && (
          <p className="hint" role="status">
            {cls.teacher ?? "Another teacher"}'s class in your school. You can see its results; only they can change it.
          </p>
        )}
        {licence && cls && mine && !cls.tracking && (
          <>
            <p className="notice" role="status">
              This class is paused: your plan covers {licence.limits.classes === 1 ? "1 class" : `${licence.limits.classes} classes`}, and this isn't one of them. Its
              pupils and results are still here, but new pupils can't join and games aren't recorded.
            </p>
            <LicenceBanner licence={licence} onAccount={onAccount} />
          </>
        )}
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}
        {cls && (
          <>
            <div className="classgame">
              {cls.ums ? (
                mine && <UmsClassPanel teacher={teacher} classId={cls.id} className={cls.name} side={umsSide} active={active} onChanged={load} />
              ) : (
                <>
                  <p>
                    Class code: <b className="code bigcode">{formatCode(cls.code)}</b>
                  </p>
                  <p className="hint">
                    Pupils type it under <b>Join your class</b> on the start screen, or open <span className="code">{link}</span>.
                    {cls.joining ? "" : " New pupils can't join at the moment."}
                  </p>
                  {umsTeacher && mine && active && (
                    <div className="licence ok" role="status">
                      <p>
                        This class is from before school accounts. Move it to school accounts and pupils join it with an account of their own (you let each one in),
                        so their games are kept wherever they sign in. Its pupils and games so far stay here.
                      </p>
                      <button
                        type="button"
                        className="btn"
                        onClick={() =>
                          void act(async (t) => {
                            await moveClassToUms(t, cls.id);
                            await teacher.renew();
                          })
                        }
                      >
                        Move to school accounts
                      </button>
                    </div>
                  )}
                </>
              )}
              <p className="hint">Game: {cls.settings ? describeSettings(cls.settings) : "pupils choose their own"}.</p>
              {active && (
                <div className="row">
                  {!cls.ums && (
                    <>
                      <button type="button" className="btn ghost" onClick={() => void act((t) => updateClass(t, cls.id, { joining: !cls.joining }))}>
                        {cls.joining ? "Stop new pupils joining" : "Let new pupils join"}
                      </button>
                      <button
                        type="button"
                        className="btn ghost"
                        onClick={() =>
                          window.confirm("Make a new code? The old one stops working. Pupils already in the class stay in it.") &&
                          void act((t) => newClassCode(t, cls.id))
                        }
                      >
                        New code
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() =>
                      void act((t) =>
                        updateClass(t, cls.id, {
                          settings: cls.settings ? null : settings,
                        }),
                      )
                    }
                  >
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

            {leaderboardOn && mine && <LiveGames teacher={teacher} cls={cls} active={active} startSettings={cls.settings ?? settings} onBoard={onBoard} />}

            {licence && (
              <HomeworkSection
                teacher={teacher}
                classId={cls.id}
                className={cls.name}
                mine={mine}
                active={active}
                allowed={Boolean(licence.limits.homework)}
                startSettings={cls.settings ?? settings}
                onAccount={onAccount}
              />
            )}

            <h2>
              Pupils ({pupils.length}
              {licence ? ` of up to ${licence.limits.pupilsPerClass}` : ""})
            </h2>
            {licence && !history && (
              <div className="licence ok" role="status">
                <p>
                  On the free plan you see who's in the class, and each live game's leaderboard. Each pupil's games and totals come with the teacher plan. Their games are
                  still being recorded, so they'll be here when you upgrade.
                </p>
                <button type="button" className="btn" onClick={onAccount}>
                  Upgrade: pupil history, homework and 5 classes for £20 a year
                </button>
              </div>
            )}
            {pinShown && (
              <p className="notice" role="status">
                {pinShown}
              </p>
            )}
            {pupils.length === 0 ? (
              <p>{cls.ums ? "No pupils yet. Put the join code or QR code on the board, then let pupils in as they ask." : "No pupils yet. Put the code on the board."}</p>
            ) : !history ? (
              <div className="tablewrap">
                <table className="pupils">
                  <thead>
                    <tr>
                      <SortHeader k="name" sort={sort} first="asc">
                        Pupil
                      </SortHeader>
                      <SortHeader k="joined" sort={sort}>
                        Joined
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
                          {p.name}
                          {p.dino ? <small className="muted"> DINO</small> : null}
                        </th>
                        <td>{fmtDate(p.joinedAt)}</td>
                        <td className="actions">
                          {rowActions(p)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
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
                        <td>{p.games ?? 0}</td>
                        <td>{p.games ? `£${p.money ?? 0}` : "–"}</td>
                        <td>{p.bestDay === null || p.bestDay === undefined ? "–" : `£${p.bestDay}`}</td>
                        <td>{pct(p.full ?? 0, p.served ?? 0)}</td>
                        <td>{p.lastPlayed ? fmtDate(p.lastPlayed) : "–"}</td>
                        <td className="actions">
                          {rowActions(p)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {history && pupils.length > 0 && (
              <p className="hint small">
                Click a column heading to sort, and a pupil's name to see every game they've played. Sales is the takings from all their games; best day is their best
                finished day of 8 customers; full sales is the share of customers given the best answer.
              </p>
            )}
            {open && <PupilGames teacher={teacher} classId={cls.id} pupilId={open} name={pupils.find((p) => p.id === open)?.name ?? ""} />}
            {history && pupils.length > 0 && (
              <p>
                <button type="button" className="btn ghost" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
                  {showAll ? "Hide every pupil's games" : "Every pupil's games"}
                </button>
              </p>
            )}
            {showAll && <AllGames teacher={teacher} classId={cls.id} className={cls.name} />}

            {licence?.limits.analysis && <MaterialResults title="Results by material type" load={async () => getClassAnalysis(await teacher.token(), cls.id)} />}

            {mine && (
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
            )}
          </>
        )}
      </section>
    </main>
  );
}

/** Rename (while the class is within the plan) and remove, for one pupil. */
function PupilActions({ p, active, onRename, onRemove }: { p: PupilRow; active: boolean; onRename: (name: string) => void; onRemove: () => void }) {
  return (
    <>
      {active && (
        <button
          type="button"
          className="linkbtn"
          onClick={() => {
            const name = window.prompt(`New name for ${p.name}`, p.name);
            if (name && name.trim()) onRename(name);
          }}
        >
          Rename<span className="visually-hidden"> {p.name}</span>
        </button>
      )}{" "}
      {p.inUms ? (
        <small className="muted">In the class in your school account</small>
      ) : (
        <button type="button" className="linkbtn" onClick={() => window.confirm(`Remove ${p.name} and their games from the class?`) && onRemove()}>
          Remove<span className="visually-hidden"> {p.name}</span>
        </button>
      )}
    </>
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

const when = (iso: string) => `${fmtDate(iso)} ${clock(iso)}`;

/**
 * Live games for this class: pick the game, open a lobby, and start it for everyone in the lesson.
 * The class's pupils see it on their start screen and join with one tap; no second code.
 */
function LiveGames({
  teacher,
  cls,
  active,
  startSettings,
  onBoard,
}: {
  teacher: Teacher;
  cls: { id: string; name: string };
  active: boolean;
  startSettings: Settings;
  onBoard: (code: string) => void;
}) {
  const id = useId();
  const [game, setGame] = useState<Settings>(startSettings);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [past, setPast] = useState<ClassSession[] | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const all = await listSessions(await teacher.token());
        if (live) setPast(all.filter((s) => s.classId === cls.id));
      } catch {
        if (live) setPast([]);
      }
    })();
    return () => {
      live = false;
    };
  }, [teacher.token, cls.id]);

  const open = async () => {
    setBusy(true);
    setError(null);
    try {
      const s = await startSession(await teacher.token(), game, title.trim() || cls.name, true, cls.id);
      onBoard(s.code);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't open the live game.");
      setBusy(false);
    }
  };

  return (
    <section className="livegames" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>Live game in the lesson</h2>
      <p className="hint">
        Open a lobby: pupils in this class see <b>Join the live game</b> on their start screen (no extra code). When they're in, press
        <b> Start the game for everyone</b> on the board. Everyone gets the same customers and plays one game, and it's recorded with their other games. Out of lessons
        pupils carry on practising on their own as usual.
      </p>
      {active ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void open();
          }}
        >
          <fieldset>
            <legend>Set up the live game</legend>
            <SettingsPicker value={game} onChange={setGame} />
            <label className="field" htmlFor={`${id}-title`}>
              Name (optional, pupils see it)
              <input id={`${id}-title`} value={title} maxLength={60} placeholder={cls.name} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <p className="hint">Everyone plays: {describeSettings(game)}.</p>
            <button type="submit" className="btn" disabled={busy}>
              {busy ? "Opening…" : "Open the lobby"}
            </button>
          </fieldset>
        </form>
      ) : (
        <p className="hint">This class is paused, so it can't have live games. Upgrade in Your account to use it again.</p>
      )}
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      {past && past.length > 0 && (
        <details className="pastgames">
          <summary>This class's live games ({past.length})</summary>
          <ul className="sessions">
            {past.map((g) => (
              <li key={g.code}>
                <span>
                  <b>{g.title || formatCode(g.code)}</b>
                  <br />
                  <small>
                    {when(g.createdAt)} · {g.players ?? 0} pupil
                    {g.players === 1 ? "" : "s"} · {!g.open ? "finished" : g.startedAt ? "playing" : "waiting to start"} · {describeSettings(g.settings)}
                  </small>
                </span>
                <button type="button" className="btn ghost" onClick={() => onBoard(g.code)}>
                  {g.open && !g.startedAt ? "Lobby" : "Results"}
                  <span className="visually-hidden"> for {g.title || formatCode(g.code)}</span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
