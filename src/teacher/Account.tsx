// A teacher's account: who they are signed in as, their school's plan and, for the school's admin,
// the School Licence's 7-day free trial and buying it, which UMS runs (PlanActions, server/billing.mjs).
// Accounts come from the school (docs/DATA-RULES.md): there are no teacher plans or licence codes.
import { useEffect, useId, useRef } from "react";
import { LEGAL } from "../app/legal";
import { Link } from "../app/router";
import { describeLicence } from "./api";
import { PlanActions, useBilling } from "./PlanActions";
import type { Teacher } from "./useTeacher";

export function Account({ teacher, onBack }: { teacher: Teacher; onBack: () => void }) {
  const me = teacher.me!;
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const { status, setStatus, checking } = useBilling(teacher);

  useEffect(() => {
    heading.current?.focus();
  }, []);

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
          {me.name} · signed in with your school account{me.school?.name ? ` at ${me.school.name}` : ""}
        </p>
        <div className="licence ok" role="status">
          <p>{describeLicence(l)}</p>
        </div>
        {checking && (
          <p className="sent" role="status">
            Checking for your payment: your plan updates within a minute.
          </p>
        )}
        <fieldset>
          <legend>Your school's plan</legend>
          <p className="hint">
            The School Licence is bought by your school's admin for the whole school. A school we have checked can try it free for 7 days, with no card needed.
            Prices exclude tax, which is added at checkout. <Link to="/pricing">Compare the plans</Link>.
          </p>
          <div className="plan">
            <p>
              <b>School Licence, £100 a year + tax</b>
              <br />
              <small>20 classes across the school for all its teachers, pupil history, homework, shared results and results by material type.</small>
            </p>
            <PlanActions teacher={teacher} status={status} onStatus={setStatus} primary />
          </div>
          <p className="hint">
            By starting a trial or buying you agree to the <Link to="/terms">terms of service</Link> and the <Link to="/refunds">refund policy</Link> (full refund
            within {LEGAL.refundDays} days). No pupil information goes to the payment provider (<Link to="/privacy">privacy</Link>).
          </p>
        </fieldset>
        <p className="hint">Your name, email and password belong to your school account: change them there, or ask your school's admin.</p>
        <p className="row">
          <button type="button" className="btn ghost" onClick={teacher.signOut}>
            Sign out
          </button>
        </p>
      </section>
    </main>
  );
}
