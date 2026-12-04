// The admin's page (Leroy): make licence codes to give to teachers, revoke them, make the school
// licences for schools paying by invoice, and see every teacher and their licence.
import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  adminCodes,
  adminSchools,
  adminTeachers,
  describeLicence,
  fmtDate,
  makeCodes,
  makeSchool,
  renewSchool,
  revokeCode,
  type AdminCode,
  type AdminSchool,
  type AdminTeacher,
} from "./api";
import type { Teacher } from "./useTeacher";

export function Admin({ teacher, onBack }: { teacher: Teacher; onBack: () => void }) {
  const [codes, setCodes] = useState<AdminCode[] | null>(null);
  const [teachers, setTeachers] = useState<AdminTeacher[] | null>(null);
  const [count, setCount] = useState(1);
  const [length, setLength] = useState(365);
  const [unit, setUnit] = useState<"days" | "months">("days");
  const [own, setOwn] = useState("");
  const [uses, setUses] = useState(1);
  const [note, setNote] = useState("");
  const [redeemBy, setRedeemBy] = useState("");
  const [made, setMade] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Under UMS plans come only from UMS: codes and the admin's school licences are off; the admin sets a school's plan in UMS.
  const ums = teacher.me?.via === "ums";
  const [tab, setTab] = useState<"codes" | "schools" | "teachers">(ums ? "teachers" : "codes");
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();

  const load = useCallback(async () => {
    try {
      const token = await teacher.token();
      const [c, t] = await Promise.all([ums ? { codes: [] } : adminCodes(token), adminTeachers(token)]);
      setCodes(c.codes);
      setTeachers(t.teachers);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load.");
    }
  }, [teacher.token, ums]);

  useEffect(() => {
    heading.current?.focus();
    void load();
  }, [load]);

  const make = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await makeCodes(await teacher.token(), {
        count: own.trim() ? 1 : count,
        [unit]: length,
        uses,
        note,
        redeemBy: redeemBy || null,
        ...(own.trim() ? { code: own.trim() } : {}),
      });
      setMade(r.codes);
      setOwn("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't make codes.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="wrap">
      <section className="panel" aria-labelledby={`${id}-h`}>
        <div className="row spread">
          <h2 id={`${id}-h`} ref={heading} tabIndex={-1}>
            Licence codes and teachers
          </h2>
          <button type="button" className="btn ghost" onClick={onBack}>
            Back to the teacher area
          </button>
        </div>
        {ums && <p className="hint">Plans come from UMS: give a school a plan (for example, one paying by invoice) with UMS's admin tools.</p>}
        <div className="tabs" role="tablist">
          {!ums && (
            <>
              <button type="button" role="tab" className="tab" aria-selected={tab === "codes"} onClick={() => setTab("codes")}>
                Codes
              </button>
              <button type="button" role="tab" className="tab" aria-selected={tab === "schools"} onClick={() => setTab("schools")}>
                School licences
              </button>
            </>
          )}
          <button type="button" role="tab" className="tab" aria-selected={tab === "teachers"} onClick={() => setTab("teachers")}>
            Teachers{teachers ? ` (${teachers.length})` : ""}
          </button>
        </div>
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}

        {tab === "schools" && <SchoolLicences teacher={teacher} />}

        {tab === "codes" && (
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void make();
              }}
            >
              <fieldset>
                <legend>Make codes</legend>
                <p className="hint">
                  A teacher enters a code in Your account. It gives them the teacher plan (up to 5 classes) for the time you choose, counted from when they use it and
                  added after any earlier code. Each teacher can use a code once. When the time ends they go back to the free plan: their oldest class keeps working, the
                  others pause, and they can subscribe.
                </p>
                <p className="hint">
                  For an offer such as "the first 10 teachers get 3 months free", type a code of your own (e.g. WELCOME10), set 3 months and 10 teachers, and optionally a
                  use-by date. Teachers already paying can't use an offer code. Discounts on the price (e.g. 50% off the first year) are Paddle discount codes, made in
                  Paddle; teachers type them in Paddle's checkout.
                </p>
                <div className="formgrid">
                  <label className="field">
                    Code of your own (optional)
                    <input
                      value={own}
                      maxLength={24}
                      autoCapitalize="characters"
                      spellCheck={false}
                      placeholder="Random if blank"
                      onChange={(e) => setOwn(e.target.value)}
                    />
                  </label>
                  {!own.trim() && (
                    <label className="field">
                      How many codes
                      <input type="number" min={1} max={200} value={count} onChange={(e) => setCount(Number(e.target.value))} />
                    </label>
                  )}
                  <label className="field">
                    Each gives
                    <input type="number" min={1} max={unit === "days" ? 3650 : 120} value={length} onChange={(e) => setLength(Number(e.target.value))} />
                  </label>
                  <label className="field">
                    Days or months
                    <select value={unit} onChange={(e) => setUnit(e.target.value as "days" | "months")}>
                      <option value="days">days</option>
                      <option value="months">months</option>
                    </select>
                  </label>
                  <label className="field">
                    Teachers per code
                    <input type="number" min={1} max={1000} value={uses} onChange={(e) => setUses(Number(e.target.value))} />
                  </label>
                  <label className="field">
                    Use by (optional)
                    <input type="date" value={redeemBy} onChange={(e) => setRedeemBy(e.target.value)} />
                  </label>
                </div>
                <label className="field">
                  Note, for you (who it's for)
                  <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
                </label>
                <button type="submit" className="btn" disabled={busy}>
                  {busy ? "Making…" : own.trim() ? "Make the code" : `Make ${count} code${count === 1 ? "" : "s"}`}
                </button>
              </fieldset>
            </form>
            {made.length > 0 && (
              <div className="sent sent" role="status">
                <p>New codes (copy them now):</p>
                <pre className="codes">{made.join("\n")}</pre>
                <button type="button" className="btn ghost" onClick={() => void navigator.clipboard?.writeText(made.join("\n"))}>
                  Copy
                </button>
              </div>
            )}
            <h2>All codes</h2>
            {codes === null && !error && <p role="status">Loading…</p>}
            {codes?.length === 0 && <p>None yet.</p>}
            {codes && codes.length > 0 && (
              <div className="tablewrap">
                <table className="pupils">
                  <thead>
                    <tr>
                      <th scope="col">Code</th>
                      <th scope="col">Gives</th>
                      <th scope="col">Used</th>
                      <th scope="col">By</th>
                      <th scope="col">Note</th>
                      <th scope="col">Made</th>
                      <th scope="col">
                        <span className="visually-hidden">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {codes.map((c) => (
                      <tr key={c.id} className={c.revoked ? "revoked" : undefined}>
                        <th scope="row" className="code">
                          {c.code}
                          {c.campaign ? <small> offer</small> : null}
                        </th>
                        <td>{c.months ? `${c.months} month${c.months === 1 ? "" : "s"}` : `${c.days} day${c.days === 1 ? "" : "s"}`}</td>
                        <td>
                          {c.uses} of {c.maxUses}
                          {c.maxUses > 1 && !c.revoked ? <small> ({c.left === 0 ? "none left" : `${c.left} left`})</small> : null}
                        </td>
                        <td>
                          {c.redemptions.length < 2 ? (
                            c.redemptions.map((r) => `${r.who} (to ${fmtDate(r.endsAt)})`).join("")
                          ) : (
                            <details>
                              <summary>{c.redemptions.length} teachers</summary>
                              <ul>
                                {c.redemptions.map((r) => (
                                  <li key={r.who + r.at}>
                                    {r.who}: {fmtDate(r.at)} to {fmtDate(r.endsAt)}
                                  </li>
                                ))}
                              </ul>
                            </details>
                          )}
                        </td>
                        <td>{c.note}</td>
                        <td>
                          {fmtDate(c.createdAt)}
                          {c.redeemBy ? ` (use by ${fmtDate(c.redeemBy)})` : ""}
                        </td>
                        <td>
                          {c.revoked ? (
                            "Revoked"
                          ) : (
                            <button
                              type="button"
                              className="linkbtn"
                              onClick={() =>
                                window.confirm(`Revoke ${c.code}? No one new can use it; teachers who already used it keep their time.`) &&
                                void (async () => {
                                  try {
                                    await revokeCode(await teacher.token(), c.id);
                                    await load();
                                  } catch (e) {
                                    setError(e instanceof Error ? e.message : "Couldn't revoke.");
                                  }
                                })()
                              }
                            >
                              Revoke<span className="visually-hidden"> {c.code}</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {tab === "teachers" && teachers && (
          <ul className="sessions">
            {teachers.map((t) => (
              <li key={t.id}>
                <span>
                  <b>{t.name || t.email || "DINO teacher"}</b> {t.email && t.name ? <small>{t.email}</small> : t.dino ? <small>DINO</small> : null}
                  <br />
                  <small>
                    Joined {fmtDate(t.createdAt)}
                    {t.school ? ` · ${t.school}` : ""} · {describeLicence(t.licence).split(". ")[0]}
                  </small>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

/** School licences for schools paying by invoice: the admin makes one when the school has paid, and gives its code. */
function SchoolLicences({ teacher }: { teacher: Teacher }) {
  const [schools, setSchools] = useState<AdminSchool[] | null>(null);
  const [name, setName] = useState("");
  const [until, setUntil] = useState(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() + 1);
    return d.toISOString().slice(0, 10);
  });
  const [made, setMade] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setSchools((await adminSchools(await teacher.token())).schools);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load.");
    }
  }, [teacher.token]);
  useEffect(() => void load(), [load]);

  const act = async (fn: (token: string) => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn(await teacher.token());
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void act(async (t) => {
            setMade((await makeSchool(t, name, until)).code);
            setName("");
          });
        }}
      >
        <fieldset>
          <legend>Make a school licence</legend>
          <p className="hint">
            For a school paying by invoice, once it has paid (schools paying by card buy their own in Your account). Every teacher who enters its school code (in Your
            account) is on the school licence until the end date: 20 classes across the school, up to 30 pupils in each, shared results and results by material type.
          </p>
          <label className="field">
            School name
            <input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} required />
          </label>
          <label className="field">
            Licence ends on
            <input type="date" value={until} onChange={(e) => setUntil(e.target.value)} required />
          </label>
          <button type="submit" className="btn" disabled={busy || !name.trim() || !until}>
            {busy ? "Making it…" : "Make the school licence"}
          </button>
        </fieldset>
      </form>
      {made && (
        <p className="sent" role="status">
          School code to send to the school: <b className="code">{made}</b>
        </p>
      )}
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      {schools === null ? (
        <p role="status">Loading…</p>
      ) : schools.length === 0 ? (
        <p>No school licences yet.</p>
      ) : (
        <ul className="sessions">
          {schools.map((sc) => (
            <li key={sc.id}>
              <span>
                <b>{sc.name}</b> <span className="code">{sc.code}</span>
                <br />
                <small>
                  {Date.parse(sc.until) > Date.now() ? "until" : "ended"} {fmtDate(sc.until)} · {sc.teachers} teacher{sc.teachers === 1 ? "" : "s"}
                </small>
              </span>
              <button
                type="button"
                className="btn ghost"
                disabled={busy}
                onClick={() => {
                  const next = window.prompt(`New end date for ${sc.name} (YYYY-MM-DD)`, until);
                  if (next) void act((t) => renewSchool(t, sc.id, next));
                }}
              >
                Change end date<span className="visually-hidden"> for {sc.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
