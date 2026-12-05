// A class tied to UMS (school accounts; docs/CLASSES.md, "With school accounts"): its join code,
// link and QR code from UMS, the pupils waiting to be let in, and PIN cards for younger pupils.
// Pupils make their account on UMS's join page; nobody's password is typed here.
import { useId, useMemo, useState } from "react";
import qrcode from "qrcode-generator";
import { fmtDate, letPupilIn, makePinCards, type PinCard, type UmsClassSide } from "./api";
import type { Teacher } from "./useTeacher";

/** A QR code drawn as SVG squares (no HTML from the library). */
function QrCode({ text, label }: { text: string; label: string }) {
  const cells = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    const dark: string[] = [];
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) dark.push(`M${c + 4} ${r + 4}h1v1h-1z`);
    return { n: n + 8, d: dark.join("") };
  }, [text]);
  return (
    <svg className="qr" viewBox={`0 0 ${cells.n} ${cells.n}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={cells.n} height={cells.n} fill="#fff" />
      <path d={cells.d} fill="#000" />
    </svg>
  );
}

/** "Sara Ahmed" or "Sara A" on a line → given and family name. */
export function parsePupilLines(text: string): { givenName: string; familyName: string }[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .map((l) => {
      const [givenName, ...rest] = l.split(" ");
      return { givenName: givenName ?? "", familyName: rest.join(" ") };
    });
}

export function UmsClassPanel({
  teacher,
  classId,
  className,
  side,
  active,
  onChanged,
}: {
  teacher: Teacher;
  classId: string;
  className: string;
  side: UmsClassSide | undefined;
  active: boolean;
  onChanged: () => Promise<void>;
}) {
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [names, setNames] = useState("");
  const [cards, setCards] = useState<PinCard[] | null>(null);
  const [copied, setCopied] = useState(false);

  const decide = async (personId: string, yes: boolean) => {
    setBusy(personId);
    setError(null);
    try {
      await letPupilIn(await teacher.token(), classId, personId, yes);
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work.");
    }
    setBusy(null);
  };

  const makeCards = async () => {
    const pupils = parsePupilLines(names);
    if (!pupils.length) return setError("Type one pupil on each line: first name, then family name or initial.");
    setBusy("cards");
    setError(null);
    try {
      const r = await makePinCards(await teacher.token(), classId, pupils);
      setCards(r.cards);
      setNames("");
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't make the cards.");
    }
    setBusy(null);
  };

  if (!side) return null;
  if (side.error) {
    return (
      <p className="notice" role="alert">
        Couldn't get this class from the school account service: {side.error}
      </p>
    );
  }
  const waiting = side.waiting ?? [];
  return (
    <div className="umsclass">
      {side.joinCode && side.joinUrl ? (
        <div className="joininfo">
          <div>
            <p>
              Join code: <b className="code bigcode">{side.joinCode}</b>
            </p>
            <p className="hint">
              This is your class's code in the school account service. Pupils use it there (or open the link or scan the QR code), then wait for you to let them in
              below. Once in, they find the class here when they sign in: there is no join step in Materials Shop.
            </p>
            <p className="row">
              <span className="code small breakall">{side.joinUrl}</span>
              <button
                type="button"
                className="btn ghost"
                onClick={() => {
                  void navigator.clipboard?.writeText(side.joinUrl ?? "").then(() => setCopied(true));
                }}
              >
                {copied ? "Copied" : "Copy the link"}
              </button>
            </p>
          </div>
          <QrCode text={side.joinUrl} label={`QR code for joining ${className}`} />
        </div>
      ) : (
        <p className="hint">This class has no join code in the school account service. Your school's admin can add one.</p>
      )}

      <h3 id={`${id}-w`}>Waiting to join{waiting.length ? ` (${waiting.length})` : ""}</h3>
      {waiting.length === 0 ? (
        <p className="hint">Nobody is waiting. Pupils who join with the code or link appear here until you let them in.</p>
      ) : (
        <ul className="sessions" aria-labelledby={`${id}-w`}>
          {waiting.map((w) => (
            <li key={w.personId}>
              <span>
                <b>{w.name}</b>
                {w.askedAt && <small className="muted"> asked {fmtDate(w.askedAt)}</small>}
              </span>
              <span className="row">
                <button type="button" className="btn" disabled={busy !== null || !active} onClick={() => void decide(w.personId, true)}>
                  Let in<span className="visually-hidden"> {w.name}</span>
                </button>
                <button type="button" className="btn ghost" disabled={busy !== null} onClick={() => void decide(w.personId, false)}>
                  Turn away<span className="visually-hidden"> {w.name}</span>
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {active && (
        <details className="pincards">
          <summary>PIN cards for younger pupils</summary>
          <p className="hint">
            For pupils without their own account: type one pupil on each line (first name, then family name or initial). Each gets a card with your school's code, a
            pupil ID and a PIN, to sign in with "Sign in with a pupil card". The PINs are shown once, so print the cards straight away.
          </p>
          <label htmlFor={`${id}-names`}>Pupils for PIN cards, one on each line</label>
          <textarea id={`${id}-names`} rows={5} value={names} onChange={(e) => setNames(e.target.value)} placeholder={"Sara A\nOmar Haddad"} />
          <p>
            <button type="button" className="btn" disabled={busy !== null || !names.trim()} onClick={() => void makeCards()}>
              {busy === "cards" ? "Making the cards…" : "Make PIN cards"}
            </button>
          </p>
        </details>
      )}
      {cards && <PinCards cards={cards} className={className} onDone={() => setCards(null)} />}

      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** The cards, once: print them, then they are gone from this page. */
export function PinCards({ cards, className, onDone }: { cards: PinCard[]; className: string; onDone: () => void }) {
  return (
    <section className="printcards" aria-label="PIN cards">
      <p className="notice" role="status">
        These PINs are shown only now. Print the cards before you leave this page.
      </p>
      <ul className="cards">
        {cards.map((c) => (
          <li key={c.username} className="pincard">
            <b>{c.name}</b>
            <small>{className} · Materials Shop</small>
            <dl>
              <dt>School code</dt>
              <dd className="code">{c.schoolCode}</dd>
              <dt>Pupil ID</dt>
              <dd className="code">{c.pupilId}</dd>
              <dt>PIN</dt>
              <dd className="code">{c.pin}</dd>
            </dl>
            <small>Sign in with "Sign in with a pupil card".</small>
          </li>
        ))}
      </ul>
      <p className="row noprint">
        <button type="button" className="btn" onClick={() => window.print()}>
          Print the cards
        </button>
        <button type="button" className="btn ghost" onClick={onDone}>
          Done
        </button>
      </p>
    </section>
  );
}
