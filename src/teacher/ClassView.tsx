// One class: its join code, settings, and each pupil's games. The teacher can rename or remove
// pupils, stop new pupils joining, make a new code, or delete the class.
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { Settings } from "../engine/game";
import { describeSettings, formatCode } from "../results/leaderboard";
import {
  deleteClass,
  fmtDate,
  getClass,
  getPupil,
  newClassCode,
  removePupil,
  renamePupil,
  updateClass,
  type ClassInfo,
  type Licence,
  type PupilGame,
  type PupilRow,
} from "./api";
import { LicenceBanner } from "./TeacherHome";
import type { Teacher } from "./useTeacher";

const pct = (full: number, served: number) => (served ? `${Math.round((100 * full) / served)}%` : "–");

export function ClassView({ teacher, classId, settings, onBack, onAccount }: { teacher: Teacher; classId: string; settings: Settings; onBack: () => void; onAccount: () => void }) {
  const [cls, setCls] = useState<ClassInfo | null>(null);
  const [pupils, setPupils] = useState<PupilRow[]>([]);
  const [licence, setLicence] = useState<Licence | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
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
  }, [teacher, classId]);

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
                      <th scope="col">Pupil</th>
                      <th scope="col">Games</th>
                      <th scope="col">Customers</th>
                      <th scope="col">Full sales</th>
                      <th scope="col">Best day</th>
                      <th scope="col">Last played</th>
                      <th scope="col">
                        <span className="visually-hidden">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {pupils.map((p) => (
                      <tr key={p.id}>
                        <th scope="row">
                          <button type="button" className="linkbtn" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}>
                            {p.name}
                          </button>
                          {p.dino ? <small className="muted"> DINO</small> : null}
                        </th>
                        <td>{p.games}</td>
                        <td>{p.served}</td>
                        <td>{pct(p.full, p.served)}</td>
                        <td>{p.bestDay === null ? "–" : `£${p.bestDay}`}</td>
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
            {open && <PupilGames teacher={teacher} classId={cls.id} pupilId={open} name={pupils.find((p) => p.id === open)?.name ?? ""} />}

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
  }, [teacher, classId, pupilId]);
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
                <b>£{g.money}</b> from {g.served} customer{g.served === 1 ? "" : "s"}, {g.full} full sale{g.full === 1 ? "" : "s"}
                {g.finished ? "" : " (not finished)"}
                <br />
                <small>
                  {fmtDate(g.startedAt)} · {describeSettings(g.settings)}
                </small>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
