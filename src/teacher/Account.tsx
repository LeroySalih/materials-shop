// A teacher's account: who they are signed in as and whether their school's licence covers them.
// Accounts and the licence are the school's, in UMS (docs/DATA-RULES.md); this site shows no prices.
import { useEffect, useId, useRef } from "react";
import { describeLicence } from "./api";
import type { Teacher } from "./useTeacher";

export function Account({ teacher, onBack }: { teacher: Teacher; onBack: () => void }) {
  const me = teacher.me!;
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();

  useEffect(() => {
    heading.current?.focus();
  }, []);

  const l = me.licence;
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
        <p className="hint">Your school's admin looks after the licence in your school account.</p>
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
