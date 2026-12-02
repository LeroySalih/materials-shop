import { useId } from "react";
import { CONTENT } from "../content";
import { DIFFICULTY, MAX_MINUTES, MINUTE_PRESETS, MIN_MINUTES, jobPool, type Difficulty, type Settings } from "../engine/game";
import { Scene } from "./Scene";

export function Home({
  settings,
  onChange,
  onStart,
  onStudy,
  best,
  onClear,
}: {
  settings: Settings;
  onChange: (s: Settings) => void;
  onStart: () => void;
  onStudy: () => void;
  best: Record<string, number>;
  onClear: () => void;
}) {
  const id = useId();
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => onChange({ ...settings, [k]: v });
  const allCats = settings.categories.length === 0;
  const toggleCat = (cat: string) => {
    const current = allCats ? CONTENT.categories.map((c) => c.id) : settings.categories;
    const next = current.includes(cat) ? current.filter((c) => c !== cat) : [...current, cat];
    if (next.length === 0) return; // keep at least one topic
    set("categories", next.length === CONTENT.categories.length ? [] : next);
  };
  const pool = jobPool(CONTENT, settings).length;
  const bestHere = settings.mode === "day" ? best.day : best[`timed-${settings.minutes}`];
  return (
    <main className="wrap">
      <div className="scene">
        <Scene customer={null} mood="neutral" entering={false} />
      </div>
      <section className="panel start" aria-labelledby={`${id}-h`}>
        <h1 id={`${id}-h`}>The Materials Shop</h1>
        <p>
          You run the shop. Customers describe a job. Pick the right material, then say <i>why</i>.
        </p>
        <p className="hint">
          Based on the Edexcel GCSE Design and Technology specification: timbers, metals, polymers, textiles, papers
          and boards.
        </p>

        <form
          className="settings"
          onSubmit={(e) => {
            e.preventDefault();
            onStart();
          }}
        >
          <fieldset>
            <legend>Game</legend>
            <label className="choice">
              <input type="radio" name="mode" checked={settings.mode === "day"} onChange={() => set("mode", "day")} />
              <span>
                <b>A day in the shop</b>
                <small>8 customers, 5 stars. A lost sale costs a star.</small>
              </span>
            </label>
            <label className="choice">
              <input type="radio" name="mode" checked={settings.mode === "timed"} onChange={() => set("mode", "timed")} />
              <span>
                <b>Against the clock</b>
                <small>Serve as many customers as you can. The clock stops while you read feedback.</small>
              </span>
            </label>
            {settings.mode === "timed" && (
              <div className="minutes">
                <span id={`${id}-min`}>Minutes:</span>
                <div className="seg" role="group" aria-labelledby={`${id}-min`}>
                  {MINUTE_PRESETS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={settings.minutes === m}
                      className="segbtn"
                      onClick={() => set("minutes", m)}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                <label>
                  or
                  <input
                    type="number"
                    min={MIN_MINUTES}
                    max={MAX_MINUTES}
                    value={settings.minutes}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) set("minutes", Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, Math.round(v))));
                    }}
                    aria-label="Minutes"
                  />
                </label>
              </div>
            )}
          </fieldset>

          <fieldset>
            <legend>Topics</legend>
            <div className="checks">
              {CONTENT.categories.map((c) => (
                <label key={c.id} className="check">
                  <input type="checkbox" checked={allCats || settings.categories.includes(c.id)} onChange={() => toggleCat(c.id)} />
                  {c.name} <small>({c.spec})</small>
                </label>
              ))}
            </div>
            <label className="check">
              <input type="checkbox" checked={settings.pastPapersOnly} onChange={(e) => set("pastPapersOnly", e.target.checked)} />
              Past-paper customers only (Paper 1D)
            </label>
            <p className="hint" aria-live="polite">
              {pool} customers match.
            </p>
          </fieldset>

          <fieldset>
            <legend>Difficulty</legend>
            {(Object.keys(DIFFICULTY) as Difficulty[]).map((d) => (
              <label key={d} className="choice">
                <input type="radio" name="difficulty" checked={settings.difficulty === d} onChange={() => set("difficulty", d)} />
                <span>
                  <b>{DIFFICULTY[d].label}</b>
                  <small>{DIFFICULTY[d].blurb}</small>
                </span>
              </label>
            ))}
          </fieldset>

          <div className="row center">
            <button type="submit" className="btn">
              Open the shop
            </button>
            <button type="button" className="btn ghost" onClick={onStudy}>
              Study the materials
            </button>
          </div>
          {bestHere ? <p className="hint">Your best for this game: £{bestHere}</p> : null}
        </form>
        <p className="hint small">
          Progress is saved on this device only.{" "}
          <button type="button" className="linkbtn" onClick={onClear}>
            Reset my progress
          </button>
        </p>
      </section>
    </main>
  );
}
