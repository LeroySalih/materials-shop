import { useEffect, useId, useRef, useState } from "react";
import { CONTENT } from "../content";
import { FULL, jobCategory, validReasonsFor } from "../engine";
import { DAY_LENGTH, DIFFICULTY, START_STARS, isLastCustomer, servedSoFar, timeLeftMs, type Action, type GameState } from "../engine/game";
import { FLAG_REASONS, sendFlag, type FlagReason } from "../results/flags";
import { Scene, type Mood } from "./Scene";
import { Tabs } from "./Tabs";

const mat = (id: string) => CONTENT.materials.find((m) => m.id === id)!;
const prop = (id: string) => CONTENT.properties.find((p) => p.id === id)!;
const catName = (id: string) => CONTENT.categories.find((c) => c.id === id)?.name ?? id;
const lower = (s: string) => s.toLowerCase();

export function clock(ms: number): string {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function Hud({ state, best }: { state: GameState; best: number }) {
  const timed = state.settings.mode === "timed";
  const left = timeLeftMs(state);
  return (
    <div className="hud">
      {timed ? (
        <span className={`timer${left <= 30_000 ? " low" : ""}`} role="timer" aria-label={`Time left ${clock(left)}`}>
          ⏱ {clock(left)}
        </span>
      ) : (
        <span>
          Customer {Math.min(servedSoFar(state) + (state.phase === "result" ? 0 : 1), DAY_LENGTH)} of {DAY_LENGTH}
        </span>
      )}
      {!timed && (
        <span className="stars" aria-label={`${state.stars} of ${START_STARS} stars`}>
          {"★".repeat(state.stars)}
          <span className="lost">{"★".repeat(START_STARS - state.stars)}</span>
        </span>
      )}
      {timed && <span>Served: {servedSoFar(state)}</span>}
      <span>Takings: £{state.money}</span>
      <span className="muted">Best: £{best}</span>
    </div>
  );
}

function Bubble({ state }: { state: GameState }) {
  const showCat = DIFFICULTY[state.settings.difficulty].showCategory;
  return (
    <div className="bubble" aria-live="polite">
      <div className="who">{state.job.customer}</div>
      <div>{state.job.text}</div>
      {showCat && <span className="tag">Looking for: {catName(jobCategory(CONTENT, state.job))}</span>}
    </div>
  );
}

function Choose({ state, dispatch }: { state: GameState; dispatch: (a: Action) => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [state.job.id]);
  return (
    <section className="panel" aria-labelledby="choose-h">
      <h2 id="choose-h" ref={heading} tabIndex={-1}>
        Which material do you suggest?
      </h2>
      <Tabs
        idPrefix="shelf"
        label="Material categories"
        items={CONTENT.categories.map((c) => ({ id: c.id, label: c.name }))}
        selected={state.tab}
        onSelect={(category) => dispatch({ type: "tab", category })}
      />
      <div className="shelf" role="tabpanel" id="shelf-panel" aria-labelledby={`shelf-tab-${state.tab}`}>
        {CONTENT.materials
          .filter((m) => m.cat === state.tab)
          .map((m) => (
            <button key={m.id} type="button" className="mat" onClick={() => dispatch({ type: "choose", matId: m.id })}>
              <span className="sw" style={{ background: m.color }} aria-hidden="true" />
              <span className="nm">{m.name}</span>
              <span className="sb">{m.sub}</span>
            </button>
          ))}
      </div>
    </section>
  );
}

function Reason({ state, dispatch }: { state: GameState; dispatch: (a: Action) => void }) {
  const m = mat(state.matId as string);
  const defs = DIFFICULTY[state.settings.difficulty].showDefinitions;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <section className="panel" aria-labelledby="reason-h">
      <div className="chosen">
        <span className="sw" style={{ background: m.color }} aria-hidden="true" />
        <div>
          <h2 id="reason-h" ref={heading} tabIndex={-1}>
            {m.name}
          </h2>
          <p className="hint">Why is it the right choice?</p>
        </div>
      </div>
      <div className="reasons">
        {state.options.map((id) => (
          <button key={id} type="button" className="reason" onClick={() => dispatch({ type: "answer", propId: id })}>
            <b>{prop(id).name}</b>
            {defs && <span>{prop(id).def}</span>}
          </button>
        ))}
      </div>
      <div className="row">
        <button type="button" className="btn ghost" onClick={() => dispatch({ type: "back" })}>
          ← Choose a different material
        </button>
      </div>
    </section>
  );
}

function FlagAnswer({ state }: { state: GameState }) {
  const answer = state.answers.at(-1)!;
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<FlagReason | null>(null);
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "queued" | "rejected">("idle");
  const id = useId();
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) first.current?.focus();
  }, [open]);

  if (status === "sent" || status === "queued" || status === "rejected") {
    return (
      <p className="hint flagged" role="status">
        {status === "sent"
          ? "Thanks. You flagged this answer and it will be checked."
          : status === "queued"
            ? "Thanks. Your flag will be sent when you're back online, while this page is open."
            : "Sorry, your flag couldn't be sent."}
      </p>
    );
  }
  if (!open) {
    return (
      <button type="button" className="linkbtn flagbtn" onClick={() => setOpen(true)} aria-expanded={false}>
        <span aria-hidden="true">⚑ </span>Flag this answer
      </button>
    );
  }
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason) return;
    setStatus("sending");
    const { jobId, matId, propId, outcome } = answer;
    setStatus(await sendFlag({ jobId, matId, propId, outcome, contentVersion: CONTENT.meta.contentVersion, reason }));
  };
  return (
    <form className="flagform" onSubmit={submit}>
      <fieldset>
        <legend>Think the game got this one wrong? What's wrong?</legend>
        {(Object.keys(FLAG_REASONS) as FlagReason[]).map((r, i) => (
          <label key={r} className="choice">
            <input ref={i === 0 ? first : undefined} type="radio" name={`${id}-r`} checked={reason === r} onChange={() => setReason(r)} />
            <span>{FLAG_REASONS[r]}</span>
          </label>
        ))}
      </fieldset>
      <div className="row">
        <button type="submit" className="btn ghost" disabled={status === "sending" || !reason}>
          Send flag
        </button>
        <button type="button" className="linkbtn" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function Result({ state, dispatch, canFlag }: { state: GameState; dispatch: (a: Action) => void; canFlag: boolean }) {
  const r = state.last!;
  const job = state.job;
  const answer = state.answers.at(-1)!;
  const m = mat(answer.matId);
  const reason = lower(prop(answer.propId).name);
  const needs = job.needs.map((n) => lower(prop(n).name)).join(", ");
  const better = (
    <ul>
      {job.good.map((id) => (
        <li key={id}>
          <b>{mat(id).name}</b>: {validReasonsFor(job, mat(id)).map((n) => lower(prop(n).name)).join(", ")}
        </li>
      ))}
    </ul>
  );
  let head: string;
  let body: React.ReactNode;
  if (r.outcome === "full") {
    head = "Sale made!";
    body = (
      <p>
        {m.name} works because of its {reason}.
      </p>
    );
  } else if (r.outcome === "partial") {
    head = "Smaller sale";
    body = (
      <>
        <p>
          {r.materialRating === "good"
            ? `${prop(answer.propId).name} isn't the main reason here. The customer needed: ${needs}.`
            : `${m.name} will do, but there are better choices.`}
        </p>
        <p>Best answers:</p>
        {better}
      </>
    );
  } else {
    head = "No sale: the customer went elsewhere";
    body = (
      <>
        <p>{r.materialRating === "ok" ? `${m.name} could work, but ${reason} wasn't the reason that mattered.` : r.whyText}</p>
        <p>A better choice:</p>
        {better}
      </>
    );
  }
  const last = isLastCustomer(state);
  const next = useRef<HTMLButtonElement>(null);
  useEffect(() => next.current?.focus(), []);
  return (
    <section className="panel">
      <div className={`result ${r.outcome}`} role="status">
        <h2>{head}</h2>
        {body}
        {job.paper && <p className="hint">Based on Edexcel Paper 1D past paper, {job.paper}</p>}
      </div>
      <div className="row">
        <button ref={next} type="button" className="btn" onClick={() => dispatch({ type: "next" })}>
          {last ? "Close the shop" : "Next customer"}
        </button>
        <button type="button" className="btn ghost" onClick={() => dispatch({ type: "quit" })}>
          End game
        </button>
      </div>
      {canFlag && <FlagAnswer state={state} />}
    </section>
  );
}

export function Play({ state, dispatch, best, canFlag = false }: { state: GameState; dispatch: (a: Action) => void; best: number; canFlag?: boolean }) {
  const mood: Mood = state.phase === "result" ? (state.last?.outcome === "lost" ? "sad" : "happy") : "neutral";
  // Replay the walk-in animation for each new customer.
  const [entering, setEntering] = useState(true);
  useEffect(() => {
    setEntering(true);
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setEntering(false)));
    return () => cancelAnimationFrame(id);
  }, [state.job.id, state.answers.length === 0]);
  const coin = state.phase === "result" && state.last && state.last.money > 0 ? state.last.money : 0;
  return (
    <main className="wrap">
      <Hud state={state} best={best} />
      <div className="scene">
        <Bubble state={state} />
        <Scene customer={state.job.customer} mood={mood} entering={entering} />
        {coin > 0 && (
          <div className={`coin${coin === FULL ? " big" : ""}`} aria-hidden="true" key={state.answers.length}>
            +£{coin}
          </div>
        )}
      </div>
      {state.phase === "choose" && <Choose state={state} dispatch={dispatch} />}
      {state.phase === "reason" && <Reason state={state} dispatch={dispatch} />}
      {state.phase === "result" && <Result state={state} dispatch={dispatch} canFlag={canFlag} />}
    </main>
  );
}
