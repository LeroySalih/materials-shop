// Teacher screens for the class leaderboard: start a class game, list recent ones, and the board
// itself, which is made to go on the classroom screen.
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { Settings } from "../engine/game";
import {
  describeSettings,
  formatCode,
  getBoard,
  listSessions,
  setHidden,
  setOpen,
  startLive,
  startSession,
  type Board as BoardData,
  type BoardPlayer,
  type ClassSession,
} from "../results/leaderboard";
import { SortHeader, useSort } from "./sort";

const REFRESH_MS = 3000;

const BOARD_COLUMNS = {
  rank: (p: BoardPlayer) => p.rank,
  name: (p: BoardPlayer) => p.name,
  best: (p: BoardPlayer) => p.money,
  percent: (p: BoardPlayer) => p.percent,
  total: (p: BoardPlayer) => (p.games ? p.total : null),
  served: (p: BoardPlayer) => p.served,
};
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

export function ClassGames({ token, settings, onBoard, onBack }: { token: () => Promise<string>; settings: Settings; onBoard: (code: string) => void; onBack: () => void }) {
  const [sessions, setSessions] = useState<ClassSession[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [live, setLive] = useState(true);
  const [starting, setStarting] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();

  const load = useCallback(async () => {
    setError(null);
    try {
      setSessions(await listSessions(await token()));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load your class games.");
    }
  }, [token]);

  useEffect(() => {
    heading.current?.focus();
    void load();
  }, [load]);

  const start = async () => {
    setStarting(true);
    setError(null);
    try {
      const s = await startSession(await token(), settings, title, live);
      onBoard(s.code);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't start a class game.");
      setStarting(false);
    }
  };

  return (
    <main className="wrap">
      <section className="panel" aria-labelledby="cg-h">
        <h2 id="cg-h" ref={heading} tabIndex={-1}>
          Class leaderboard
        </h2>
        <p className="hint">
          Start a class game and put its code on the board. Pupils type the code on the start screen (signed in with DINO, or as
          a guest with a name), and everyone's best takings appear on one leaderboard. A code takes new players for 3 hours, or
          until you stop it. In a live game pupils wait in a lobby, and you start the game for everyone at once.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void start();
          }}
        >
          <fieldset>
            <legend>Start a class game</legend>
            <p>
              Everyone plays: <b>{describeSettings(settings)}</b>
            </p>
            <p className="hint">These are the game settings on the start screen. Change them there first if you want a different game.</p>
            <div className="choices" role="radiogroup" aria-label="How pupils start">
              <label className="choice">
                <input type="radio" name={`${id}-live`} checked={live} onChange={() => setLive(true)} />
                <span>
                  <b>Live game.</b> Pupils join a lobby and you start the game for everyone at once. Everyone gets the same customers
                  and plays one game.
                </span>
              </label>
              <label className="choice">
                <input type="radio" name={`${id}-live`} checked={!live} onChange={() => setLive(false)} />
                <span>
                  <b>Pupils start when they're ready.</b> They can play as many games as they like; the board shows each pupil's best.
                </span>
              </label>
            </div>
            <label className="field" htmlFor={`${id}-title`}>
              Name for this game (optional, pupils see it)
              <input id={`${id}-title`} value={title} maxLength={60} placeholder="For example 10D materials" onChange={(e) => setTitle(e.target.value)} />
            </label>
            <div className="row">
              <button type="submit" className="btn" disabled={starting}>
                {starting ? "Starting…" : live ? "Open the lobby" : "Start and show the leaderboard"}
              </button>
              <button type="button" className="btn ghost" onClick={onBack}>
                Back to the teacher area
              </button>
            </div>
          </fieldset>
        </form>
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}
        <h2>Your class games</h2>
        {sessions === null && !error && <p role="status">Loading…</p>}
        {sessions?.length === 0 && <p>None in the last 30 days.</p>}
        {sessions && sessions.length > 0 && (
          <ul className="sessions">
            {sessions.map((s) => (
              <li key={s.code}>
                <span>
                  <b className="code">{formatCode(s.code)}</b> {s.title && <b>{s.title}</b>}
                  <br />
                  <small>
                    {when(s.createdAt)} · {s.live ? "live game · " : ""}
                    {s.players ?? 0} pupil{s.players === 1 ? "" : "s"} · {!s.open ? "finished" : s.live && !s.startedAt ? "waiting to start" : "open"}
                  </small>
                </span>
                <button type="button" className="btn ghost" onClick={() => onBoard(s.code)}>
                  Show leaderboard<span className="visually-hidden"> for {formatCode(s.code)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

export function Board({ token, code, onBack }: { token: () => Promise<string>; code: string; onBack: () => void }) {
  const [data, setData] = useState<BoardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [updated, setUpdated] = useState<Date | null>(null);
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  const load = useCallback(async () => {
    try {
      setData(await getBoard(await token(), code));
      setUpdated(new Date());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the leaderboard.");
    }
  }, [token, code]);

  useEffect(() => {
    heading.current?.focus();
  }, []);

  // Refresh every few seconds while the board is on screen.
  useEffect(() => {
    void load();
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, REFRESH_MS);
    return () => window.clearInterval(id);
  }, [load]);

  const act = async (fn: (token: string) => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn(await token());
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  };

  const fullScreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  };

  const s = data?.session;
  const shown = useMemo(() => data?.players.filter((p) => !p.hidden) ?? [], [data]);
  const hidden = data?.players.filter((p) => p.hidden) ?? [];
  const playing = shown.filter((p) => p.playing).length;
  const sort = useSort(shown, BOARD_COLUMNS, "rank", "asc");
  const lobby = Boolean(s?.live && !s.startedAt);
  const bestLabel = s?.settings.mode === "day" ? "Best day" : "Best game";

  return (
    <main className="board">
      <header className="board-head">
        <div>
          <h1 ref={heading} tabIndex={-1}>
            {s?.title || "Class leaderboard"}
          </h1>
          {s && <p className="hint">{describeSettings(s.settings)}</p>}
        </div>
        <div className="join" aria-label={`Join code ${formatCode(code)}`}>
          {s?.open !== false ? (
            <>
              <span>
                Go to <b>{window.location.host}/play</b> and type the code
              </span>
              <b className="code big">{formatCode(code)}</b>
            </>
          ) : (
            <span>
              Code <b className="code">{formatCode(code)}</b>: finished, no new games
            </span>
          )}
        </div>
      </header>

      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      {!data && !error && <p role="status">Loading…</p>}

      {data && lobby && (
        <section className="lobby-board" aria-labelledby="lobby-h">
          <h2 id="lobby-h">
            Lobby: {shown.length} pupil{shown.length === 1 ? "" : "s"} waiting
          </h2>
          {shown.length === 0 ? (
            <p className="board-empty">Waiting for pupils to join…</p>
          ) : (
            <ul className="lobby-names">
              {shown.map((p) => (
                <li key={p.id}>
                  {p.name}{" "}
                  <button type="button" className="linkbtn" disabled={busy} onClick={() => void act((t) => setHidden(t, code, p.id, true))}>
                    <span aria-hidden="true">×</span>
                    <span className="visually-hidden">Remove {p.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p>
            <button
              type="button"
              className="btn big"
              disabled={busy || !s?.open || shown.length === 0}
              onClick={() => void act((t) => startLive(t, code))}
            >
              Start the game for everyone
            </button>
          </p>
          <p className="hint">Every pupil in the lobby starts at once with the same customers. Pupils who join later start straight away.</p>
        </section>
      )}

      {data && !lobby && (
        <>
          <p className="board-status">
            {s?.live && s.startedAt ? `Live game started at ${time(s.startedAt)}. ` : ""}
            {shown.length} pupil{shown.length === 1 ? "" : "s"} joined{playing ? `, ${playing} playing now` : ""}.
            {updated && <span className="hint"> Updated {updated.toLocaleTimeString()}.</span>}
            {s && s.open && <span className="hint"> Open for new {s.live ? "pupils" : "games"} until {time(s.closesAt)}.</span>}
          </p>
          {shown.length === 0 ? (
            <p className="board-empty">Waiting for pupils to join…</p>
          ) : (
            <div className="tablewrap">
            <table className="ranks">
              <caption className="visually-hidden">Each pupil's best game. Click a column heading to sort by it.</caption>
              <thead>
                <tr>
                  <SortHeader k="rank" sort={sort} first="asc">
                    #
                  </SortHeader>
                  <SortHeader k="name" sort={sort} first="asc">
                    Name
                  </SortHeader>
                  <SortHeader k="best" sort={sort}>
                    {bestLabel}
                  </SortHeader>
                  <SortHeader k="percent" sort={sort}>
                    %
                  </SortHeader>
                  {!s?.live && (
                    <SortHeader k="total" sort={sort}>
                      Total sales
                    </SortHeader>
                  )}
                  <SortHeader k="served" sort={sort}>
                    Customers
                  </SortHeader>
                  <th scope="col">
                    <span className="visually-hidden">Status</span>
                  </th>
                  <th scope="col">
                    <span className="visually-hidden">Remove</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {sort.sorted.map((p) => (
                  <tr key={p.id} className={p.rank !== null && p.rank <= 3 ? `top top${p.rank}` : ""}>
                    <td>{p.rank ?? "–"}</td>
                    <th scope="row">{p.name}</th>
                    <td>{p.money === null ? "–" : `£${p.money}`}</td>
                    <td>{p.percent === null ? "–" : `${p.percent}%`}</td>
                    {!s?.live && <td>{p.games ? `£${p.total}` : "–"}</td>}
                    <td>{p.served ?? "–"}</td>
                    <td className="status">{p.playing ? "Playing" : p.finished ? "Finished" : p.games ? "" : "Joined"}</td>
                    <td>
                      <button type="button" className="linkbtn" disabled={busy} onClick={() => void act((t) => setHidden(t, code, p.id, true))}>
                        Remove<span className="visually-hidden"> {p.name}</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
          <p className="hint small">% is the takings as a share of the money on offer: £50 for every customer served, so a full day is out of £400.</p>
        </>
      )}

      <div className="row board-tools">
        <button type="button" className="btn ghost" onClick={onBack}>
          Back
        </button>
        <button type="button" className="btn ghost" onClick={fullScreen}>
          Full screen
        </button>
        {s && (
          <button type="button" className="btn ghost" disabled={busy} onClick={() => void act((t) => setOpen(t, code, !s.open))}>
            {s.open ? (s.live ? "Stop new pupils joining" : "Stop new games") : "Reopen for 3 hours"}
          </button>
        )}
      </div>
      {hidden.length > 0 && (
        <details className="hidden-players">
          <summary>Removed from the board ({hidden.length})</summary>
          <ul>
            {hidden.map((p) => (
              <li key={p.id}>
                {p.name}{" "}
                <button type="button" className="linkbtn" disabled={busy} onClick={() => void act((t) => setHidden(t, code, p.id, false))}>
                  Put back<span className="visually-hidden"> {p.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </main>
  );
}
