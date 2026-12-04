// Results by material type (school licence): for each material category, how the pupils' answers
// went, the jobs they lost most often, the materials they wrongly chose most, and (for a class)
// each pupil's results per material type. Built from the answers pupils' games send.
import { useEffect, useId, useState } from "react";
import { CONTENT } from "../content";
import type { Analysis, Tally } from "./api";

const catName = (id: string) => CONTENT.categories.find((c) => c.id === id)?.name ?? (id === "other" ? "Other" : id);
const matName = (id: string) => CONTENT.materials.find((m) => m.id === id)?.name ?? id;
function jobName(id: string) {
  const j = CONTENT.jobs.find((x) => x.id === id);
  return j ? `${j.customer}: “${j.text}”` : id;
}
const pc = (n: number | null) => (n === null ? "–" : `${n}%`);
const partPercent = (t: Tally) => (t.answers ? Math.round((100 * t.partial) / t.answers) : null);

/** Loads an analysis and shows it; `load` is called once. */
export function MaterialResults({ load, title = "Results by material type" }: { load: () => Promise<Analysis>; title?: string }) {
  const id = useId();
  const [data, setData] = useState<Analysis | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    load().then(
      (a) => live && setData(a),
      (e) => live && setError(e instanceof Error ? e.message : "Couldn't load the results."),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section className="analysis" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>{title}</h2>
      {error && <p className="notice">{error}</p>}
      {!data && !error && <p role="status">Loading…</p>}
      {data && data.answers === 0 && <p>No answers recorded yet. They appear here as pupils play.</p>}
      {data && data.answers > 0 && (
        <>
          <p className="hint">
            {data.answers} answer{data.answers === 1 ? "" : "s"} so far: {pc(data.fullPercent)} given the best material and reason. Each answer counts under the material
            type the customer's job needs.
          </p>
          <div className="tablewrap" tabIndex={0} role="region" aria-label={`${title}: table`}>
            <table className="pupils">
              <thead>
                <tr>
                  <th scope="col">Material type</th>
                  <th scope="col">Answers</th>
                  <th scope="col">Full marks</th>
                  <th scope="col">Part marks</th>
                  <th scope="col">Lost</th>
                </tr>
              </thead>
              <tbody>
                {data.categories.map((c) => (
                  <tr key={c.id}>
                    <th scope="row">{catName(c.id)}</th>
                    <td>{c.answers}</td>
                    <td>{pc(c.fullPercent)}</td>
                    <td>{pc(partPercent(c))}</td>
                    <td>{pc(c.lostPercent)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.categories.map((c) =>
            c.hardestJobs.length || c.wrongChoices.length ? (
              <details key={c.id} className="pastgames">
                <summary>{catName(c.id)}: where pupils go wrong</summary>
                {c.hardestJobs.length > 0 && (
                  <>
                    <h3>Hardest jobs</h3>
                    <ul>
                      {c.hardestJobs.map((j) => (
                        <li key={j.id}>
                          {jobName(j.id)}{" "}
                          <small className="muted">
                            lost {pc(j.lostPercent)} of {j.answers}
                          </small>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {c.wrongChoices.length > 0 && (
                  <>
                    <h3>Wrong materials chosen most</h3>
                    <ul>
                      {c.wrongChoices.map((w) => (
                        <li key={w.id}>
                          {matName(w.id)}{" "}
                          <small className="muted">
                            {w.times} time{w.times === 1 ? "" : "s"}
                          </small>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </details>
            ) : null,
          )}
          {data.pupils && data.pupils.length > 0 && <PupilsByType analysis={data} />}
        </>
      )}
    </section>
  );
}

/** Each pupil's share of full marks per material type. */
function PupilsByType({ analysis }: { analysis: Analysis }) {
  const cats = analysis.categories.map((c) => c.id);
  return (
    <>
      <h3>Each pupil by material type</h3>
      <p className="hint small">The share of their answers given full marks, with how many answers in brackets.</p>
      <div className="tablewrap" tabIndex={0} role="region" aria-label="Each pupil by material type: table">
        <table className="pupils">
          <thead>
            <tr>
              <th scope="col">Pupil</th>
              {cats.map((c) => (
                <th scope="col" key={c}>
                  {catName(c)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {analysis.pupils!.map((p) => (
              <tr key={p.id}>
                <th scope="row">{p.name}</th>
                {cats.map((c) => {
                  const t = p.categories[c];
                  return <td key={c}>{t ? `${pc(t.fullPercent)} (${t.answers})` : "–"}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
