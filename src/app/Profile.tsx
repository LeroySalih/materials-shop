// "Your profile" (/profile, docs/PROFILE.md): everything The Materials Shop holds about the person
// looking at it. Three places, each said plainly: their school account (read live from UMS through
// this site's server, never stored here), this site's database (/api/me/data), and this device
// (localStorage). Read-only.
import { Component, isValidElement, useEffect, useId, useState, type ReactNode } from "react";
import { CONTENT } from "../content";
import type { Settings } from "../engine/game";
import type { Auth } from "../auth/useAuth";
import type { ClassMembership } from "../results/classroom";
import { describeSettings, percentOf, type Membership } from "../results/leaderboard";
import { fmtDate } from "../teacher/api";
import type { Teacher } from "../teacher/useTeacher";
import { Link } from "./router";
import type { Saved } from "./storage";

export interface UmsProfile {
  account: { email: string | null; username: string | null; displayName: string | null; locale: string | null; status: string | null } | null;
  person: { id: string | null; givenName: string | null; familyName: string | null; group: string | null } | null;
  groups: { name: string; kind: string | null; current: boolean; schools: string[]; roles: string[] }[];
  classes: { name: string | null; code: string | null; subject: string | null; yearGroup: string | null; academicYear: string | null; role: string | null; school: string | null }[] | null;
}

interface GamePlay {
  startedAt: string;
  updatedAt: string;
  money: number;
  served: number;
  full: number;
  finished: boolean;
}

export interface AppData {
  id: string;
  provider: string;
  teacher: {
    name: string;
    email: string | null;
    createdAt: string;
    trialEndsAt: string;
    lastSeenAt: string | null;
    school: string | null;
    pendingSchoolName: string | null;
    plan: string | null;
    planCheckedAt: string | null;
    linkedToSchoolAccountAt: string | null;
    codes: { code: string; at: string; endsAt: string }[];
    classes: { name: string; code: string; createdAt: string; takingPupils: boolean; pupils: number; homework: number }[];
    games: { code: string; title: string; createdAt: string; live: boolean; className: string | null; players: number }[];
  } | null;
  classes: {
    className: string;
    teacher: string | null;
    nameShown: string;
    joinedAt: string;
    games: (GamePlay & {
      settings: Settings | null;
      completed: boolean;
      liveGame: string | null;
      homework: string | null;
      answers: number;
    })[];
    homework: { title: string; games: number; setAt: string; dueAt: string; done: number }[];
  }[];
  classGames: {
    code: string;
    title: string;
    createdAt: string;
    live: boolean;
    nameShown: string;
    joinedAt: string;
    removedByTeacher: boolean;
    plays: GamePlay[];
  }[];
  signIns: { createdAt: string; lastUsedAt: string }[];
}

async function getJson<T>(path: string, token?: string | null): Promise<T> {
  const res = await fetch(path, {
    credentials: "same-origin",
    cache: "no-store",
    headers: { Accept: "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error ?? `Couldn't load (${res.status}).`);
  return json;
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
const when = (iso: string | null | undefined) => (iso ? `${fmtDate(iso)} ${clock(iso)}` : "—");
const day = (iso: string | null | undefined) => (iso ? fmtDate(iso) : "—");
const yesNo = (b: boolean) => (b ? "Yes" : "No");
/** A game's settings in words; a game saved with settings this version doesn't know shows a dash. */
const settingsText = (st: Settings | null | undefined) => {
  if (!st) return "—";
  try {
    return describeSettings(st);
  } catch {
    return "—";
  }
};
const pct = (money: number, served: number) => {
  const p = percentOf(money, served);
  return p === null ? "—" : `${p}%`;
};
const ROLE_NAMES: Record<string, string> = {
  pupil: "Pupil",
  teacher: "Teacher",
  school_admin: "School admin",
  group_admin: "Group admin",
  guardian: "Parent or carer",
  owner: "Owner",
};
const roleName = (r: string) => ROLE_NAMES[r] ?? r.replace(/_/g, " ");

/** Any value as something React can show: text for anything that isn't already an element (an object is never a child). */
function show(v: unknown): ReactNode {
  if (v === null || v === undefined || v === "") return "—";
  if (isValidElement(v) || typeof v === "string" || typeof v === "number") return v;
  if (typeof v === "boolean") return yesNo(v);
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

/** If one part of the page can't be drawn, say so there instead of blanking the whole site. */
class PartBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: unknown) {
    console.error("Profile: couldn't show this part", e);
  }
  render() {
    return this.state.failed ? (
      <p className="notice" role="alert">
        Something here couldn't be shown. Please tell your teacher or the site's admin.
      </p>
    ) : (
      this.props.children
    );
  }
}

/** A titled box for one place the data is kept. */
function Place({ title, where, children }: { title: string; where: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section className="panel profile" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <p className="hint">{where}</p>
      <PartBoundary>{children}</PartBoundary>
    </section>
  );
}

/** Label / value pairs. Empty values show as a dash, so it is clear nothing is kept. */
function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="facts">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{show(v)}</dd>
        </div>
      ))}
    </dl>
  );
}

function Table({ caption, head, rows, empty }: { caption: string; head: string[]; rows: ReactNode[][]; empty: string }) {
  if (!rows.length) return <p className="hint">{empty}</p>;
  return (
    <div className="tablewrap" tabIndex={0} role="region" aria-label={caption}>
      <table className="pupils">
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j}>{show(c)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SchoolAccount({ profile, error }: { profile: UmsProfile | null; error: string | null }) {
  if (error) return <p className="notice" role="alert">{error}</p>;
  if (!profile) return <p role="status">Loading…</p>;
  const a = profile.account;
  const p = profile.person;
  return (
    <>
      <h3>You</h3>
      <Facts
        rows={[
          ["First name", p?.givenName],
          ["Family name", p?.familyName],
          ["Display name", a?.displayName],
          ["Email", a?.email],
          ["Username", a?.username],
          ["Language", a?.locale],
          ["Account status", a?.status],
          ["Your id", p?.id ? <code>{p.id}</code> : null],
        ]}
      />
      <h3>Schools and groups</h3>
      <Table
        caption="Your schools and groups"
        head={["Group", "Schools", "Your roles", "Signed in to"]}
        rows={profile.groups.map((g) => [g.name || "—", g.schools.join(", ") || "—", g.roles.map(roleName).join(", ") || "—", g.current ? "This one" : ""])}
        empty="You're not in any school or group."
      />
      <h3>Classes</h3>
      {profile.classes === null ? (
        <p className="hint">The school sign-in service didn't list your classes just now. Try again later.</p>
      ) : (
        <Table
          caption="Your classes in your school account"
          head={["Class", "Code", "Subject", "Year", "School", "You are"]}
          rows={profile.classes.map((c) => [
            c.name ?? "—",
            c.code ?? "—",
            c.subject ?? "—",
            [c.yearGroup, c.academicYear].filter(Boolean).join(", ") || "—",
            c.school ?? "—",
            c.role ? roleName(c.role) : "—",
          ])}
          empty="Your school account has no classes in this group."
        />
      )}
    </>
  );
}

function ServerData({ data }: { data: AppData }) {
  const t = data.teacher;
  const nothing = !t && !data.classes.length && !data.classGames.length && !data.signIns.length;
  return (
    <>
      {nothing && <p>Nothing yet. This site keeps nothing about you on its server until you join a class or a class game{data.provider === "ums" ? " or sign in" : ""}.</p>}
      {data.provider === "ums" && (
        <>
          <h3>Sign-ins</h3>
          <p className="hint">
            One row for each browser you're signed in on. The sign-in itself is kept locked (encrypted) and is deleted when you sign out, or after {30} days without use.
          </p>
          <Table caption="Your sign-ins" head={["Signed in", "Last used"]} rows={data.signIns.map((s) => [when(s.createdAt), when(s.lastUsedAt)])} empty="None." />
        </>
      )}

      <h3>Classes you've joined</h3>
      {data.classes.length === 0 ? (
        <p className="hint">You haven't joined a class with this account.</p>
      ) : (
        data.classes.map((c, i) => (
          <div key={i} className="profile-class">
            <h4>{c.className}</h4>
            <Facts
              rows={[
                ["Teacher", c.teacher],
                ["Your name in the class", c.nameShown],
                ["Joined", when(c.joinedAt)],
              ]}
            />
            <Table
              caption={`Your games in ${c.className}`}
              head={["Started", "Game", "Takings", "Customers", "Full sales", "%", "Finished", "Played for", "Answers kept"]}
              rows={c.games.map((g) => [
                when(g.startedAt),
                settingsText(g.settings),
                `£${g.money}`,
                g.served,
                g.full,
                pct(g.money, g.served),
                g.finished ? (g.completed ? "Yes, to the end" : "Yes") : "No",
                g.homework ? `Homework: ${g.homework}` : g.liveGame ? `Live game ${g.liveGame}` : "Practice",
                g.answers,
              ])}
              empty="No games recorded in this class yet."
            />
            {c.homework.length > 0 && (
              <Table
                caption={`Homework in ${c.className}`}
                head={["Homework", "Set", "Due", "Games to finish", "You finished"]}
                rows={c.homework.map((h) => [h.title || "Homework", day(h.setAt), when(h.dueAt), h.games, h.done])}
                empty=""
              />
            )}
          </div>
        ))
      )}
      <p className="hint">
        "Answers kept" counts the answers saved with a game: which customer, which material you chose and the result. Your teacher's school uses them to see which materials a
        class finds hard.
      </p>

      <h3>Class games and leaderboards</h3>
      <Table
        caption="Class games you've joined"
        head={["Game", "Code", "Started", "Your name on the board", "Your best takings", "Games", "Removed by teacher"]}
        rows={data.classGames.map((g) => {
          const best = g.plays.reduce((m, p) => Math.max(m, p.money), 0);
          return [g.title || (g.live ? "Live game" : "Class game"), g.code, when(g.createdAt), g.nameShown, g.plays.length ? `£${best}` : "—", g.plays.length, yesNo(g.removedByTeacher)];
        })}
        empty="You haven't joined a class game with this account. Class games are deleted 30 days after they start."
      />

      {t && (
        <>
          <h3>Your teacher account</h3>
          <Facts
            rows={[
              ["Name", t.name],
              ["Email", t.email],
              ["Started", day(t.createdAt)],
              ["Free trial ends", day(t.trialEndsAt)],
              ["Last seen", when(t.lastSeenAt)],
              ["School", t.school ?? t.pendingSchoolName],
              ["Plan", t.plan],
              ["Plan last checked", when(t.planCheckedAt)],
            ]}
          />
          {t.codes.length > 0 && (
            <Table caption="Codes you've used" head={["Code", "Used", "Ends"]} rows={t.codes.map((c) => [c.code, day(c.at), day(c.endsAt)])} empty="" />
          )}
          <h4>Your classes</h4>
          <Table
            caption="Classes you teach"
            head={["Class", "Join code", "Made", "Pupils", "Homework set", "Taking pupils"]}
            rows={t.classes.map((c) => [c.name, c.code, day(c.createdAt), c.pupils, c.homework, yesNo(c.takingPupils)])}
            empty="No classes."
          />
          <h4>Class games you've run</h4>
          <Table
            caption="Class games you've run"
            head={["Game", "Code", "Class", "Started", "Pupils"]}
            rows={t.games.map((g) => [g.title || (g.live ? "Live game" : "Class game"), g.code, g.className ?? "—", when(g.createdAt), g.players])}
            empty="None in the last 30 days."
          />
          <p className="hint">
            Your pupils' names and games are on each <Link to="/teacher">class page</Link>.
          </p>
        </>
      )}

      <h3>Flagged answers</h3>
      <p className="hint">When you flag an answer, we keep the customer, the material, the reason and your comment, but not your name or anything else that says it was you.</p>
    </>
  );
}

/** What this browser keeps for the game: read straight from its storage. */
function DeviceData({ saved, membership, classroom }: { saved: Saved; membership: Membership | null; classroom: ClassMembership | null }) {
  const count = (key: string) => {
    try {
      const v = JSON.parse(localStorage.getItem(key) ?? "[]");
      return Array.isArray(v) ? v.length : 0;
    } catch {
      return 0;
    }
  };
  const has = (key: string, store: "local" | "session" = "local") => {
    try {
      return (store === "local" ? localStorage : sessionStorage).getItem(key) !== null;
    } catch {
      return false;
    }
  };
  const bests = Object.entries(saved.best).map(([k, v]) => [k === "day" ? "A day in the shop" : `Against the clock, ${k.replace("timed-", "")} min`, `£${v}`]);
  const misses = Object.entries(saved.misses).filter(([, n]) => n > 0);
  const matName = (id: string) => CONTENT.materials.find((m) => m.id === id)?.name ?? id;
  return (
    <>
      <Facts
        rows={[
          ["Game settings", settingsText(saved.settings)],
          ["Best scores", bests.length ? bests.map(([k, v]) => `${k}: ${v}`).join("; ") : null],
          ["Materials to practise", misses.length ? `${misses.length} (customers needing them come more often)` : null],
          ["Class you're in", classroom ? `${classroom.name} (${classroom.teacher}), as ${classroom.pupilName}` : null],
          ["Class game you're in", membership ? `${membership.title || membership.code}, as ${membership.name}` : null],
          ["Results waiting to send", count("materials-shop.pending-results") || null],
          ["Flags waiting to send", count("materials-shop.pending-flags") || null],
          ["Results address set by a teacher", saved.callbackUrl || null],
          ["Teacher email sign-in kept", has("materials-shop.teacher") ? "Yes" : null],
        ]}
      />
      {misses.length > 0 && (
        <details>
          <summary>Materials to practise</summary>
          <ul>
            {misses.map(([id, n]) => (
              <li key={id}>
                {matName(id)}: missed {n} time{n === 1 ? "" : "s"}
              </li>
            ))}
          </ul>
        </details>
      )}
      <h3>Your last {saved.history.length || ""} games here</h3>
      <Table
        caption="Games played on this device"
        head={["Played", "Mode", "Takings", "Customers", "Full", "Part", "Lost"]}
        rows={saved.history.map((g) => [
          when(g.at),
          g.mode === "day" ? "A day in the shop" : `Against the clock${g.minutes ? `, ${g.minutes} min` : ""}`,
          `£${g.money}`,
          g.served,
          g.full,
          g.partial,
          g.lost,
        ])}
        empty="No games on this device yet."
      />
      <p className="hint">
        Only the last 20 games are kept. To clear your scores and the materials to practise, use <i>Reset scores</i> on the <Link to="/play">Play page</Link>. Clearing your browser's
        site data removes all of it.
      </p>
    </>
  );
}

export function Profile({
  auth,
  teacher,
  saved,
  membership,
  classroom,
}: {
  auth: Auth;
  teacher: Teacher;
  saved: Saved;
  membership: Membership | null;
  classroom: ClassMembership | null;
}) {
  const id = useId();
  const ums = auth.provider === "ums";
  const signedIn = Boolean(auth.user);
  const [profile, setProfile] = useState<UmsProfile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [data, setData] = useState<AppData | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);
  const { userToken } = auth;
  const sub = auth.user?.sub ?? null;
  const groupId = auth.user?.groupId ?? null;

  useEffect(() => {
    if (!sub) return;
    let live = true;
    setProfileError(null);
    setDataError(null);
    if (ums) {
      getJson<UmsProfile>("/api/auth/profile")
        .then((p) => live && setProfile(p))
        .catch((e: unknown) => live && setProfileError(e instanceof Error ? e.message : "Couldn't load your school account."));
    }
    (async () => {
      try {
        const token = await userToken();
        const d = await getJson<AppData>("/api/me/data", token);
        if (live) setData(d);
      } catch (e) {
        if (live) setDataError(e instanceof Error ? e.message : "Couldn't load your data.");
      }
    })();
    return () => {
      live = false;
    };
    // userToken changes with the user; sub and groupId say when to load again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sub, groupId, ums]);

  return (
    <main className="wrap">
      <section className="panel" aria-labelledby={id}>
        <h1 id={id}>Your profile</h1>
        <p>
          This page shows everything The Materials Shop keeps about you, and where it is kept. Only you can see this page. See also our <Link to="/privacy">privacy notice</Link>.
        </p>
        {!auth.ready && <p role="status">Loading…</p>}
        {auth.ready && !signedIn && !teacher.me && (
          <p className="notice">
            You're not signed in, so only what this device keeps is shown below.{" "}
            {auth.provider && (
              <button type="button" className="linkbtn" onClick={auth.signIn}>
                Sign in
              </button>
            )}
          </p>
        )}
      </section>

      {signedIn && ums && (
        <Place title="Your school account" where="Kept by your school's sign-in service, in Saudi Arabia. This site asks for it when you open this page and does not keep a copy. Your school can change it.">
          <SchoolAccount profile={profile} error={profileError} />
        </Place>
      )}
      {signedIn && !ums && auth.user && (
        <Place title="Your DINO account" where="Kept by DINO. This site only sees your name, your id and your roles when you sign in.">
          <Facts
            rows={[
              ["Name", auth.user.name],
              ["Your id", <code key="id">{auth.user.sub}</code>],
              ["Roles", auth.user.roles.map(roleName).join(", ")],
            ]}
          />
        </Place>
      )}
      {!signedIn && teacher.me && (
        <Place title="Your teacher account" where="Kept on this site's server.">
          <Facts
            rows={[
              ["Name", teacher.me.name],
              ["Email", teacher.me.email],
              ["Started", day(teacher.me.createdAt)],
              ["School", teacher.me.school?.name ?? null],
            ]}
          />
          <p className="hint">
            Your classes, their pupils and their games are on your <Link to="/teacher">teacher page</Link>.
          </p>
        </Place>
      )}

      {signedIn && (
        <Place title="On this site's server" where="Kept in this site's own database, on our server. Found by your id, so only you (and, for classes, your teacher) can see it.">
          {dataError ? <p className="notice" role="alert">{dataError}</p> : data ? <ServerData data={data} /> : <p role="status">Loading…</p>}
        </Place>
      )}

      <Place title="On this device" where="Kept in this browser only, so the game can remember your settings and scores. It never leaves the device except where it says so above.">
        <DeviceData saved={saved} membership={membership} classroom={classroom} />
      </Place>
    </main>
  );
}
