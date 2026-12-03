// The admin's page (Leroy): make licence codes to give to teachers, revoke them, and see every
// teacher and their licence.
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { adminCodes, adminTeachers, describeLicence, fmtDate, makeCodes, revokeCode, type AdminCode, type AdminTeacher } from "./api";
import type { Teacher } from "./useTeacher";

export function Admin({ teacher, onBack }: { teacher: Teacher; onBack: () => void }) {
  const [codes, setCodes] = useState<AdminCode[] | null>(null);
  const [teachers, setTeachers] = useState<AdminTeacher[] | null>(null);
  const [count, setCount] = useState(1);
  const [days, setDays] = useState(365);
  const [uses, setUses] = useState(1);
  const [note, setNote] = useState("");
  const [redeemBy, setRedeemBy] = useState("");
  const [made, setMade] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"codes" | "teachers">("codes");
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();

  const load = useCallback(async () => {
    try {
      const token = await teacher.token();
      const [c, t] = await Promise.all([adminCodes(token), adminTeachers(token)]);
      setCodes(c.codes);
      setTeachers(t.teachers);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load.");
    }
  }, [teacher.token]);

  useEffect(() => {
    heading.current?.focus();
    void load();
  }, [load]);

  const make = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await makeCodes(await teacher.token(), { count, days, uses, note, redeemBy: redeemBy || null });
      setMade(r.codes);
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
        <div className="tabs" role="tablist">
          <button type="button" role="tab" className="tab" aria-selected={tab === "codes"} onClick={() => setTab("codes")}>
            Codes
          </button>
          <button type="button" role="tab" className="tab" aria-selected={tab === "teachers"} onClick={() => setTab("teachers")}>
            Teachers{teachers ? ` (${teachers.length})` : ""}
          </button>
        </div>
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}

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
                <p className="hint">A teacher enters a code in Your account. It gives them a licence for the number of days you choose, added after any trial or earlier code.</p>
                <div className="formgrid">
                  <label className="field">
                    How many codes
                    <input type="number" min={1} max={200} value={count} onChange={(e) => setCount(Number(e.target.value))} />
                  </label>
                  <label className="field">
                    Days each code gives
                    <input type="number" min={1} max={3650} value={days} onChange={(e) => setDays(Number(e.target.value))} />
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
                  {busy ? "Making…" : `Make ${count} code${count === 1 ? "" : "s"}`}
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
                      <th scope="col">Days</th>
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
                        </th>
                        <td>{c.days}</td>
                        <td>
                          {c.uses} of {c.maxUses}
                        </td>
                        <td>{c.usedBy}</td>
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
