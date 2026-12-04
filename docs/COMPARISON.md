# Materials Shop compared with Kahoot and Quizlet: accounts and data

Written 04-12-2026. The Kahoot and Quizlet facts come from their own help, trust and pricing pages,
read on that date (sources at the end). Both change often, so check before quoting a price.
Materials Shop facts come from this repository (`docs/PAGES.md`, `UMS-LOGIN.md`, `CLASSES.md`,
`LEADERBOARD.md`, `DATABASE.md`, `BILLING-DECISIONS.md` and the server code).

## In one paragraph

Materials Shop already covers the core of what Kahoot does in a lesson: a teacher opens a live game,
pupils join without an account, everyone starts together, and a leaderboard goes on the board. It is
stronger than both on where data lives (one school identity service, data kept in KSA, no names or
emails stored, no ads) and on how little a pupil has to give. It is weaker on the things schools buy
Kahoot and Quizlet for at scale: rostering from the school's systems, homework with due dates,
a school admin view across teachers, written retention and deletion rules, and the legal pages
(finished terms and privacy notice, now in draft, and a data processing agreement) a school asks for
before it signs up.

## Side by side

| | Kahoot | Quizlet | Materials Shop |
| --- | --- | --- | --- |
| **Account types** | Teacher, student, parent-made child profiles; EDU admin for a school or district licence | Free account (teacher or learner), Plus, Plus for teachers, Plus Unlimited, Family; group order admin | Pupil, teacher, site admin (`ADMIN_PERSON_IDS`). Under UMS, capacities come from the school (teacher, school admin, pupil, guardian) |
| **Sign-in** | Players: nickname only. Accounts: username and password, Google, Microsoft, Apple, Clever; teacher SSO with Google, Microsoft, Clever, ClassLink | Google, Facebook, email and password | UMS school account through Keycloak (pupils without email use a pupil card: school code, pupil ID, PIN). Legacy mode: DINO, or a teacher email and password |
| **Playing without an account** | Yes: PIN and nickname; student-paced games too | Yes for in-class games; an account to study | Yes: guest play from `/play`, results stay on the device. A guest can join a class or class game by typing a name |
| **Classes and rosters** | Groups (not for under-13s in the US / under-16s elsewhere); Clever rostering for districts; optional teacher rosters | Teacher classes joined by link or code; import from Google Classroom; Classroom add-on (needs Workspace for Education Plus or the Teaching and Learning upgrade) | Teacher classes (up to 30 pupils each by plan), joined once with a 6-character code or link. No import from UMS classes, Google Classroom or a CSV yet. A pupil's place in a class is kept on the device; a signed-in pupil is the same pupil on any device |
| **Live game** | Game PIN, lobby, host starts | Quizlet Live (in-class game) | Live game from the class page: pupils in the class see *Join the live game* (no second code), lobby, teacher starts, same customers for all. Quick class game by code for anyone |
| **Homework** | Assignments by link or PIN with deadlines; email reminders (Bronze and up) | Assign sets in Google Classroom with a due date | Teacher plan and up (04-12-2026): a class is set a game with a due date and a number of games; the class page lists who has done it, done it late, started, not started or is late. No email reminders |
| **Reports** | Per game and combined across games and courses (Gold, One); download on every paid plan; Player ID (first name + initial) on One | Progress, terms students miss, assignment completion in Classroom | Class table sortable by name, games, sales, best day, full sales, last played; each pupil's games; every pupil's games as a CSV download. Live leaderboard with %, best day, total sales |
| **What a pupil gives** | Child players: nickname only, no persistent id. Child accounts: pseudonymised email, for password reset only | Account; under-13s need parental consent even on a school order | Signed-in: UMS person id, name shown as "Sam T.". Guests: a name they type. No emails, no full names, no answers stored. Flags hold no name or id |
| **Retention and deletion** | Teachers archive or delete reports; users delete their account in settings; parents can ask to delete a child's account; school data kept "as long as permitted by our agreements" | Not stated on the pages read | Class games and their boards deleted after 30 days. Classes and their pupils' games kept until the teacher removes the pupil or deletes the class. Idle sign-ins cleared. No self-service account deletion and no written retention rule for classes |
| **Under-13s** | Young student accounts (under 13 US, under 16 elsewhere): no sharing, no groups, no AI tools, no free-text question types; school gives parental consent; aligned with COPPA, FERPA, GDPR | Parental consent for under-13 accounts; "extra protections" | Pupils sign in through the school (UMS), so consent sits with the school. Free-text input is limited to a guest's name (20 characters; the teacher can remove it from a board) and the optional comment on a flag |
| **Where data lives** | EU and Canada by default; transfers under the EU-US Data Privacy Framework or SCCs; DPA on EDU plans | Not stated on the pages read | One SQLite database on Leroy's server; identity in UMS (KSA). Open questions already raised: Cloudflare Tunnel, VPS location, Paddle checkout |
| **School admin controls** | Invite and remove teachers, manage licences, school name and logo, groups, usage reports, invoices, unlock or delete any kahoot in the team | Group order admin invites and revokes users, sees who is upgraded; district installs the Classroom add-on | Site admin makes licence codes and `SCH-` school licence codes. A school admin capacity can see flagged answers. No view of a school's teachers, classes or usage |
| **Pricing** | Go free; Bronze $36/yr, Silver $84, Gold $120, One $228 per teacher (Cyber Week prices to 04-12-2026); participants 50 / 100 / 200 / 800; schools and districts by quote | Plus and Plus for teachers yearly, auto-renew (prices on separate pages); school group orders discounted by count, one year, no auto-renew, PO for 10+ | Pupils free; teacher free for 1 class of 30; £20 a year for up to 5 classes of 30; school licence by quote |

## Where Materials Shop is ahead

- **Less pupil data.** No emails, no full names, no answers kept; boards and classes show "Sam T.".
  Kahoot's young-student rules are a long list of things a child account cannot do; Materials Shop
  never asks for most of that data in the first place.
- **One school identity.** Under UMS a pupil signs in with the account the school already gave them,
  including pupils without email (pupil card). Neither Kahoot nor Quizlet supports UMS, so for
  Leroy's schools this is simpler than Clever or Google.
- **Live games tied to the class.** Pupils already in the class see the live game appear; Kahoot
  needs a new PIN every time.
- **Cheaper for a teacher.** Free for a whole class of 30, against Kahoot's free plan of a handful of
  players; £20 a year for 5 classes against $36 to $228.
- **No ads, no AI tools on pupil data, no third-party sharing.**

## Gaps worth closing

1. **Finish the legal pages and add a data processing agreement.** Draft terms, privacy notice and
   refund policy went in on 04-12-2026 (`docs/LEGAL.md`, `src/app/Legal.tsx`); the owner's details in
   `src/app/legal.ts` are still placeholders. Schools will not sign up without them, and Paddle's
   approval needs them. Missing: a one-page data processing agreement for school licences, which is
   what Kahoot offers on its EDU plans. The privacy notice says classes are kept until the teacher
   deletes them and teacher accounts are deleted on request; update it when 2 and 3 are built.
2. **A written retention rule for class data.** Class games go after 30 days, but classes and every
   pupil's games are kept for ever. Suggest: a class's games are deleted 12 months after its last
   game (or at the end of the school year), with a notice to the teacher first; a paused class
   whose teacher has not signed in for a year goes too.
3. **Delete my account / my data.** A teacher should be able to delete their account and every class
   with it from `/teacher/account`, and a school (or Leroy, for a request from a parent) should be
   able to delete one pupil's data by person id. Today only removing a pupil from a class or
   deleting a class does it.
4. **Classes from UMS.** UMS already knows the school's classes. Making a Materials Shop class from a
   UMS class (`capacityForClass` was left ready for this) would end join codes for signed-in pupils,
   make the class follow the pupil across devices, and stop pupils joining the wrong class. This is
   Materials Shop's answer to Clever and Google Classroom rostering.
5. **Homework with a due date.** A teacher sets "play 3 days at Hard by Friday" for a class; pupils see
   it on `/play`; the class page shows who has done it. Kahoot and Quizlet both sell this.
   **Built 04-12-2026** on the teacher plan and school licence ([HOMEWORK.md](HOMEWORK.md)). Email
   reminders (Kahoot's) are not built.
6. **School admin view.** For a school licence: the school admin sees the school's teachers, their
   classes and usage, and can remove a teacher. Needed before selling school licences seriously.
7. **Guest names.** Optional teacher switch: "Guests get a made-up name" (Kahoot's nickname
   generator), so nothing a child types appears on the board. Small and cheap.
8. **Reports across games.** A per-pupil view over a term (games, % trend, topics missed) and an export
   of it. The CSV already exists; topics missed would need answers stored, which the privacy design
   avoids, so keep this to scores unless Leroy wants it.

## Recommendation

In this order:

1. **Now:** fill in the legal pages' owner details and add a short DPA (1), with the retention rule (2) decided and
   built at the same time, because the notice has to state it. Add account and pupil deletion (3).
   These are small, and schools and Paddle both need them.
2. **Next:** classes from UMS (4). It is the biggest step up for pupils and teachers in Leroy's
   schools and uses work already done.
3. **Then:** homework with a due date (5) and the school admin view (6), before school licences are
   sold beyond Leroy's own school.
4. **Small extras whenever there is time:** generated guest names (7).
5. **Leave for now:** Google Classroom, Microsoft, Clever or CSV roster imports. UMS covers Leroy's
   schools; add one only when a school outside UMS asks for it.

## Sources

Kahoot: [trust centre for teachers](https://trust.kahoot.com/teachers/) ·
[EDU admin guide](https://support.kahoot.com/hc/en-us/articles/28915801960851) ·
[plans and prices](https://kahoot.com/schools/pricing/) ·
[TDSB rostering case study](https://kahoot.com/kahoot-news/one-sync-half-a-million-students-tdsbs-rostering-transformation/) ·
[age-based access](https://support.kahoot.com/hc/articles/115001642328) ·
[personal data collected](https://support.kahoot.com/hc/en-us/articles/360001163988-What-personal-data-does-Kahoot-collect-and-how-is-it-used) ·
[privacy notice](https://trust.kahoot.com/privacy-policy/) ·
[Common Sense privacy report](https://privacy.commonsense.org/privacy-report/kahoot)

Quizlet: [Quizlet for Schools](https://help.quizlet.com/hc/en-au/articles/20678059682957-What-is-Quizlet-for-Schools) ·
[teacher sign-up and classes](https://help.quizlet.com/hc/articles/360040762212) ·
[plans](https://help.quizlet.com/hc/en-us/articles/360041181691) ·
[group orders](https://help.quizlet.com/hc/en-ca/articles/32799554947725-FAQs-about-group-orders) ·
[Google Classroom add-on](https://workspace.google.com/marketplace/app/quizlet/520305074949) ·
[assignments in Google Classroom](https://help.quizlet.com/hc/en-au/articles/45955621176589-Create-Quizlet-assignments-directly-in-Google-Classroom) ·
[linking Google Classroom](https://help.quizlet.com/hc/articles/360030874992) ·
[EdTech Innovation Hub news](https://www.edtechinnovationhub.com/news/quizlet-moves-assignments-and-progress-tracking-inside-google-classroom)
