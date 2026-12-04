// The terms of service (/terms), privacy notice (/privacy), refund policy (/refunds) and contact page (/contact). Written
// from what the app does (docs/UMS-LOGIN.md, SUBSCRIPTIONS.md, CLASSES.md, LEADERBOARD.md,
// FLAGS.md, CALLBACK.md): change them when it changes. The owner's details are in ./legal.ts.
import type { ReactNode } from "react";
import { LEGAL, isPlaceholder, missingLegal, type LegalKey } from "./legal";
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
        <Who /> These terms apply to everyone who uses the Materials Shop at this website: pupils, teachers and schools. By using it you
        agree to them. If you use it for a school, you agree to them for the school too.
      </p>

      <h2>What the Materials Shop is</h2>
      <p>
        A game for learning about materials in design and technology. Pupils serve customers, choose a material and give a reason. Teachers
        can make classes, see their pupils' games and run live class games with a leaderboard. The content is based on the Edexcel GCSE
        Design and Technology specification; the Materials Shop is not made, endorsed or checked by Pearson Edexcel.
      </p>
      <p>
        We work hard to get the content right, but it is a learning aid, not exam advice. If an answer looks wrong, pupils can press{" "}
        <i>Flag this answer</i> and we will look at it.
      </p>

      <h2>Pupils and guests</h2>
      <ul>
        <li>Pupils play free, with or without signing in. Guests do not need an account.</li>
        <li>
          Pupils use the Materials Shop under their school's or parent's supervision. Pupils do not make accounts here: a pupil who signs in
          uses the school account their school gave them.
        </li>
        <li>
          When you type a name to join a class or class game, use your first name and initial, not your full name, and nothing rude. A
          teacher can rename or remove anyone.
        </li>
      </ul>

      <h2>Teachers and schools</h2>
      <ul>
        <li>
          A teacher signs in with their school account, or (where the site offers it) makes their own account with an email address and
          password. Keep your sign-in to yourself and tell us if you think someone else has used it.
        </li>
        <li>
          If you add pupils to a class, you confirm that your school allows you to use the Materials Shop with them. Your school decides how
          its pupils' information is used here, and we act on its behalf (see the <Link to="/privacy">privacy notice</Link>).
        </li>
        <li>Remove pupils you no longer teach, and delete classes you no longer need.</li>
      </ul>

      <h2>Plans and paying</h2>
      <ul>
        <li>
          <b>Free:</b> every teacher can use one class of up to 30 pupils, with live class games and their leaderboards, for as long as they
          like, with no card. The free plan doesn't show each pupil's games and totals (pupil history).
        </li>
        <li>
          <b>Teacher plan:</b> up to 5 classes of up to 30 pupils, with pupil history and homework, for the yearly price shown on the{" "}
          <Link to="/pricing">pricing page</Link>{" "}
          when you subscribe. It renews each year until you cancel. You can cancel at any time with the link in Paddle's receipt email; you keep the plan until
          the end of the year you have paid for.
        </li>
        <li>
          <b>School licence:</b> 20 classes of up to 30 pupils across the school, for every teacher in the school's account, with pupil
          history and homework, every class's results shared between those teachers, and results by material type. The school's admin buys it for the school for the
          yearly price shown on the pricing page, on the same terms as the teacher plan. A school that pays by invoice gets the licence for the period on its invoice.
        </li>
        <li>
          <b>Free trials:</b> the teacher plan and the school licence can each be tried free for 7 days, once: a teacher starts their own
          teacher plan trial, and a school's admin starts the school licence trial for the school. No card or payment details are taken, nothing
          is charged and nothing renews: when the trial ends you go back to the free plan unless you buy the plan.
        </li>
        <li>
          <b>Licence and offer codes</b> we give out grant the teacher plan free for the time stated with the code, counted from when you use
          it. An offer may be limited to a number of teachers (first come, first served) and close on a date; each teacher can use a code once,
          and offers are not for teachers already on a paid plan. When the time ends you go back to the free plan unless you subscribe. Codes
          cannot be exchanged for money.
        </li>
        <li>
          <b>Discount codes</b> for the teacher plan are entered in Paddle's checkout and give the discount, for the period, stated with the
          code. Renewals after that period are at the full price shown on the pricing page.
        </li>
      </ul>
      <p>
        Our order process is conducted by our online reseller Paddle.com. Paddle.com is the Merchant of Record for all our orders. Paddle
        provides all customer service inquiries and handles returns. Paddle's own{" "}
        <a href="https://www.paddle.com/legal/checkout-buyer-terms" rel="noopener">
          buyer terms
        </a>{" "}
        also apply to your payment. Prices exclude tax, which is added at checkout.
      </p>
      <p>
        Refunds: see the <Link to="/refunds">refund policy</Link>. If we change a plan's price, the new price applies from your next renewal,
        and we will show it before then.
      </p>

      <h2>When a plan ends</h2>
      <p>
        You go back to the free plan. Nothing is deleted: every class and every pupil's results are kept, and pupil history shows again when you
        upgrade. Your oldest classes, as many as the free plan allows, carry on; the others are paused (no new pupils, games not recorded) until
        you upgrade again or delete a class.
      </p>

      <h2>Using the Materials Shop fairly</h2>
      <p>Don't:</p>
      <ul>
        <li>try to get into accounts, classes or data that aren't yours, or get round the plans' limits;</li>
        <li>send made-up scores, overload the site, or interfere with how it works;</li>
        <li>type anything offensive, or anyone's personal details, into names, flags or comments;</li>
        <li>copy the game or its content to run or sell elsewhere.</li>
      </ul>
      <p>We may remove names or entries, and suspend a teacher account that breaks these terms. We will tell you why where we can.</p>

      <h2>Our content</h2>
      <p>
        The game, its customers, explanations and artwork belong to us or the people who licensed them to us. You may use them in your own
        teaching and learning. Your classes and your pupils' results are yours or your school's.
      </p>

      <h2>Availability</h2>
      <p>
        We aim to keep the site running, but we can't promise it will always be available or free of mistakes. We may change, add or remove
        features. If we ever close the Materials Shop, we will give teachers at least 30 days' notice and refund paid plans for the time left.
      </p>

      <h2>Our responsibility to you</h2>
      <p>
        Nothing in these terms limits any rights you have by law that can't be limited, or our responsibility for death or injury caused by our
        negligence, or for fraud. Otherwise, we are not responsible for losses we could not reasonably have foreseen, or for losses to a
        business, and our total responsibility to a teacher or school is limited to what they paid us in the 12 months before the problem.
      </p>

      <h2>Changes to these terms</h2>
      <p>
        We may update these terms. The date at the top says when they last changed. If a change matters to paying teachers or schools, we will
        tell them before it takes effect.
      </p>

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
        <Who /> This notice says what information the Materials Shop keeps, why, where, for how long, and who else sees it. We keep as little as
        we can: the game works without an account, and the site has no adverts, no analytics and no tracking cookies.
      </p>

      <h2>Pupils and schools</h2>
      <p>
        Most people who use the Materials Shop are pupils, many of them children. When a school or teacher uses the Materials Shop with pupils,
        the <b>school is in charge of the pupils' information</b> (the controller) and we handle it on the school's behalf and only as it asks
        (the processor). Schools decide whether pupils sign in, and are responsible for telling parents and getting any consent they need.
        Parents with a question about a pupil's information should ask the school first; we will help the school answer.
      </p>
      <p>Pupils never make accounts here, and we never ask a pupil for an email address.</p>

      <h2>What we keep</h2>
      <h3>Playing as a guest</h3>
      <p>
        Nothing about you is stored on our server. Your settings, best scores, the last 20 games and the materials you find hard are kept{" "}
        <b>on your own device</b> (the browser's storage), so the game can give you practice on them. Clearing your browser's data removes them.
      </p>

      <h3>Flagging an answer</h3>
      <p>
        A flag holds the customer, the material and reason picked, how it scored, the time and any comment typed. It holds no name and no account
        id, so it doesn't identify anyone. Please don't type names or personal details in comments. We keep flags to improve the content.
      </p>

      <h3>Class games (the live leaderboard)</h3>
      <p>
        The name shown on the board (typed by a guest, or "Sam T." for a pupil who signed in), the account id of a pupil who signed in, and each
        game's takings, customers served and times. The teacher's account id. <b>Everything is deleted 30 days after the class game starts.</b>
      </p>

      <h3>Classes</h3>
      <p>
        The class name and code; each pupil's name in the class (first name and initial, or what the pupil typed) and, if they signed in, their
        account id; and for each game, its settings, takings, customers served, full sales, times, and each answer (the customer, the material
        picked, the material type and how it scored). No emails or full names. This is kept until the teacher removes the pupil or deletes the
        class. A pupil's place in a class is also remembered on their device until they leave the class. On a school licence, the other teachers
        in the school's licence can see the class's results too.
      </p>

      <h3>Signing in with a school account</h3>
      <p>
        School accounts are run by the school sign-in service (UMS), which is hosted in Saudi Arabia. When you sign in, we receive your account
        id, the schools or groups you belong to and your role there; the sign-in tokens carry no name or email. We ask the service for your name
        when it is needed (to show it, or as "Sam T." in a class) and keep it in memory for up to an hour. Your sign-in session is kept on our
        server, encrypted, and your browser holds one cookie for it, which ends when the browser closes. Your school account's own information
        stays with the sign-in service.
      </p>

      <h3>Teachers</h3>
      <p>
        Your account id or, for a teacher who made their own account, your email address and a scrambled form of your password (we can't read
        it); your name; when you joined and last used the site; your plan and licence codes; and your classes. A teacher's own sign-in on a
        device lasts 60 days from when it was last used. Password reset links work once, for 60 minutes, and are deleted after 7 days. We keep a teacher's account while it is
        in use; ask us and we will delete it.
      </p>

      <h3>Paying</h3>
      <p>
        Paddle takes payments as the seller (Merchant of Record). You give your card and billing details to Paddle, not to us, and Paddle
        handles them under its{" "}
        <a href="https://www.paddle.com/legal/privacy" rel="noopener">
          privacy notice
        </a>
        . Our school account service sends Paddle only an internal group number; <b>no pupil information goes to Paddle</b>, and you type
        your own billing details into Paddle's checkout. Paddle tells our account service the subscription's status, dates and its own
        customer number, which are kept for as long as they are needed for the subscription and our records.
      </p>

      <h3>Results sent to another server</h3>
      <p>
        A school or teacher can set a results address so a finished game's score is sent to their own system. Then that system's owner decides
        how the result is used. A school-account sign-in is never sent to it.
      </p>

      <h3>Server logs and backups</h3>
      <p>
        Like any website, our web server records requests, including IP addresses, to keep the site running and secure; these logs are kept for{" "}
        <Fill k="logDays" />. IP addresses are also used, in memory for an hour, to limit how often anyone can sign in, join or send flags, and a
        password reset request is kept with the IP address it came from for 7 days. We keep
        copies of the database as backups (the 14 most recent), on the same server, so the service can be restored after a fault.
      </p>

      <h2>Why we use it</h2>
      <ul>
        <li>To run the game, classes and class games, and show teachers their pupils' results: for schools, because the school asks us to.</li>
        <li>To run teacher accounts and paid plans: because it is needed for our agreement with the teacher.</li>
        <li>To keep the site secure and working, and fix wrong answers: because we and our users have a real interest in it.</li>
      </ul>
      <p>We never sell information, use it for advertising, or use pupils' information for anything but their school's use of the game.</p>

      <h2>Where it is kept, and who helps us</h2>
      <ul>
        <li>
          <b>Our server</b>, in <Fill k="serverCountry" />, holds the database.
        </li>
        <li>
          <b>Cloudflare</b> carries all traffic between your browser and our server. Your connection is encrypted to Cloudflare's network,
          which may be outside your country, then sent on to our server.
        </li>
        <li>
          <b>The school sign-in service (UMS)</b>, in Saudi Arabia, for school accounts.
        </li>
        <li>
          <b>Paddle</b>, for payments (see above).
        </li>
        <li>
          Where a school still uses them: <b>DINO</b> sign-in, and <b>Google (Gmail)</b> to send password reset emails to teachers with their
          own account.
        </li>
      </ul>
      <p>
        Some of these are outside Saudi Arabia, the UK and the EU. Where information goes to another country, we rely on the safeguards the law
        requires.
      </p>

      <h2>Cookies and device storage</h2>
      <p>
        We use only what the site needs to work: one sign-in cookie for school accounts, and the browser's storage for progress, class places,
        a teacher's own sign-in and anything waiting to be sent while offline. Paddle's checkout, which opens only when a teacher chooses to
        pay, may set its own cookies. There are no analytics or advertising cookies, so we don't ask you to accept any.
      </p>

      <h2>Your rights</h2>
      <p>
        You can ask to see, correct or delete your information, or object to how it is used. Pupils and parents should ask the school, which
        can do most of this itself (a teacher can rename or remove a pupil, and deleting a class deletes its games); we will help. Teachers can
        write to us at <Fill k="email" />. You can also complain to the data protection authority: in Saudi Arabia, the Saudi Data and AI Authority (SDAIA), or the authority where you live.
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
        <Who /> Payments for the teacher plan and the school licence are taken by our reseller Paddle (the Merchant of Record), which also
        handles refunds.
      </p>
      <h2>The teacher plan and the school licence</h2>
      <ul>
        <li>
          <b>Within {days} days</b> of your first payment, or of a yearly renewal, you can ask for a full refund of that payment, for any reason.
        </li>
        <li>
          After {days} days we don't refund the rest of the year, but you can cancel at any time in <i>Your account</i> so the plan doesn't
          renew. You keep the plan until the end of the year you paid for.
        </li>
        <li>If we take a payment by mistake, or the service fails and we can't put it right, we refund it whenever you ask.</li>
        <li>This doesn't affect any right to a refund you have by law.</li>
      </ul>
      <h2>How to ask</h2>
      <p>
        Use the link in your Paddle receipt email, or <a href="https://paddle.net">paddle.net</a>, or write to us at <Fill k="email" /> with the
        email address you paid with. Refunds go back to the card or account you paid with; Paddle usually takes up to 10 working days. When a
        payment is refunded, the plan it paid for ends and your account goes back to the free plan; nothing is deleted.
      </p>
      <h2>School licences paid by invoice</h2>
      <p>
        A school licence bought online follows the rules above. A school that pays by invoice can ask for a full refund within {days} days of
        paying; after that, refunds are as agreed on its invoice.
      </p>
      <h2>Free plan, free trials and licence codes</h2>
      <p>
        The free plan and the 7-day free trials cost nothing (a trial takes no card and is never charged), and licence codes are given free,
        so there is nothing to refund. If you buy a plan after a trial, the refund rules above apply to that payment from the day you pay.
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
        Email <Fill k="email" /> about anything: a question about the Materials Shop, a plan or a free trial, a school paying by
        invoice, a refund, your data or your pupils' data, or something in the game that looks wrong.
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
