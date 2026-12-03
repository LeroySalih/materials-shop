// The game settings a teacher picks for a live game: mode, length, difficulty, topics, past papers.
import { useId } from "react";
import { CONTENT } from "../content";
import { DIFFICULTY, MAX_MINUTES, MIN_MINUTES, MINUTE_PRESETS, type Difficulty, type Settings } from "../engine/game";

export function SettingsPicker({ value, onChange }: { value: Settings; onChange: (s: Settings) => void }) {
  const id = useId();
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => onChange({ ...value, [k]: v });
  const all = value.categories.length === 0;
  const toggle = (cat: string) => {
    const current = all ? CONTENT.categories.map((c) => c.id) : value.categories;
    const next = current.includes(cat) ? current.filter((c) => c !== cat) : [...current, cat];
    if (next.length === 0) return; // keep at least one topic
    set("categories", next.length === CONTENT.categories.length ? [] : next);
  };
  const minutes = [...new Set([...MINUTE_PRESETS, value.minutes])].sort((a, b) => a - b);
  return (
    <div className="picker">
      <div role="radiogroup" aria-labelledby={`${id}-mode`}>
        <p id={`${id}-mode`} className="pickerlabel">
          Game
        </p>
        <label className="choice">
          <input type="radio" name={`${id}-m`} checked={value.mode === "day"} onChange={() => set("mode", "day")} />
          <span>A day in the shop (8 customers)</span>
        </label>
        <label className="choice">
          <input type="radio" name={`${id}-m`} checked={value.mode === "timed"} onChange={() => set("mode", "timed")} />
          <span>Against the clock</span>
        </label>
        {value.mode === "timed" && (
          <label className="field inline">
            Minutes{" "}
            <select value={value.minutes} onChange={(e) => set("minutes", Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, Number(e.target.value))))}>
              {minutes.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <label className="field inline">
        Difficulty{" "}
        <select value={value.difficulty} onChange={(e) => set("difficulty", e.target.value as Difficulty)}>
          {(Object.keys(DIFFICULTY) as Difficulty[]).map((d) => (
            <option key={d} value={d}>
              {DIFFICULTY[d].label}
            </option>
          ))}
        </select>
      </label>
      <p className="hint small">{DIFFICULTY[value.difficulty].blurb}</p>
      <fieldset className="topics">
        <legend>Topics</legend>
        <div className="checks">
          {CONTENT.categories.map((c) => (
            <label key={c.id} className="check">
              <input type="checkbox" checked={all || value.categories.includes(c.id)} onChange={() => toggle(c.id)} /> {c.name}
            </label>
          ))}
          <label className="check">
            <input type="checkbox" checked={value.pastPapersOnly} onChange={(e) => set("pastPapersOnly", e.target.checked)} /> Past-paper customers only
          </label>
        </div>
      </fieldset>
    </div>
  );
}
