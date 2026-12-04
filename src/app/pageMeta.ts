// Each public page's title and description: the tab title in the app, and the static HTML's
// <title>, description and social tags (src/prerender.tsx).
export const PAGE_META: Record<string, { title: string; description: string }> = {
  "/": {
    title: "The Materials Shop: a GCSE D&T materials game",
    description:
      "Run a shop, read each customer's job, pick the right material and say why. A free GCSE Design and Technology materials game for pupils, with classes and live games for teachers.",
  },
  "/pricing": {
    title: "Pricing | The Materials Shop",
    description:
      "Pupils always play free. Teachers start free with one class and live games; £20 a year for 5 classes and pupil history; £100 a year for a school licence.",
  },
  "/pricing/pupils": {
    title: "Pupils: free | The Materials Shop",
    description: "Pupils play every mode, topic and difficulty of the Materials Shop for free, with or without an account, and join their class with a code.",
  },
  "/pricing/teacher-free": {
    title: "Teacher Free | The Materials Shop",
    description: "One class of up to 30 pupils with live games and a game leaderboard, free for as long as you like. No card needed.",
  },
  "/pricing/teacher-paid": {
    title: "Teacher Paid: £20 a year | The Materials Shop",
    description: "Up to 5 classes of 30 pupils, each pupil's history, homework with due dates and a spreadsheet download, for £20 a year.",
  },
  "/pricing/school-licence": {
    title: "School Licence: £100 a year | The Materials Shop",
    description: "20 classes across a school for every teacher, with shared pupil results and an analysis of results by material type, for £100 a year.",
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
    description: "Refunds for the Materials Shop's teacher plan and school licence.",
  },
  "/contact": {
    title: "Contact | The Materials Shop",
    description: "How to reach the Materials Shop about plans, trials, refunds, data or a wrong answer.",
  },
};

export const DEFAULT_TITLE = "The Materials Shop";
