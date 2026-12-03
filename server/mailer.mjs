// Email by SMTP (a Gmail App Password works, as for DINO). Only password-reset emails are sent.
// nodemailer is loaded only when SMTP is set up, so the API and its tests run without it.
//   SMTP_HOST, SMTP_PORT (587; 465 = SSL), SMTP_USER, SMTP_PASSWORD, MAIL_FROM
export function createMailer(env = process.env) {
  const host = env.SMTP_HOST ?? "";
  const user = env.SMTP_USER ?? "";
  const configured = Boolean(host && user && env.SMTP_PASSWORD);
  let transport = null;
  return {
    configured,
    async send({ to, subject, text }) {
      if (!configured) {
        console.log(`[email] not sent (SMTP is not set up): "${subject}" to someone at ${to.split("@")[1]}`);
        return;
      }
      if (!transport) {
        const nodemailer = (await import("nodemailer")).default;
        const port = Number(env.SMTP_PORT || 587);
        transport = nodemailer.createTransport({
          host,
          port,
          secure: port === 465,
          requireTLS: port !== 465,
          auth: { user, pass: String(env.SMTP_PASSWORD).replace(/\s+/g, "") },
          connectionTimeout: 15_000,
          greetingTimeout: 15_000,
          socketTimeout: 20_000,
        });
      }
      await transport.sendMail({ from: env.MAIL_FROM || `The Materials Shop <${user}>`, to, subject, text });
      console.log(`[email] sent "${subject}" to someone at ${to.split("@")[1]}`);
    },
  };
}
