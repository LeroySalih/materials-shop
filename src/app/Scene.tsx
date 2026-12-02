import { memo } from "react";
import { CONTENT } from "../content";

export type Mood = "neutral" | "happy" | "sad";

function hash(s: string): number {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

const SKINS = ["#f1c8a0", "#d9a273", "#a8744d", "#7a4e33", "#fbd9b8", "#c68a5e"];
const HAIRS = ["#2b1d14", "#6b3f1d", "#c9a24b", "#8a8a8a", "#a33b2a", "#1a1a1a", "#e6d3a3"];
const TOPS = ["#4a7fc1", "#c1504a", "#4aa36a", "#9a59b5", "#e0a100", "#3d8d95", "#d9733f", "#5a6170"];

/** How a customer looks, derived from their name so the same customer always looks the same. */
export function customerLook(name: string) {
  const h = hash(name);
  return {
    skin: SKINS[h % SKINS.length] as string,
    hair: HAIRS[(h >>> 3) % HAIRS.length] as string,
    top: TOPS[(h >>> 6) % TOPS.length] as string,
    style: (h >>> 9) % 4,
    glasses: (h >>> 12) % 4 === 0,
    apron: (h >>> 14) % 5 === 0,
  };
}

export const Customer = memo(function Customer({ name, mood }: { name: string; mood: Mood }) {
  const { skin, hair, top, style, glasses, apron } = customerLook(name);
  const ink = "#3a2418";
  const mouth =
    mood === "happy" ? (
      <path d="M94 122 Q110 140 126 122" fill="none" stroke={ink} strokeWidth="4" strokeLinecap="round" />
    ) : mood === "sad" ? (
      <path d="M96 132 Q110 116 124 132" fill="none" stroke={ink} strokeWidth="4" strokeLinecap="round" />
    ) : (
      <path d="M99 126 L121 126" stroke={ink} strokeWidth="4" strokeLinecap="round" />
    );
  const hairBack = style === 2 ? <path d="M68 96 Q60 150 80 170 L140 170 Q160 150 152 96 Z" fill={hair} /> : null;
  const hairFront =
    style === 0 ? (
      <path d="M72 94 Q72 50 110 50 Q148 50 148 94 Q130 70 110 70 Q90 70 72 94 Z" fill={hair} />
    ) : style === 1 ? (
      <path d="M70 102 Q66 46 110 46 Q154 46 150 102 L142 102 Q140 66 110 66 Q80 66 78 102 Z" fill={hair} />
    ) : style === 2 ? (
      <path d="M70 98 Q70 48 110 48 Q150 48 150 98 Q140 66 110 64 Q80 66 70 98 Z" fill={hair} />
    ) : (
      <circle cx="110" cy="62" r="30" fill={hair} />
    );
  return (
    <g>
      {hairBack}
      <path d="M56 270 Q56 176 110 166 Q164 176 164 270 Z" fill={top} />
      {apron && <path d="M84 190 L136 190 L140 270 L80 270 Z" fill="#f4ecd8" opacity="0.9" />}
      <rect x="99" y="146" width="22" height="24" rx="4" fill={skin} />
      {style === 3 && hairFront}
      <ellipse cx="110" cy="102" rx="38" ry="44" fill={skin} />
      {style !== 3 && hairFront}
      <circle cx="96" cy="100" r="5" fill={ink} />
      <circle cx="124" cy="100" r="5" fill={ink} />
      <circle cx="97.5" cy="98.5" r="1.5" fill="#fff" />
      <circle cx="125.5" cy="98.5" r="1.5" fill="#fff" />
      {glasses && (
        <g fill="none" stroke={ink} strokeWidth="2.5">
          <circle cx="96" cy="100" r="11" />
          <circle cx="124" cy="100" r="11" />
          <path d="M107 100 H113" />
        </g>
      )}
      <ellipse cx="84" cy="114" rx="6" ry="3.5" fill="#e88" opacity="0.35" />
      <ellipse cx="136" cy="114" rx="6" ry="3.5" fill="#e88" opacity="0.35" />
      {mouth}
    </g>
  );
});

// Shelf stock: a swatch for every material, in category order, so the shelves show the real range.
const STOCK = CONTENT.materials.map((m) => m.color);

/** The shop: wall, shelves of stock, window, sign and counter. The customer stands behind the counter. */
export function Scene({ customer, mood, entering }: { customer: string | null; mood: Mood; entering: boolean }) {
  return (
    <svg className="scene-art" viewBox="0 0 880 330" role="img" aria-label={customer ? `${customer} at the shop counter` : "The empty shop counter"}>
      <rect width="880" height="330" fill="var(--wall)" />
      <rect y="0" width="880" height="14" fill="var(--wall-trim)" />
      {/* Window */}
      <g>
        <rect x="36" y="84" width="170" height="104" rx="8" fill="var(--window)" stroke="var(--frame)" strokeWidth="6" />
        <path d="M121 84 V188 M36 136 H206" stroke="var(--frame)" strokeWidth="5" />
        <path d="M48 100 L80 100 M48 110 L68 110" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity="0.6" />
      </g>
      {/* Sign */}
      <g>
        <rect x="22" y="24" width="198" height="42" rx="10" fill="var(--sign)" stroke="var(--frame)" strokeWidth="4" />
        <text x="121" y="52" textAnchor="middle" fontSize="18" fontWeight="800" fill="var(--sign-ink)" fontFamily="system-ui, sans-serif">
          The Materials Shop
        </text>
      </g>
      {/* Shelves with stock */}
      {[0, 1].map((row) => (
        <g key={row}>
          <rect x="640" y={70 + row * 62} width="210" height="8" rx="3" fill="var(--frame)" />
          {STOCK.slice(row * 18, row * 18 + 18).map((c, i) => (
            <rect
              key={i}
              x={646 + (i % 9) * 22.5}
              y={70 + row * 62 - (i < 9 ? 22 : 46)}
              width="18"
              height="22"
              rx="3"
              fill={c}
              stroke="rgba(0,0,0,.25)"
            />
          ))}
        </g>
      ))}
      {/* Customer */}
      <g className={`customer${entering ? " entering" : ""}`} transform="translate(330 -6)">
        {customer && <Customer name={customer} mood={mood} />}
      </g>
      {/* Counter */}
      <rect x="0" y="214" width="880" height="18" fill="var(--counter-top)" />
      <rect x="0" y="230" width="880" height="100" fill="var(--counter)" />
      <path d="M0 262 H880 M0 296 H880" stroke="rgba(0,0,0,.12)" strokeWidth="3" />
      {/* Till */}
      <g>
        <rect x="700" y="170" width="110" height="46" rx="6" fill="var(--till)" stroke="var(--frame)" strokeWidth="3" />
        <rect x="712" y="180" width="54" height="18" rx="3" fill="#bfe8c9" />
        <rect x="776" y="182" width="22" height="26" rx="3" fill="var(--frame)" opacity="0.5" />
      </g>
    </svg>
  );
}
