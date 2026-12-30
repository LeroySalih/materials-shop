// The terms of service (/terms), privacy notice (/privacy) and contact page (/contact). Written
// from what the app does (docs/DATA-RULES.md, UMS-LOGIN.md, SUBSCRIPTIONS.md, CLASSES.md, LEADERBOARD.md,
// FLAGS.md): change them when it changes. The owner's details are in ./place.ts, by country.
import type { ReactNode } from "react";
import { place, umsPages } from "./place";
import { Link } from "./router";

const Email = () => <a href={`mailto:${place().email}`}>{place().email}</a>;

function LegalPage({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <main className="wrap legal">
      <article className="panel" aria-labelledby={`${id}-h`}>
        <h1 id={`${id}-h`}>{title}</h1>
        <p className="hint">Last updated {place().updated}.</p>
        {children}
        <nav className="legal-links" aria-label="Policies">
          <Link to="/terms">Terms of service</Link>
          <Link to="/privacy">Privacy notice</Link>
          <Link to="/contact">Contact</Link>
        </nav>
      </article>
    </main>
  );
}

const Who = () => (
  <>
    The Materials Shop is run by {place().seller} ("we", "us"), {place().about}. You can reach us at <Email />.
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
          <b>As a guest (without an account).</b> Where guests are let in, anyone can play without an account{place().quickGames ? " and create a quick class game" : ""}. Nothing a guest does in the game is kept.
          {place().quickGames && " Players in a quick game get a made-up name from the game, and the game, its players and their scores are deleted when it ends."}
        </li>
        <li>
          <b>With a school account, where they are open.</b> Accounts are for schools only. A school joins through our school account service, we check the school, and its
          teachers and pupils then sign in with the accounts the school gives them. There are no accounts for individual teachers or pupils outside a school.
          Classes, pupils' games, homework and results are kept for the school under its agreement with us: the school account service's{" "}
          <a href={umsPages().terms} rel="noopener">
            terms
          </a>{" "}
          and{" "}
          <a href={umsPages().privacy} rel="noopener">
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

      <h2>The School Licence</h2>
      <p>
        A school's classes, pupil history, homework and shared results need the School Licence, which the
        school arranges through its school account. Its terms are agreed there, not on this site.
      </p>

      <h2>When the licence ends</h2>
      <p>
        The school's classes are paused: no new pupils, and games are not recorded. Classes and results are kept while the school's agreement lasts, and show
        again when the school renews.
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
        ever close the Materials Shop, we will give schools at least 30 days' notice.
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
        These terms are governed by {place().law}. If you live elsewhere, you keep the protections the law where you live gives you.
      </p>

      <h2>Contact</h2>
      <p>
        {place().seller}, {place().address}. Email <Email />.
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

      <p>
        <a href={umsPages().pupils}>For pupils: what we do with your information</a>
      </p>

      <h2>Two ways to use the site</h2>
      <ul>
        <li>
          <b>As a guest, nothing you do in the game is kept.</b> Playing on your own{place().quickGames ? ", or in a quick class game with a made-up name" : ""}, your
          scores and answers are not saved on our server or in your browser. {place().visitLog} The only thing your browser keeps is your game settings (game mode, minutes, topics, difficulty), which say
          nothing about you.
        </li>
        <li>
          <b>With a school account, your school is in charge.</b> Accounts exist only for schools that have joined and that we have checked. The school is in
          charge of its teachers' and pupils' information (the controller) and we handle it on the school's behalf and only as it asks (the processor), under the
          school's agreement: the school account service's{" "}
          <a href={umsPages().terms} rel="noopener">
            terms
          </a>{" "}
          and{" "}
          <a href={umsPages().privacy} rel="noopener">
            privacy notice
          </a>{" "}
          cover it. Parents with a question about a pupil's information should ask the school first; we will help the school answer.
        </li>
      </ul>

      <h2>Guests (without an account)</h2>
      <h3>Playing</h3>
      <p>
        Your scores, your last games and the materials you find hard last only while the page is open. To keep them, you can save them to a file on your own
        device and open it next time; we never see that file.
      </p>
      {place().quickGames && (
        <>
          <h3>Quick class games</h3>
          <p>
        The game gives each player a made-up name, like "red-wood-fox"; nobody types their own. We keep each player's scores in the game (takings, customers
        served, times) so the board works, and the host's key in their own browser tab. <b>When the host ends the game, or 3 hours and 35 minutes after it
        starts, the game, its players and their scores are deleted</b>, within 5 minutes.
          </p>
        </>
      )}
      <h3>Flagging an answer</h3>
      <p>
        A flag holds the customer, the material picked, the reason picked from a list, how it scored and the time. It holds no name, account or typed text, so it
        doesn't identify anyone. We keep flags to improve the content.
      </p>

      <p>
        If you see a link to Childline before you play or when you sign in, we don't record who opens it.
      </p>

      <h2>With a school account</h2>
      <h3>Signing in</h3>
      <p>
        School accounts are run by our school account service (UMS), hosted in {place().country}. When you sign in, we receive your account id, the schools or groups
        you belong to and your role there; the sign-in tokens carry no name or email. We ask the service for a name when it is needed (to show it, or as "Sam T." in
        a class) and keep it in memory for up to an hour. Your sign-in session is kept on our server, encrypted, and your browser holds one cookie for it, which
        ends when the browser closes, when you sign out, or when you have not used the site for 2 hours. Your account's own details (name, email, password) stay with the school account service.
      </p>
      <h3>Classes</h3>
      <p>
        The class's id in the school account service and its game settings; and for each game, the pupil's account id, its settings, takings, customers served,
        full sales, times, the homework it was for, and each answer (the customer, the material picked, the material type and how it scored). Class names, class
        lists and pupils' names are read from the school account service when a teacher's page needs them, not kept here. This is kept until the teacher takes
        the class out of the Materials Shop, or the account, the class or the school is deleted in the school account service: a pupil's 90 days after they leave
        the school. We check for that every hour. Teachers on the school's licence can see the results of the
        school's classes. A pupil's place in a class is remembered in their browser tab until it closes.
      </p>
      <h3>Class games</h3>
      <p>
        A teacher's live game for their class shows each pupil as their first name and initial ("Sam T."), read from the school account service
        and not kept. The board shows scores or places only if the school has turned leaderboards on in its school account. It is kept for 30 days; the games
        stay in the class's results.
      </p>
      <h3>Teachers</h3>
      <p>
        Your account id, with the class games you run and your classes' game settings and homework. Your name, school and classes are read from the school
        account service when a page needs them, not kept here. We keep the rest while your school's agreement lasts.
      </p>
      <h2>Logs and backups</h2>
      <p>
        {place().uk
          ? "The server's log can note a visit, for example when a request fails: the time, the page, the IP address and the browser. It is there to keep the site secure and working, and its lines are deleted within 30 days. The Materials Shop itself keeps no IP addresses: they are used"
          : "Our web server keeps no record of the pages people visit or of IP addresses. IP addresses are used"} in memory only, for up to an hour, to limit how often
        anyone can sign in, start or join games, or send flags, and are never written down. The servers' own error messages (no IP addresses, names or tokens)
        are kept for {place().logDays}. {place().uk
          ? "We keep backups of the database for 14 days, so the service can be restored after a fault."
          : "We keep copies of the database as backups (the 14 most recent), on the same server, so the service can be restored after a fault."}{" "}
        We keep a list of what was deleted and when (ids and counts, no names) for 6 years.
      </p>

      <h2>Why we use it</h2>
      <ul>
        <li>To run classes and class games and show teachers their pupils' results: because the school asks us to, under its agreement.</li>
        {place().quickGames && <li>To run quick games: only for as long as the game lasts.</li>}
        <li>To keep the site secure and working, and fix wrong answers: because we and our users have a real interest in it.</li>
      </ul>
      <p>We never sell information, use it for advertising, or use pupils' information for anything but their school's use of the game.</p>

      <h2>Where it is kept, and who helps us</h2>
      <ul>
        <li>
          <b>Our server</b>, in {place().country}, holds the database.
        </li>
        <li>
          <b>The school account service (UMS)</b>, in {place().country}, for school accounts.
        </li>
        {place().uk ? (
          <>
            <li>
              <b>Fasthosts</b> runs the machine our server is on, in the UK. Support staff of its parent company, in the EU, may be able to reach it.
            </li>
            <li>
              <b>Amazon Web Services</b>, in London, keeps an encrypted copy of our backups. It does not have the key, so it cannot read them.
            </li>
          </>
        ) : (
          <li>
            <b>Cloudflare</b> carries traffic between your browser and our server for now. Your connection is encrypted to Cloudflare's network, which may be
            outside Saudi Arabia, then sent on to our server. We are moving the site to its own certificate on our server, so that traffic goes straight to us.
          </li>
        )}
      </ul>

      <h2>Cookies and browser storage</h2>
      <p>
        We use only what the site needs to work: one sign-in cookie for school accounts; your game settings in the browser's storage; and, until the tab closes,
        your place in a class or game{place().quickGames ? " (and, for a quick game's host, the game's key)" : ""}. There are no analytics or advertising cookies, so we don't ask you to accept any.
      </p>

      <h2>Your rights</h2>
      <p>
        You can ask to see, correct or delete your information, or object to how it is used. Pupils and parents should ask the school, which can do most of this
        itself (a teacher can remove a pupil, and deleting a class deletes its games); we will help. You can also write to us at <Email />, or complain
        to the data protection authority: {place().uk ? (
          <>
            the Information Commissioner's Office (<a href="https://ico.org.uk/make-a-complaint/">ico.org.uk/make-a-complaint</a>)
          </>
        ) : (
          "in Saudi Arabia, the Saudi Data and AI Authority (SDAIA)"
        )}
        , or the authority where you live. If you complain to us, we tell you within 30 days that we have it, and then the result. Your profile page shows
        everything this site keeps about you.
      </p>

      <h2>Changes</h2>
      <p>We will update this notice when what we do changes. The date at the top says when it last changed.</p>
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
        Email <Email /> about anything: a question about the Materials Shop, your school joining, your data or your pupils' data,
        or something in the game that looks wrong.
      </p>
      <h2>A wrong answer in the game</h2>
      <p>
        Press <i>Flag this answer</i> under the customer's answer in the game: it comes straight to us.
      </p>
    </LegalPage>
  );
}
