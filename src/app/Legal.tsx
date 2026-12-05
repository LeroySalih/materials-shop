// The terms of service (/terms), privacy notice (/privacy), refund policy (/refunds) and contact page (/contact). Written
// from what the app does (docs/DATA-RULES.md, UMS-LOGIN.md, SUBSCRIPTIONS.md, CLASSES.md, LEADERBOARD.md,
// FLAGS.md): change them when it changes. The owner's details are in ./legal.ts.
import type { ReactNode } from "react";
import { LEGAL, UMS_LEGAL, VIA_CLOUDFLARE, isPlaceholder, missingLegal, type LegalKey } from "./legal";
import { Link } from "./router";

/** One of the owner's details; still a placeholder, it is highlighted. */
function Fill({ k }: { k: LegalKey }) {
  const v = String(LEGAL[k]);
  if (!isPlaceholder(v)) return k === "email" ? <a href={`mailto:${v}`}>{v}</a> : <>{v}</>;
  return <mark className="todo">{v}</mark>;
}

function LegalPage({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  const draft = missingLegal().length > 0;
  return (
    <main className="wrap legal">
      <article className="panel" aria-labelledby={`${id}-h`}>
        <h1 id={`${id}-h`}>{title}</h1>
        <p className="hint">Last updated {LEGAL.updated}.</p>
        {draft && (
          <p className="notice draft" role="note">
            Draft: some details below are still to be filled in, and these pages have not yet been checked by a lawyer.
          </p>
        )}
        {children}
        <nav className="legal-links" aria-label="Policies">
          <Link to="/terms">Terms of service</Link>
          <Link to="/privacy">Privacy notice</Link>
          <Link to="/refunds">Refund policy</Link>
          <Link to="/contact">Contact</Link>
        </nav>
      </article>
    </main>
  );
}

const Who = () => (
  <>
    The Materials Shop is run by <Fill k="seller" /> ("we", "us"), a sole trader in Saudi Arabia. You can reach us at <Fill k="email" />.
  </>
);

export function Terms() {
  return (
    <LegalPage id="terms" title="Terms of service">
      <p>
        <Who /> These terms apply to everyone who uses the Materials Shop at this website. By using it you agree to them.
      </p>

      <h2>What the Materials Shop is</h2>
      <p>
        A game for learning about materials in design and technology. Players serve customers, choose a material and give a reason. The content is based on
        the Edexcel GCSE Design and Technology specification; the Materials Shop is not made, endorsed or checked by Pearson Edexcel.
      </p>
      <p>
        We work hard to get the content right, but it is a learning aid, not exam advice. If an answer looks wrong, press <i>Flag this answer</i> and we will look
        at it.
      </p>

      <h2>Two ways to use it</h2>
      <ul>
        <li>
          <b>Without an account.</b> Anyone can play, and anyone can host a quick class game. Nothing about the players is kept: players in a quick game get a
          made-up name from the game, and the game, its players and their scores are deleted when it ends.
        </li>
        <li>
          <b>With a school account.</b> Accounts are for schools only. A school joins through our school account service, we check the school, and its
          teachers and pupils then sign in with the accounts the school gives them. There are no accounts for individual teachers or pupils outside a school.
          Classes, pupils' games, homework and results are kept for the school under its agreement with us: the school account service's{" "}
          <a href={UMS_LEGAL.terms} rel="noopener">
            terms
          </a>{" "}
          and{" "}
          <a href={UMS_LEGAL.privacy} rel="noopener">
            privacy notice
          </a>
          , which also cover this site.
        </li>
      </ul>

      <h2>Teachers and schools</h2>
      <ul>
        <li>Keep your sign-in to yourself and tell your school, or us, if you think someone else has used it.</li>
        <li>Your school decides how its pupils' information is used here, and we act on its behalf (see the <Link to="/privacy">privacy notice</Link>).</li>
        <li>Remove pupils you no longer teach, and delete classes you no longer need.</li>
        <li>If your school's agreement with us ends, its classes and results here are deleted.</li>
      </ul>

      <h2>Plans and paying</h2>
      <ul>
        <li>
          <b>Free:</b> playing, quick class games, and, for each teacher in a school that has joined, one class of up to 30 pupils with live class games and their
          leaderboards. The free plan doesn't show each pupil's games and totals (pupil history).
        </li>
        <li>
          <b>School Licence:</b> 20 classes of up to 30 pupils across the school, for every teacher in the school's account, with pupil history, homework, every
          class's results shared between those teachers, and results by material type. The school's admin buys it for the school for the yearly price shown on
          the <Link to="/pricing">pricing page</Link>. It renews each year until cancelled, and the school keeps it until the end of the year it has paid for. A
          school that pays by invoice gets the licence for the period on its invoice.
        </li>
        <li>
          <b>Free trial:</b> a school we have checked can try the School Licence free for 7 days, once. No card or payment details are taken, nothing is charged
          and nothing renews: when the trial ends the school goes back to the free plan unless it buys the licence.
        </li>
      </ul>
      <p>
        Our order process is conducted by our online reseller Paddle.com. Paddle.com is the Merchant of Record for all our orders. Paddle provides all customer
        service inquiries and handles returns. Paddle's own{" "}
        <a href="https://www.paddle.com/legal/checkout-buyer-terms" rel="noopener">
          buyer terms
        </a>{" "}
        also apply to your payment. Prices exclude tax, which is added at checkout.
      </p>
      <p>
        Refunds: see the <Link to="/refunds">refund policy</Link>. If we change the price, the new price applies from the next renewal, and we will show it before
        then.
      </p>

      <h2>When the licence ends</h2>
      <p>
        The school goes back to the free plan. Classes and results are kept while the school's agreement lasts, and pupil history shows again when the school
        renews. Each teacher's first class carries on; the others are paused (no new pupils, games not recorded).
      </p>

      <h2>Using the Materials Shop fairly</h2>
      <p>Don't:</p>
      <ul>
        <li>try to get into accounts, classes or data that aren't yours, or get round the plans' limits;</li>
        <li>send made-up scores, overload the site, or interfere with how it works;</li>
        <li>copy the game or its content to run or sell elsewhere.</li>
      </ul>
      <p>A game's host can remove any player. We may suspend an account that breaks these terms, and will tell the school why where we can.</p>

      <h2>Our content</h2>
      <p>
        The game, its customers, explanations and artwork belong to us or the people who licensed them to us. You may use them in your own teaching and
        learning. A school's classes and its pupils' results are the school's.
      </p>

      <h2>Availability</h2>
      <p>
        We aim to keep the site running, but we can't promise it will always be available or free of mistakes. We may change, add or remove features. If we
        ever close the Materials Shop, we will give schools at least 30 days' notice and refund paid licences for the time left.
      </p>

      <h2>Our responsibility to you</h2>
      <p>
        Nothing in these terms limits any rights you have by law that can't be limited, or our responsibility for death or injury caused by our negligence, or for
        fraud. Otherwise, we are not responsible for losses we could not reasonably have foreseen, or for losses to a business, and our total responsibility to a
        school is limited to what it paid us in the 12 months before the problem.
      </p>

      <h2>Changes to these terms</h2>
      <p>We may update these terms. The date at the top says when they last changed. If a change matters to paying schools, we will tell them before it takes effect.</p>

      <h2>Law</h2>
      <p>
        These terms are governed by <Fill k="law" />. If you live elsewhere, you keep the protections the law where you live gives you.
      </p>

      <h2>Contact</h2>
      <p>
        <Fill k="seller" />, Saudi Arabia. Email <Fill k="email" />.
      </p>
    </LegalPage>
  );
}

export function Privacy() {
  return (
    <LegalPage id="privacy" title="Privacy notice">
      <p>
        <Who /> This notice says what information the Materials Shop keeps, why, where, for how long, and who else sees it. The site has no adverts, no analytics
        and no tracking cookies.
      </p>

      <h2>Two ways to use the site</h2>
      <ul>
        <li>
          <b>Without an account, nothing about you is kept.</b> Playing on your own, or in a quick class game with a made-up name, nothing that identifies you is
          stored on our server or in your browser. The only thing your browser keeps is your game settings (game mode, minutes, topics, difficulty), which say
          nothing about you.
        </li>
        <li>
          <b>With a school account, your school is in charge.</b> Accounts exist only for schools that have joined and that we have checked. The school is in
          charge of its teachers' and pupils' information (the controller) and we handle it on the school's behalf and only as it asks (the processor), under the
          school's agreement: the school account service's{" "}
          <a href={UMS_LEGAL.terms} rel="noopener">
            terms
          </a>{" "}
          and{" "}
          <a href={UMS_LEGAL.privacy} rel="noopener">
            privacy notice
          </a>{" "}
          cover it. Parents with a question about a pupil's information should ask the school first; we will help the school answer.
        </li>
      </ul>

      <h2>Without an account</h2>
      <h3>Playing</h3>
      <p>
        Your scores, your last games and the materials you find hard last only while the page is open. To keep them, you can save them to a file on your own
        device and open it next time; we never see that file.
      </p>
      <h3>Quick class games</h3>
      <p>
        The game gives each player a made-up name, like "red-wood-fox"; nobody types their own. We keep each player's scores in the game (takings, customers
        served, times) so the board works, and the host's key in their own browser tab. <b>When the host ends the game, or 3 hours and 35 minutes after it
        starts, the game, its players and their scores are deleted</b>, within 5 minutes.
      </p>
      <h3>Flagging an answer</h3>
      <p>
        A flag holds the customer, the material picked, the reason picked from a list, how it scored and the time. It holds no name, account or typed text, so it
        doesn't identify anyone. We keep flags to improve the content.
      </p>

      <h2>With a school account</h2>
      <h3>Signing in</h3>
      <p>
        School accounts are run by our school account service (UMS), hosted in Saudi Arabia. When you sign in, we receive your account id, the schools or groups
        you belong to and your role there; the sign-in tokens carry no name or email. We ask the service for a name when it is needed (to show it, or as "Sam T." in
        a class) and keep it in memory for up to an hour. Your sign-in session is kept on our server, encrypted, and your browser holds one cookie for it, which
        ends when the browser closes. Your account's own details (name, email, password) stay with the school account service.
      </p>
      <h3>Classes</h3>
      <p>
        The class and its link to the school's class in the school account service; each pupil's account id; and for each game, its settings, takings, customers
        served, full sales, times, the homework it was for, and each answer (the customer, the material picked, the material type and how it scored). This is
        kept until the teacher removes the pupil or deletes the class, or the school's agreement ends. Teachers on the school's licence can see the results of the
        school's classes. A pupil's place in a class is remembered in their browser tab until it closes.
      </p>
      <h3>Class games</h3>
      <p>
        A teacher's live game for their class shows each pupil as their first name and initial ("Sam T."). The board and its scores are kept for 30 days; the games
        stay in the class's results.
      </p>
      <h3>Teachers</h3>
      <p>
        Your account id, your name as the school account service gives it, when you first and last used the site, and your classes. We keep it while your school's
        agreement lasts.
      </p>
      <h3>Paying</h3>
      <p>
        Paddle takes payments as the seller (Merchant of Record). The school's admin gives card and billing details to Paddle, not to us, and Paddle handles them
        under its{" "}
        <a href="https://www.paddle.com/legal/privacy" rel="noopener">
          privacy notice
        </a>
        . Our school account service sends Paddle only an internal group number; <b>no pupil information goes to Paddle</b>, and this site sends Paddle nothing.
      </p>

      <h2>Logs and backups</h2>
      <p>
        Our web server keeps no record of the pages people visit or of IP addresses. IP addresses are used in memory only, for up to an hour, to limit how often
        anyone can sign in, start or join games, or send flags, and are never written down. The servers' own error messages (no IP addresses, names or tokens)
        are kept for <Fill k="logDays" />. We keep copies of the database as backups (the 14 most recent), on the same server, so the service can be restored after
        a fault.
      </p>

      <h2>Why we use it</h2>
      <ul>
        <li>To run classes and class games and show teachers their pupils' results: because the school asks us to, under its agreement.</li>
        <li>To run quick games: only for as long as the game lasts.</li>
        <li>To keep the site secure and working, and fix wrong answers: because we and our users have a real interest in it.</li>
      </ul>
      <p>We never sell information, use it for advertising, or use pupils' information for anything but their school's use of the game.</p>

      <h2>Where it is kept, and who helps us</h2>
      <ul>
        <li>
          <b>Our server</b>, in <Fill k="serverCountry" />, holds the database.
        </li>
        <li>
          <b>The school account service (UMS)</b>, in Saudi Arabia, for school accounts.
        </li>
        {VIA_CLOUDFLARE && (
          <li>
            <b>Cloudflare</b> carries traffic between your browser and our server for now. Your connection is encrypted to Cloudflare's network, which may be
            outside Saudi Arabia, then sent on to our server. We are moving the site to its own certificate on our server, so that traffic goes straight to us.
          </li>
        )}
        <li>
          <b>Paddle</b>, for payments (see above).
        </li>
      </ul>

      <h2>Cookies and browser storage</h2>
      <p>
        We use only what the site needs to work: one sign-in cookie for school accounts; your game settings in the browser's storage; and, until the tab closes,
        your place in a class or game (and, for a quick game's host, the game's key). Paddle's checkout, which opens only when a school's admin chooses to pay, may
        set its own cookies. There are no analytics or advertising cookies, so we don't ask you to accept any.
      </p>

      <h2>Your rights</h2>
      <p>
        You can ask to see, correct or delete your information, or object to how it is used. Pupils and parents should ask the school, which can do most of this
        itself (a teacher can remove a pupil, and deleting a class deletes its games); we will help. You can also write to us at <Fill k="email" />, or complain
        to the data protection authority: in Saudi Arabia, the Saudi Data and AI Authority (SDAIA), or the authority where you live. Your profile page shows
        everything this site keeps about you.
      </p>

      <h2>Changes</h2>
      <p>We will update this notice when what we do changes. The date at the top says when it last changed.</p>
    </LegalPage>
  );
}

export function Refunds() {
  const days = LEGAL.refundDays;
  return (
    <LegalPage id="refunds" title="Refund policy">
      <p>
        <Who /> Payments for the School Licence are taken by our reseller Paddle (the Merchant of Record), which also handles refunds.
      </p>
      <h2>The School Licence</h2>
      <ul>
        <li>
          <b>Within {days} days</b> of your first payment, or of a yearly renewal, you can ask for a full refund of that payment, for any reason.
        </li>
        <li>
          After {days} days we don't refund the rest of the year, but the school's admin can cancel at any time so the licence doesn't renew. The school keeps
          the licence until the end of the year it paid for.
        </li>
        <li>If we take a payment by mistake, or the service fails and we can't put it right, we refund it whenever you ask.</li>
        <li>This doesn't affect any right to a refund you have by law.</li>
      </ul>
      <h2>How to ask</h2>
      <p>
        Use the link in your Paddle receipt email, or <a href="https://paddle.net">paddle.net</a>, or write to us at <Fill k="email" /> with the
        email address you paid with. Refunds go back to the card or account you paid with; Paddle usually takes up to 10 working days. When a
        payment is refunded, the licence it paid for ends and the school goes back to the free plan; nothing is deleted.
      </p>
      <h2>School licences paid by invoice</h2>
      <p>
        A school licence bought online follows the rules above. A school that pays by invoice can ask for a full refund within {days} days of
        paying; after that, refunds are as agreed on its invoice.
      </p>
      <h2>Free plan and the free trial</h2>
      <p>
        The free plan and the 7-day free trial cost nothing (the trial takes no card and is never charged), so there is nothing to refund. If the school buys the
        licence after a trial, the refund rules above apply to that payment from the day it pays.
      </p>
    </LegalPage>
  );
}

export function Contact() {
  return (
    <LegalPage id="contact" title="Contact">
      <p>
        <Who />
      </p>
      <h2>Write to us</h2>
      <p>
        Email <Fill k="email" /> about anything: a question about the Materials Shop, your school joining, the School Licence or its free
        trial, a school paying by invoice, a refund, your data or your pupils' data, or something in the game that looks wrong.
      </p>
      <h2>Payments and refunds</h2>
      <p>
        Payments are handled by Paddle, our merchant of record. For a receipt, a refund or to cancel, you can also use the link in your
        Paddle receipt email or <a href="https://paddle.net">paddle.net</a>. See the <Link to="/refunds">refund policy</Link>.
      </p>
      <h2>A wrong answer in the game</h2>
      <p>
        Press <i>Flag this answer</i> under the customer's answer in the game: it comes straight to us.
      </p>
    </LegalPage>
  );
}
