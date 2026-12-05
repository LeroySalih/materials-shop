// Each public page's title and description: the tab title in the app, and the static HTML's
// <title>, description and social tags (src/prerender.tsx).
export const PAGE_META: Record<string, { title: string; description: string }> = {
  "/": {
    title: "The Materials Shop: a GCSE D&T materials game",
    description:
      "Run a shop, read each customer's job, pick the right material and say why. A free GCSE Design and Technology materials game for pupils, with quick class games for anyone and classes for schools.",
  },
  "/host": {
    title: "Create a game | The Materials Shop",
    description: "Create a class game as a guest, with no account: players get made-up names, and everything is deleted when the game ends.",
  },
  "/profile": {
    title: "Your profile | The Materials Shop",
    description: "Everything The Materials Shop keeps about you, and where it is kept.",
  },
  "/terms": {
    title: "Terms of service | The Materials Shop",
    description: "The terms for using the Materials Shop.",
  },
  "/privacy": {
    title: "Privacy notice | The Materials Shop",
    description: "What the Materials Shop stores about pupils and teachers, why, and for how long.",
  },
  "/contact": {
    title: "Contact | The Materials Shop",
    description: "How to reach the Materials Shop about your school joining, data or a wrong answer.",
  },
};

export const DEFAULT_TITLE = "The Materials Shop";
