// A teacher's account: their plan and, signed in with a school account (UMS), the 7-day free trials
// and buying Teacher Paid or the School Licence, which UMS runs (PlanActions, server/billing.mjs).
// Without UMS: a licence code from Leroy, and joining or running a school licence by its code.
import { useEffect, useId, useRef, useState } from "react";
import { LEGAL } from "../app/legal";
import { Link } from "../app/router";
import { describeLicence, joinSchool, leaveSchool, redeemCode, removeSchoolMember, type Me } from "./api";
import { PlanActions, useBilling } from "./PlanActions";
import type { Teacher } from "./useTeacher";

export function Account({ teacher, onBack }: { teacher: Teacher; onBack: () => void }) {
  const me = teacher.me!;
  const [code, setCode] = useState("");
  const [schoolCode, setSchoolCode] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();

  const ums = me.via === "ums";
  const { status, setStatus, checking } = useBilling(teacher, ums);

  useEffect(() => {
    heading.current?.focus();
  }, []);

  const run = async (what: string, fn: (token: string) => Promise<Me | void>, done?: string) => {
    setBusy(what);
    setError(null);
    setMessage(null);
    try {
      const m = await fn(await teacher.token());
      if (m) teacher.setMe(m);
      if (done) setMessage(done);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work.");
    } finally {
      setBusy(null);
    }
  };

  const l = (status?.enabled ? status.licence : null) ?? me.licence;
  return (
    <main className="wrap">
      <section className="panel" aria-labelledby={`${id}-h`}>
        <div className="row spread">
          <h2 id={`${id}-h`} ref={heading} tabIndex={-1}>
            Your account
          </h2>
          <button type="button" className="btn ghost" onClick={onBack}>
            Back to the teacher area
          </button>
        </div>
        <p>
          {me.name}
          {me.email ? ` · ${me.email}` : me.via === "ums" ? " · signed in with your school account" : " · signed in with DINO"}
        </p>
        <div className="licence ok" role="status">
          <p>{describeLicence(l)}</p>
        </div>
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}
        {message && (
          <p className="sent sent" role="status">
            {message}
          </p>
        )}

        {checking && (
          <p className="sent" role="status">
            Checking for your payment: your plan updates within a minute.
          </p>
        )}
        {ums ? (
          <fieldset>
            <legend>Plans</legend>
            <p className="hint">
              Each paid plan has a 7-day free trial, with no card needed. Prices exclude tax, which is added at checkout. Payments are handled by Paddle, our merchant of
              record; to cancel or see your invoices, use the link in Paddle's receipt email. <Link to="/pricing">Compare the plans</Link>.
            </p>
            <div className="plan">
              <p>
                <b>Teacher Paid, £20 a year + tax</b>
                <br />
                <small>Up to 5 classes of up to 30 pupils, with each pupil's history and homework.</small>
              </p>
              <PlanActions plan="teacher" teacher={teacher} status={status} onStatus={setStatus} umsBilling primary />
            </div>
            <div className="plan">
              <p>
                <b>School Licence, £100 a year + tax</b>
                <br />
                <small>20 classes across the school for all its teachers, shared results and results by material type.</small>
              </p>
              <PlanActions plan="school" teacher={teacher} status={status} onStatus={setStatus} umsBilling />
            </div>
            <p className="hint">
              By starting a trial or buying you agree to the <Link to="/terms">terms of service</Link> and the <Link to="/refunds">refund policy</Link> (full refund
              within {LEGAL.refundDays} days). We send Paddle no pupil information (<Link to="/privacy">privacy</Link>).
            </p>
          </fieldset>
        ) : (
          <p className="hint">
            Paid plans are bought with a school account. Been given a licence code? Enter it below. <Link to="/pricing">See the plans</Link>.
          </p>
        )}

        {!ums && (
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void run("code", (t) => redeemCode(t, code), "Code accepted.").then(() => setCode(""));
              }}
            >
              <fieldset>
                <legend>Licence code</legend>
                <p className="hint">Been given a code, or have an offer code? It adds its time on the teacher plan to your account.</p>
                <div className="joinrow">
                  <label className="field">
                    Code
                    <input
                      value={code}
                      autoCapitalize="characters"
                      autoComplete="off"
                      spellCheck={false}
                      maxLength={24}
                      placeholder="XXXX-XXXX-XXXX"
                      onChange={(e) => setCode(e.target.value)}
                    />
                  </label>
                  <button type="submit" className="btn" disabled={busy !== null || code.replace(/[^a-z0-9]/gi, "").length < 4}>
                    {busy === "code" ? "Checking…" : "Use code"}
                  </button>
                </div>
              </fieldset>
            </form>

            <fieldset>
              <legend>School licence</legend>
              {me.school ? (
                <>
                  <p>
                    You're in <b>{me.school.name}</b>'s school licence.
                  </p>
                  {me.school.owner ? (
                    <>
                      <p>
                        School code to share with your colleagues: <b className="code">{me.school.code}</b>
                      </p>
                      <p className="hint">They enter it here, in their own account. Teachers in your school licence:</p>
                      <ul className="members">
                        {me.school.members?.map((m) => (
                          <li key={m.id}>
                            {m.name || m.email || "DINO teacher"}
                            {m.email && m.name ? ` (${m.email})` : ""}
                            {m.id !== me.id && (
                              <>
                                {" "}
                                <button
                                  type="button"
                                  className="linkbtn"
                                  onClick={() =>
                                    window.confirm(`Take ${m.name || m.email} out of the school licence?`) && void run("rm", (t) => removeSchoolMember(t, m.id))
                                  }
                                >
                                  Remove<span className="visually-hidden"> {m.name || m.email}</span>
                                </button>
                              </>
                            )}
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : (
                    <button type="button" className="btn ghost" disabled={busy !== null} onClick={() => void run("leave", (t) => leaveSchool(t))}>
                      Leave the school licence
                    </button>
                  )}
                </>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void run("school-join", (t) => joinSchool(t, schoolCode), "You've joined your school's licence.");
                  }}
                >
                  <p className="hint">If your school has a licence, enter the school code you were given.</p>
                  <div className="joinrow">
                    <label className="field">
                      School code
                      <input
                        value={schoolCode}
                        autoCapitalize="characters"
                        autoComplete="off"
                        spellCheck={false}
                        maxLength={12}
                        placeholder="SCH-XXXXXX"
                        onChange={(e) => setSchoolCode(e.target.value)}
                      />
                    </label>
                    <button type="submit" className="btn" disabled={busy !== null || schoolCode.trim().length < 6}>
                      Join
                    </button>
                  </div>
                </form>
              )}
            </fieldset>
          </>
        )}

        {me.via !== "dino" && (
          <p className="row">
            <button type="button" className="btn ghost" onClick={teacher.signOut}>
              Sign out
            </button>
          </p>
        )}
      </section>
    </main>
  );
}
