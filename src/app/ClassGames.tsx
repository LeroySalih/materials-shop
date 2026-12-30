// The board of a class game or a quick class game, made to go on the classroom screen. Its host
// (the class's teacher, or whoever started a quick game, with the host token) starts a live game,
// removes players, stops new games and, for a quick game, ends it, which deletes everything in it.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  describeSettings,
  endQuickGame,
  formatCode,
  getBoard,
  removePlayer,
  setHidden,
  setOpen,
  startLive,
  type Board as BoardData,
  type BoardPlayer,
} from "../results/leaderboard";
import { SortHeader, useSort } from "./sort";
import { timeLimitMs } from "../engine/game";

const REFRESH_MS = 3000;

const BOARD_COLUMNS = {
  rank: (p: BoardPlayer) => p.rank,
  name: (p: BoardPlayer) => p.name,
  best: (p: BoardPlayer) => p.money,
  percent: (p: BoardPlayer) => p.percent,
  total: (p: BoardPlayer) => (p.games ? p.total : null),
  served: (p: BoardPlayer) => p.served,
};
const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

export function Board({ token, code, onBack, backLabel = "Back", onEnded }: { token: () => Promise<string>; code: string; onBack?: () => void; backLabel?: string; onEnded?: () => void }) {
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
      const status = (e as { status?: number }).status;
      // A quick game that has ended is gone: nothing more to show.
      if (status === 404 && onEnded) return onEnded();
      setError(e instanceof Error ? e.message : "Couldn't load the leaderboard.");
    }
  }, [token, code, onEnded]);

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

  const remove = (p: BoardPlayer) => {
    if (window.confirm(`Remove ${p.name} from the game? Their games go too, and they can't send any more.`)) void act((t) => removePlayer(t, code, p.id));
  };
  const end = async () => {
    if (!window.confirm("End the game for everyone? The board, the players and their games are deleted now.")) return;
    setBusy(true);
    try {
      await endQuickGame(await token(), code);
      onEnded?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't end the game.");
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
  const scores = s?.scores === true;
  const ranks = s?.ranks === true;
  const sort = useSort(shown, BOARD_COLUMNS, ranks ? "rank" : "name", "asc");
  const lobby = Boolean(s?.live && !s.startedAt);
  const bestLabel = s?.settings.mode === "day" ? "Best day" : "Best game";

  return (
    <main className="board">
      <header className="board-head">
        <div>
          <h1 ref={heading} tabIndex={-1}>
            {s?.title || (s?.quick ? "Quick game" : "Class game")}
          </h1>
          {s && <p className="hint">{describeSettings(s.settings)}</p>}
          {s?.live && s.startedAt && s.settings.mode === "timed" && <BoardClock startedAt={s.startedAt} limitMs={timeLimitMs(s.settings)} />}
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
            Lobby: {shown.length} player{shown.length === 1 ? "" : "s"} waiting
          </h2>
          {shown.length === 0 ? (
            <p className="board-empty">Waiting for players to join…</p>
          ) : (
            <ul className="lobby-names">
              {shown.map((p) => (
                <li key={p.id}>
                  {p.name}{" "}
                  <button type="button" className="linkbtn" disabled={busy} onClick={() => remove(p)}>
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
          <p className="hint">Everyone in the lobby starts at once with the same customers. Anyone who joins later starts straight away.</p>
        </section>
      )}

      {data && !lobby && (
        <>
          <p className="board-status">
            {s?.live && s.startedAt ? `Live game started at ${time(s.startedAt)}. ` : ""}
            {shown.length} player{shown.length === 1 ? "" : "s"} joined{playing ? `, ${playing} playing now` : ""}.
            {updated && <span className="hint"> Updated {updated.toLocaleTimeString()}.</span>}
            {s && s.open && <span className="hint"> Open for new {s.live ? "players" : "games"} until {time(s.closesAt)}.</span>}
          </p>
          {shown.length === 0 ? (
            <p className="board-empty">Waiting for players to join…</p>
          ) : (
            <div className="tablewrap">
            <table className="ranks">
              <caption className="visually-hidden">Each player's best game. Click a column heading to sort by it.</caption>
              <thead>
                <tr>
                  {ranks && (
                  <SortHeader k="rank" sort={sort} first="asc">
                    #
                  </SortHeader>
                  )}
                  <SortHeader k="name" sort={sort} first="asc">
                    Name
                  </SortHeader>
                  {scores && (
                    <>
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
                    </>
                  )}
                  <th scope="col">
                    <span className="visually-hidden">Status</span>
                  </th>
                  <th scope="col">
                    <span className="visually-hidden">Hide or remove</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {sort.sorted.map((p) => (
                  <tr key={p.id} className={p.rank !== null && p.rank <= 3 ? `top top${p.rank}` : ""}>
                    {ranks && <td>{p.rank ?? "–"}</td>}
                    <th scope="row">{p.name}</th>
                    {scores && (
                      <>
                    <td>{p.money === null ? "–" : `£${p.money}`}</td>
                    <td>{p.percent === null ? "–" : `${p.percent}%`}</td>
                    {!s?.live && <td>{p.games ? `£${p.total}` : "–"}</td>}
                    <td>{p.served ?? "–"}</td>
                      </>
                    )}
                    <td className="status">{p.playing ? "Playing" : p.finished ? "Finished" : p.games ? "" : "Joined"}</td>
                    <td>
                      <button type="button" className="linkbtn" disabled={busy} onClick={() => void act((t) => setHidden(t, code, p.id, true))}>
                        Hide<span className="visually-hidden"> {p.name}</span>
                      </button>{" "}
                      <button type="button" className="linkbtn" disabled={busy} onClick={() => remove(p)}>
                        Remove<span className="visually-hidden"> {p.name}</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
          {scores ? (
            <p className="hint small">% is the takings as a share of the money on offer: £50 for every customer served, so a full day is out of £400.</p>
          ) : (
            <p className="hint small">
              Scores and places are off. {s?.quick ? "Whoever starts a quick game can choose to show them." : "Your school can turn leaderboards on in its school account settings. Scores still show on the class's page."}
            </p>
          )}
        </>
      )}

      <div className="row board-tools">
        {onBack && (
          <button type="button" className="btn ghost" onClick={onBack}>
            {backLabel}
          </button>
        )}
        <button type="button" className="btn ghost" onClick={fullScreen}>
          Full screen
        </button>
        {s && (
          <button type="button" className="btn ghost" disabled={busy} onClick={() => void act((t) => setOpen(t, code, !s.open))}>
            {s.open ? (s.live ? "Stop new players joining" : "Stop new games") : "Reopen for 3 hours"}
          </button>
        )}
        {s?.quick && (
          <button type="button" className="btn danger" disabled={busy} onClick={() => void end()}>
            End the game and delete it
          </button>
        )}
      </div>
      {hidden.length > 0 && (
        <details className="hidden-players">
          <summary>Hidden from the board ({hidden.length})</summary>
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

/** A live game's shared clock on the board: the same time every player sees. */
function BoardClock({ startedAt, limitMs }: { startedAt: string; limitMs: number }) {
  const [now, setNow] = useState(() => Date.now());
  const left = Math.max(0, limitMs - (now - Date.parse(startedAt)));
  useEffect(() => {
    if (left <= 0) return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [left]);
  const sec = Math.ceil(left / 1000);
  const text = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
  return (
    <p className={`board-clock${left <= 30_000 ? " low" : ""}`} role="timer" aria-label={left > 0 ? `Time left ${text}` : "Time's up"}>
      {left > 0 ? <>⏱ {text}</> : "Time's up"}
    </p>
  );
}
