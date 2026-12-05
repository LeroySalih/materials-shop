import { useEffect, useRef } from "react";
import { CONTENT } from "../content";
import { START_STARS, type GameSummary } from "../engine/game";
import { ordinal, percentOf, type ReportResult } from "../results/leaderboard";
import { Scene } from "./Scene";

const mat = (id: string) => CONTENT.materials.find((m) => m.id === id)!;
const prop = (id: string) => CONTENT.properties.find((p) => p.id === id)!;

export function Summary({
  summary,
  newBest,
  classResult = null,
  homeworkNote = null,
  onAgain,
  onHome,
}: {
  summary: GameSummary;
  newBest: boolean;
  classResult?: ReportResult | "sending" | null;
  /** Whether the game counted towards the homework it was played for. */
  homeworkNote?: string | null;
  onAgain: () => void;
  onHome: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const title =
    summary.endedBy === "stars"
      ? "The shop closed early: too many customers left"
      : summary.endedBy === "time"
        ? "Time's up!"
        : "End of the day";
  return (
    <main className="wrap">
      <div className="scene">
        <Scene customer={null} mood="neutral" entering={false} />
      </div>
      <section className="panel" aria-labelledby="sum-h">
        <h2 id="sum-h" ref={heading} tabIndex={-1}>
          {title}
        </h2>
        <div className="sumgrid">
          <div>
            <b>£{summary.money}</b>Takings
          </div>
          {summary.stars !== null ? (
            <div>
              <b>
                {summary.stars}/{START_STARS}
              </b>
              Stars
            </div>
          ) : (
            <div>
              <b>{summary.perMinute ?? 0}</b>Customers a minute
            </div>
          )}
          <div>
            <b>{summary.served}</b>Customers served
          </div>
        </div>
        <p className="hint">
          {summary.full} full sales, {summary.partial} smaller sales, {summary.lost} lost.
          {summary.served > 0 ? ` You took ${percentOf(summary.money, summary.served)}% of the money on offer (£${50 * summary.served}).` : ""}
        </p>
        {classResult && (
          <p className={`sent ${classResult === "sending" ? "" : classResult.ok ? "sent" : "rejected"}`} role="status">
            {classResult === "sending"
              ? "Sending your score to the leaderboard…"
              : !classResult.ok
                ? `Your score couldn't go on the leaderboard: ${classResult.error}`
                : classResult.rank
                  ? `You're ${ordinal(classResult.rank)} of ${classResult.of} on the leaderboard.`
                  : "Your score is on the leaderboard."}
          </p>
        )}
        {homeworkNote && (
          <p className="sent" role="status">
            {homeworkNote}
          </p>
        )}
        {newBest && (
          <p>
            <b>New best!</b>
          </p>
        )}
        {summary.revise.length ? (
          <>
            <h2>Revise these materials</h2>
            <ul className="revise">
              {summary.revise.map(mat).map((m) => (
                <li key={m.id}>
                  <b>{m.name}</b>: {m.props.map((p) => prop(p).name.toLowerCase()).join(", ")}
                </li>
              ))}
            </ul>
          </>
        ) : summary.served > 0 ? (
          <p>
            <b>Perfect game: every customer got the best answer.</b>
          </p>
        ) : null}
        <div className="row">
          <button type="button" className="btn" onClick={onAgain}>
            Play again
          </button>
          <button type="button" className="btn ghost" onClick={onHome}>
            Back to the start
          </button>
        </div>
      </section>
    </main>
  );
}
