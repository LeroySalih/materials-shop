// The teacher page (/teacher): the licence, the teacher's classes, and the way to class games, their account,
// flagged answers and (for the admin) licence codes.
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { describeSettings } from "../results/leaderboard";
import { formatCode } from "../results/leaderboard";
import type { Settings } from "../engine/game";
import { Link } from "../app/router";
import { SettingsPicker } from "./SettingsPicker";
import { addUmsClass, createClass, describeLicence, fmtDate, listClasses, type ClassInfo, type Licence, type UmsClass } from "./api";
import type { Teacher } from "./useTeacher";

export function LicenceBanner({ licence, onAccount }: { licence: Licence; onAccount?: () => void }) {
  const soon = licence.active && licence.until !== null && Date.parse(licence.until) - Date.now() < 14 * 86_400_000 && !licence.renews;
  return (
    <div className={`licence ${soon ? "soon" : "ok"}`} role="status">
      <p>{describeLicence(licence)}</p>
      {onAccount && (licence.plan === "free" || soon) && (
        <button type="button" className="btn" onClick={onAccount}>
          {licence.plan === "free" ? "Upgrade: 5 classes, pupil history and homework for £20 a year" : "Renew or enter a code"}
        </button>
      )}
    </div>
  );
}

export function TeacherHome({
  teacher,
  settings,
  flags,
  leaderboard,
  onClass,
  onClassGames,
  onFlags,
  onAccount,
  onAdmin,
  onSchool,
  deviceSettings,
}: {
  teacher: Teacher;
  settings: Settings;
  flags: boolean;
  leaderboard: boolean;
  onClass: (id: string) => void;
  onClassGames: () => void;
  onFlags: () => void;
  onAccount: () => void;
  onAdmin: () => void;
  /** The school's classes and results (school licence). */
  onSchool: () => void;
  /** The callback URL for this device, shown at the foot of the page. */
  deviceSettings: ReactNode;
}) {
  const me = teacher.me!;
  const [classes, setClasses] = useState<ClassInfo[] | null>(null);
  // Under UMS: the teacher's classes in UMS that aren't in Materials Shop yet.
  const [umsClasses, setUmsClasses] = useState<UmsClass[]>([]);
  // How many classes count towards the plan: the teacher's own, or (school licence) the whole school's.
  const [counted, setCounted] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [fixed, setFixed] = useState(false);
  const [game, setGame] = useState<Settings>(settings);
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await listClasses(await teacher.token());
      setClasses(r.classes);
      setUmsClasses(r.umsClasses ?? []);
      setCounted(r.counted ?? r.classes.length);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load your classes.");
    }
  }, [teacher.token]);

  useEffect(() => {
    heading.current?.focus();
    void load();
    void teacher.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const c = await createClass(await teacher.token(), name, fixed ? game : null);
      // Made in UMS too: a new sign-in token has it, so UMS lets this teacher manage it.
      if (c.renew) await teacher.renew();
      onClass(c.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't make the class.");
      setBusy(false);
    }
  };

  const addFromUms = async (u: UmsClass) => {
    setBusy(true);
    setError(null);
    try {
      const c = await addUmsClass(await teacher.token(), u.id, fixed ? game : null);
      if (c.renew) await teacher.renew();
      onClass(c.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't add the class.");
      setBusy(false);
    }
  };

  const ums = me.via === "ums";
  const max = me.licence.limits.classes;
  const roomForAnother = classes !== null && (max === null || counted < max);
  const schoolLicence = me.licence.limits.schoolResults;
  return (
    <main className="wrap">
      <section className="panel" aria-labelledby={`${id}-h`}>
        <h1 id={`${id}-h`} ref={heading} tabIndex={-1}>
          Teacher page{me.name ? `: ${me.name}` : ""}
        </h1>
        <LicenceBanner licence={me.licence} onAccount={onAccount} />
        {schoolLicence && (
          <p className="hint">
            Your school has made {counted} of its {max} classes.{" "}
            <button type="button" className="linkbtn" onClick={onSchool}>
              See every class's results and the results by material type
            </button>
          </p>
        )}

        <h2>Your classes</h2>
        <p className="hint">
          {ums
            ? "Pupils join a class with its join code or link and an account of their own, and you let each one in. After that every game they play signed in is recorded here for you. Open a class to start a live game for it in a lesson."
            : "Pupils join a class once with its code, on the Play page. After that every game they play is recorded here for you. Open a class to start a live game for it in a lesson."}
        </p>
        {classes === null && !error && <p role="status">Loading…</p>}
        {classes?.length === 0 && <p>No classes yet.</p>}
        {classes && classes.length > 0 && (
          <ul className="sessions">
            {classes.map((c) => (
              <li key={c.id}>
                <span>
                  <b>{c.name}</b> {!c.ums && <span className="code">{formatCode(c.code)}</span>}
                  <br />
                  <small>
                    {c.pupils} pupil{c.pupils === 1 ? "" : "s"}
                    {c.lastPlayed ? ` · last game ${fmtDate(c.lastPlayed)}` : ""}
                    {!c.tracking ? " · paused: over your plan's classes" : !c.joining ? " · not taking new pupils" : ""}
                  </small>
                </span>
                <button type="button" className="btn ghost" onClick={() => onClass(c.id)}>
                  Open<span className="visually-hidden"> {c.name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {classes !== null && !roomForAnother && (
          <p className="hint">
            {me.licence.plan === "free"
              ? "Your free plan has 1 class. Upgrade to the teacher plan for up to 5, each pupil's history and homework, or delete a class to make a new one."
              : me.licence.plan === "school"
                ? `Your school licence covers ${max} classes across the school, and they're all made. Delete one the school no longer uses to make another.`
                : `Your plan has ${max} classes. Delete one to make another, or look at a school licence (20 classes across the school).`}{" "}
            <Link to="/pricing">See the plans</Link>
          </p>
        )}
        {ums && umsClasses.length > 0 && (
          <>
            <h3>Your classes in your school account</h3>
            <p className="hint">
              Classes you already have (made in DINO or by your school). Add one to use it here: its pupils are already in it, and their games are recorded once they
              sign in.
            </p>
            <ul className="sessions">
              {umsClasses.map((u) => (
                <li key={u.id}>
                  <span>
                    <b>{u.name}</b>
                    {u.school && <small className="muted"> {u.school}</small>}
                  </span>
                  <button type="button" className="btn ghost" disabled={busy || !roomForAnother} onClick={() => void addFromUms(u)}>
                    Use in Materials Shop<span className="visually-hidden"> {u.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {roomForAnother && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void create();
            }}
          >
            <fieldset>
              <legend>Make a class</legend>
              <label className="field">
                Class name (pupils see it)
                <input value={name} maxLength={60} placeholder="For example 10D Design and Technology" onChange={(e) => setName(e.target.value)} required />
              </label>
              <label className="choice">
                <input type="radio" name={`${id}-set`} checked={!fixed} onChange={() => setFixed(false)} />
                <span>
                  <b>Pupils choose their own game</b>
                  <small>Any mode, topics and difficulty.</small>
                </span>
              </label>
              <label className="choice">
                <input type="radio" name={`${id}-set`} checked={fixed} onChange={() => setFixed(true)} />
                <span>
                  <b>Everyone plays the same game</b>
                  <small>{fixed ? "Choose the game below." : describeSettings(game)}</small>
                </span>
              </label>
              {fixed && <SettingsPicker value={game} onChange={setGame} />}
              <button type="submit" className="btn" disabled={busy || !name.trim()}>
                {busy ? "Making it…" : "Make the class"}
              </button>
            </fieldset>
          </form>
        )}
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}

        <h2>More</h2>
        <div className="row">
          {leaderboard && (
            <button type="button" className="btn ghost" onClick={onClassGames}>
              Quick class game (no class needed)
            </button>
          )}
          {schoolLicence && (
            <button type="button" className="btn ghost" onClick={onSchool}>
              Your school's results
            </button>
          )}
          <button type="button" className="btn ghost" onClick={onAccount}>
            Your account and licence
          </button>
          {flags && me.via !== "email" && (
            <button type="button" className="btn ghost" onClick={onFlags}>
              Flagged answers
            </button>
          )}
          {me.admin && (
            <button type="button" className="btn ghost" onClick={onAdmin}>
              {me.via === "ums" ? "Teachers (admin)" : "Licence codes (admin)"}
            </button>
          )}
        </div>
        {deviceSettings}
      </section>
    </main>
  );
}
