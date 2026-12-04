// Paddle's checkout (Paddle.js v2), loaded from Paddle only when a teacher presses Subscribe.
// Paddle takes the payment in its own overlay; the licence comes from Paddle's webhook to our API.
import type { BillingConfig } from "./api";

interface PaddleJs {
  Environment: { set: (env: string) => void };
  Initialize: (opts: { token: string; eventCallback?: (e: { name?: string }) => void }) => void;
  Checkout: {
    open: (opts: {
      items: { priceId: string; quantity: number }[];
      customer?: { email: string };
      customData?: Record<string, string>;
      settings?: { displayMode?: string; theme?: string; locale?: string; allowLogout?: boolean; showAddDiscounts?: boolean };
    }) => void;
  };
}

declare global {
  interface Window {
    Paddle?: PaddleJs;
  }
}

const SCRIPT = "https://cdn.paddle.com/paddle/v2/paddle.js";
let loading: Promise<PaddleJs> | null = null;
let onEvent: (name: string) => void = () => {};

function load(cfg: BillingConfig): Promise<PaddleJs> {
  loading ??= new Promise<PaddleJs>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => {
      const P = window.Paddle;
      if (!P) return reject(new Error("Paddle didn't load."));
      if (cfg.environment === "sandbox") P.Environment.set("sandbox");
      P.Initialize({ token: cfg.clientToken, eventCallback: (e) => e.name && onEvent(e.name) });
      resolve(P);
    };
    s.onerror = () => {
      loading = null;
      reject(new Error("Couldn't load Paddle's checkout. Check you're online, and that nothing is blocking paddle.com."));
    };
    document.head.appendChild(s);
  });
  return loading;
}

/**
 * Opens Paddle's checkout. `onDone` runs when the payment completes (Paddle then tells our API,
 * usually within seconds), `onClosed` when the teacher closes it.
 */
export async function openCheckout(
  cfg: BillingConfig,
  opts: { priceId: string; email: string | null; customData: Record<string, string> },
  handlers: { onDone: () => void; onClosed: () => void },
): Promise<void> {
  const P = await load(cfg);
  onEvent = (name) => {
    if (name === "checkout.completed") handlers.onDone();
    if (name === "checkout.closed") handlers.onClosed();
  };
  P.Checkout.open({
    items: [{ priceId: opts.priceId, quantity: 1 }],
    ...(opts.email ? { customer: { email: opts.email } } : {}),
    customData: opts.customData,
    // showAddDiscounts: the teacher can type a Paddle discount code (one made in Paddle with
    // "enabled for checkout"); Paddle checks and applies it. Paid offers live there, not here.
    settings: { displayMode: "overlay", locale: "en", allowLogout: false, showAddDiscounts: true },
  });
}
