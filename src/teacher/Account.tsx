// A teacher's account: their licence, subscribing (teacher or school licence, through Paddle),
// managing the subscription, a licence code from Leroy, and joining or running a school licence.
import { useEffect, useId, useRef, useState } from "react";
import {
  billingConfig,
  describeLicence,
  joinSchool,
  leaveSchool,
  portalLink,
  redeemCode,
  removeSchoolMember,
  startCheckout,
  type BillingConfig,
  type Me,
} from "./api";
import { openCheckout } from "./paddle";
import type { Teacher } from "./useTeacher";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function Account({ teacher, onBack }: { teacher: Teacher; onBack: () => void }) {
  const me = teacher.me!;
  const [billing, setBilling] = useState<BillingConfig | null>(null);
  const [code, setCode] = useState("");
  const [schoolCode, setSchoolCode] = useState("");
  const [schoolName, setSchoolName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();

  useEffect(() => {
    heading.current?.focus();
    billingConfig()
      .then(setBilling)
      .catch(() => setBilling(null));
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

  /** After paying, Paddle tells our server within seconds; check until the licence shows. */
  const waitForLicence = async (plan: "teacher" | "school") => {
    setMessage("Thank you! Setting up your licence…");
    for (let i = 0; i < 20; i++) {
      await wait(i < 5 ? 1500 : 3000);
      const m = await teacher.refresh();
      if (m && m.licence.active && m.licence.source === plan) {
        setMessage(plan === "school" ? "Your school licence is ready. Share the school code below with your colleagues." : "You're subscribed. Thank you!");
        return;
      }
    }
    setMessage("Your payment went through. Your licence can take a few minutes to show; reload this page in a moment. If it still hasn't shown after an hour, email the receipt to the site's owner.");
  };

  const buy = (plan: "teacher" | "school") =>
    run(plan, async (token) => {
      if (!billing?.enabled) throw new Error("Paying online isn't set up yet.");
      const c = await startCheckout(token, plan, plan === "school" ? schoolName : undefined);
      await openCheckout(billing, c, { onDone: () => void waitForLicence(plan), onClosed: () => undefined });
    });

  const l = me.licence;
  const paid = l.active && (l.source === "teacher" || l.source === "school");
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
        <div className={`licence ${l.active ? "ok" : "ended"}`} role="status">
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

        {!paid && (
          <fieldset>
            <legend>Subscribe</legend>
            {billing === null ? (
              <p className="hint">Checking whether paying online is set up…</p>
            ) : !billing.enabled ? (
              <p className="hint">Paying online isn't set up yet. Ask for a licence code instead.</p>
            ) : (
              <>
                <p className="hint">Payments are taken by Paddle, who send your receipt or invoice. The licence renews each year; you can cancel any time.</p>
                {billing.plans.teacher && (
                  <div className="plan">
                    <p>
                      <b>Teacher licence, {billing.plans.teacher.label}</b>
                      <br />
                      <small>For you: classes, pupil tracking and class leaderboards.</small>
                    </p>
                    <button type="button" className="btn" disabled={busy !== null} onClick={() => void buy("teacher")}>
                      {busy === "teacher" ? "Opening Paddle…" : "Subscribe"}
                    </button>
                  </div>
                )}
                {billing.plans.school && (
                  <form
                    className="plan"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void buy("school");
                    }}
                  >
                    <p>
                      <b>School licence, {billing.plans.school.label}</b>
                      <br />
                      <small>For every teacher at your school: you get a school code to share with them.</small>
                    </p>
                    <label className="field">
                      School name
                      <input value={schoolName} maxLength={100} autoComplete="organization" onChange={(e) => setSchoolName(e.target.value)} required />
                    </label>
                    <button type="submit" className="btn" disabled={busy !== null || !schoolName.trim()}>
                      {busy === "school" ? "Opening Paddle…" : "Buy a school licence"}
                    </button>
                  </form>
                )}
              </>
            )}
          </fieldset>
        )}
        {(l.source === "teacher" || me.school?.owner) && (
          <p>
            <button
              type="button"
              className="btn ghost"
              disabled={busy !== null}
              onClick={() =>
                void run("portal", async (token) => {
                  const { url } = await portalLink(token);
                  window.location.assign(url);
                })
              }
            >
              {busy === "portal" ? "Opening Paddle…" : "Manage subscription, invoices or card"}
            </button>
          </p>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run("code", (t) => redeemCode(t, code), "Code accepted.").then(() => setCode(""));
          }}
        >
          <fieldset>
            <legend>Licence code</legend>
            <p className="hint">Been given a code? It adds its time to your account.</p>
            <div className="joinrow">
              <label className="field">
                Code
                <input value={code} autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={20} placeholder="XXXX-XXXX-XXXX" onChange={(e) => setCode(e.target.value)} />
              </label>
              <button type="submit" className="btn" disabled={busy !== null || code.replace(/[^a-z0-9]/gi, "").length < 12}>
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
                              onClick={() => window.confirm(`Take ${m.name || m.email} out of the school licence?`) && void run("rm", (t) => removeSchoolMember(t, m.id))}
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
              <p className="hint">If your school has a licence, enter the school code from whoever bought it.</p>
              <div className="joinrow">
                <label className="field">
                  School code
                  <input value={schoolCode} autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={12} placeholder="SCH-XXXXXX" onChange={(e) => setSchoolCode(e.target.value)} />
                </label>
                <button type="submit" className="btn" disabled={busy !== null || schoolCode.trim().length < 6}>
                  Join
                </button>
              </div>
            </form>
          )}
        </fieldset>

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
