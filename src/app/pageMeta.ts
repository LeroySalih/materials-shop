// Each public page's title and description: the tab title in the app, and the static HTML's
// <title>, description and social tags (src/prerender.tsx).
export const PAGE_META: Record<string, { title: string; description: string }> = {
  "/": {
    title: "The Materials Shop: a GCSE D&T materials game",
    description:
      "Run a shop, read each customer's job, pick the right material and say why. A free GCSE Design and Technology materials game for pupils, with quick class games for anyone and classes for schools.",
  },
  "/pricing": {
    title: "Pricing | The Materials Shop",
    description:
      "Pupils always play free and anyone can host a quick class game. Schools start free with one class per teacher; £100 a year for a school licence.",
  },
  "/pricing/pupils": {
    title: "Pupils and quick games: free | The Materials Shop",
    description: "Pupils play every mode, topic and difficulty for free with no account, and anyone can host a quick class game where nothing about the players is kept.",
  },
  "/pricing/free": {
    title: "School free plan | The Materials Shop",
    description: "For each teacher in a school that has joined: one class of up to 30 pupils with live games and a game leaderboard, free.",
  },
  "/pricing/school-licence": {
    title: "School Licence: £100 a year | The Materials Shop",
    description: "20 classes across a school for every teacher, with pupil history, homework, shared pupil results and results by material type, for £100 a year.",
  },
  "/host": {
    title: "Host a quick class game | The Materials Shop",
    description: "Run a class game with no account: players get made-up names, and everything is deleted when the game ends.",
  },
  "/profile": {
    title: "Your profile | The Materials Shop",
    description: "Everything The Materials Shop keeps about you, and where it is kept.",
  },
  "/terms": {
    title: "Terms of service | The Materials Shop",
    description: "The terms for using the Materials Shop and paying for a plan.",
  },
  "/privacy": {
    title: "Privacy notice | The Materials Shop",
    description: "What the Materials Shop stores about pupils and teachers, why, and for how long.",
  },
  "/refunds": {
    title: "Refund policy | The Materials Shop",
    description: "Refunds for the Materials Shop's school licence.",
  },
  "/contact": {
    title: "Contact | The Materials Shop",
    description: "How to reach the Materials Shop about plans, trials, refunds, data or a wrong answer.",
  },
};

export const DEFAULT_TITLE = "The Materials Shop";
