// The school's results (/teacher/school, school licence): every class in the school with its
// teacher and how its pupils are doing, each one open to see read-only, and the results by
// material type across the whole school.
import { useEffect, useId, useRef, useState } from "react";
import { MaterialResults } from "./MaterialResults";
import { fmtDate, getSchool, getSchoolAnalysis, type SchoolClass } from "./api";
import type { Teacher } from "./useTeacher";

export function SchoolResults({ teacher, onBack, onClass }: { teacher: Teacher; onBack: () => void; onClass: (id: string) => void }) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [data, setData] = useState<{
    school: { name: string } | null;
    limit: number | null;
    classes: SchoolClass[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    heading.current?.focus();
    let live = true;
    (async () => {
      try {
        const r = await getSchool(await teacher.token());
        if (live) setData(r);
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : "Couldn't load the school's classes.");
      }
    })();
    return () => {
      live = false;
    };
  }, [teacher.token]);

  return (
    <main className="wrap">
      <section className="panel" aria-labelledby={`${id}-h`}>
        <div className="row spread">
          <h1 id={`${id}-h`} ref={heading} tabIndex={-1}>
            {data?.school ? `${data.school.name}: results` : "Your school's results"}
          </h1>
          <button type="button" className="btn ghost" onClick={onBack}>
            Back to your classes
          </button>
        </div>
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}
        {!data && !error && <p role="status">Loading…</p>}
        {data && (
          <>
            <h2>
              Every class ({data.classes.length}
              {data.limit === null ? "" : ` of ${data.limit}`})
            </h2>
            <p className="hint">
              Every teacher in the school licence sees every class here. Open another teacher's class to see its pupils' results; only its own teacher can change it. Its name and its pupils' names show when your school account lets you see its class list (school admins); otherwise pupils are numbered.
            </p>
            {data.classes.length === 0 ? (
              <p>No classes yet.</p>
            ) : (
              <ul className="sessions">
                {data.classes.map((c) => (
                  <li key={c.id}>
                    <span>
                      <b>{c.name}</b> <small className="muted">{c.mine ? "your class" : (c.teacher ?? "another teacher")}</small>
                      <br />
                      <small>
                        {c.pupils} pupil{c.pupils === 1 ? "" : "s"} · {c.games} game{c.games === 1 ? "" : "s"}
                        {c.fullPercent === null ? "" : ` · ${c.fullPercent}% full sales`}
                        {c.lastPlayed ? ` · last game ${fmtDate(c.lastPlayed)}` : ""}
                        {c.tracking ? "" : " · paused: over the licence's classes"}
                      </small>
                    </span>
                    <button type="button" className="btn ghost" onClick={() => onClass(c.id)}>
                      Open<span className="visually-hidden"> {c.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <MaterialResults title="Results by material type, across the school" load={async () => getSchoolAnalysis(await teacher.token())} />
          </>
        )}
      </section>
    </main>
  );
}
