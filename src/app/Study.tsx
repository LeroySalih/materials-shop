import { useEffect, useRef, useState } from "react";
import { CONTENT } from "../content";
import { Tabs } from "./Tabs";

const prop = (id: string) => CONTENT.properties.find((p) => p.id === id)!;
const GROUPS = ["mechanical", "physical", "working", "other"];

type View = "materials" | "properties";

/** Revision view: every material with its properties, and every property with the materials that have it. */
export function Study({ onBack, misses }: { onBack: () => void; misses: Record<string, number> }) {
  const [view, setView] = useState<View>("materials");
  const [cat, setCat] = useState<string>(CONTENT.categories[0]?.id ?? "");
  const [filter, setFilter] = useState<string>("");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const mats = CONTENT.materials.filter((m) => m.cat === cat && (!filter || m.props.includes(filter)));
  const weak = Object.entries(misses)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([id]) => CONTENT.materials.find((m) => m.id === id))
    .filter((m) => m !== undefined);

  return (
    <main className="wrap">
      <section className="panel" aria-labelledby="study-h">
        <div className="row spread">
          <h1 id="study-h" ref={heading} tabIndex={-1}>
            Study the materials
          </h1>
          <button type="button" className="btn ghost" onClick={onBack}>
            ← Back
          </button>
        </div>

        {weak.length > 0 && (
          <p className="hint">
            You've missed these most often: {weak.map((m) => m.name).join(", ")}.
          </p>
        )}

        <div className="seg" role="group" aria-label="Study by">
          <button type="button" className="segbtn" aria-pressed={view === "materials"} onClick={() => setView("materials")}>
            By material
          </button>
          <button type="button" className="segbtn" aria-pressed={view === "properties"} onClick={() => setView("properties")}>
            By property
          </button>
        </div>

        {view === "materials" ? (
          <>
            <Tabs
              idPrefix="study"
              label="Material categories"
              items={CONTENT.categories.map((c) => ({ id: c.id, label: c.name }))}
              selected={cat}
              onSelect={setCat}
            />
            <div role="tabpanel" id="study-panel" aria-labelledby={`study-tab-${cat}`}>
              <label className="filter">
                Show only materials that are:{" "}
                <select value={filter} onChange={(e) => setFilter(e.target.value)}>
                  <option value="">(any property)</option>
                  {CONTENT.properties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <p className="hint">
                Spec section {CONTENT.categories.find((c) => c.id === cat)?.spec}. Properties are the ones the materials
                wiki links to each material.
              </p>
              {mats.length === 0 && <p>No {CONTENT.categories.find((c) => c.id === cat)?.name.toLowerCase()} have that property.</p>}
              <ul className="cards">
                {mats.map((m) => (
                  <li key={m.id} className="card">
                    <div className="card-h">
                      <span className="sw" style={{ background: m.color }} aria-hidden="true" />
                      <div>
                        <b>{m.name}</b>
                        <div className="sb">{m.sub}</div>
                      </div>
                    </div>
                    {m.props.length === 0 && <p className="hint">No properties linked in the wiki yet.</p>}
                    <ul className="props">
                      {m.props.map((p) => (
                        <li key={p} title={prop(p).def}>
                          {prop(p).name}
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </div>
          </>
        ) : (
          <dl className="glossary">
            {[...CONTENT.properties]
              .sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || a.name.localeCompare(b.name))
              .map((p) => (
                <div key={p.id}>
                  <dt>
                    {p.name} <small className="badge">{p.group}</small>
                  </dt>
                  <dd>
                    {p.def}
                    <br />
                    <span className="hint">
                      Examples:{" "}
                      {CONTENT.materials
                        .filter((m) => m.props.includes(p.id))
                        .map((m) => m.name)
                        .join(", ") || "none in the shop"}
                    </span>
                  </dd>
                </div>
              ))}
          </dl>
        )}
      </section>
    </main>
  );
}
