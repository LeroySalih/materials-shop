import { CONTENT } from "../content";

// Placeholder until Phase 2 builds the shop. Shows the content the build loaded.
export function App() {
  const pastPapers = CONTENT.jobs.filter((j) => j.paper).length;
  return (
    <main className="wrap">
      <h1>The Materials Shop</h1>
      <p>The new version is being built. The game arrives in Phase 2.</p>
      <ul>
        {CONTENT.categories.map((c) => (
          <li key={c.id}>
            {c.name} (spec {c.spec}): {CONTENT.materials.filter((m) => m.cat === c.id).length} materials
          </li>
        ))}
      </ul>
      <p className="muted">
        {CONTENT.jobs.length} customer jobs, {pastPapers} based on Paper 1D past papers. Content version{" "}
        {CONTENT.meta.contentVersion}.
      </p>
    </main>
  );
}
