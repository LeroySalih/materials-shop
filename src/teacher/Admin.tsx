// The site admin's page (ADMIN_PERSON_IDS): every teacher who has signed in, with their school and
// plan. Schools, their verification, invitations, plans and trials are run in UMS, not here.
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { adminTeachers, describeLicence, fmtDate, type AdminTeacher } from "./api";
import type { Teacher } from "./useTeacher";

export function Admin({ teacher, onBack }: { teacher: Teacher; onBack: () => void }) {
  const [teachers, setTeachers] = useState<AdminTeacher[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();

  const load = useCallback(async () => {
    setError(null);
    try {
      setTeachers((await adminTeachers(await teacher.token())).teachers);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the teachers.");
    }
  }, [teacher]);

  useEffect(() => {
    heading.current?.focus();
    void load();
  }, [load]);

  return (
    <main className="wrap">
      <section className="panel" aria-labelledby={`${id}-h`}>
        <div className="row spread">
          <h2 id={`${id}-h`} ref={heading} tabIndex={-1}>
            Teachers (admin)
          </h2>
          <button type="button" className="btn ghost" onClick={onBack}>
            Back to the teacher area
          </button>
        </div>
        <p className="hint">
          Every teacher who has signed in here, with their school's plan. Schools, their checks, invitations, plans and trials are managed in the school account
          service (UMS).
        </p>
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}
        {teachers === null && !error && <p role="status">Loading…</p>}
        {teachers?.length === 0 && <p>No teachers yet.</p>}
        {teachers && teachers.length > 0 && (
          <ul className="sessions">
            {teachers.map((t) => (
              <li key={t.id}>
                <span>
                  <b>{t.name || "Teacher"}</b>
                  <br />
                  <small>
                    Joined {fmtDate(t.createdAt)}
                    {t.lastSeenAt ? ` · last seen ${fmtDate(t.lastSeenAt)}` : ""}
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
