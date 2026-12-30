// A stand-in for Keycloak's discovery document, for scripts/release-test.sh only: the API reads
// it when sign-in starts, so the smoke test can check the redirect without reaching the real
// Keycloak (and without a real client secret). It answers nothing else; no one can sign in.
import { createServer } from "node:http";

const issuer = process.env.ISSUER ?? "http://fake-idp:9000/realms/release-test";
const port = Number(new URL(issuer).port || 80);
const doc = {
  issuer,
  authorization_endpoint: `${issuer}/protocol/openid-connect/auth`,
  token_endpoint: `${issuer}/protocol/openid-connect/token`,
  end_session_endpoint: `${issuer}/protocol/openid-connect/logout`,
  jwks_uri: `${issuer}/protocol/openid-connect/certs`,
};

createServer((req, res) => {
  const path = new URL(req.url ?? "/", issuer).pathname;
  if (path === `${new URL(issuer).pathname}/.well-known/openid-configuration`) {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify(doc));
  }
  // And UMS's sign-in flows (server/flows.mjs): guests and school accounts on, in a country without the notice.
  if (path === "/v1/installation") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ app: "material-shop", country: "SA", show_monitoring_notice: false, flows: { guest: true, school: true } }));
  }
  if (path === "/health") return res.end("ok");
  res.writeHead(404);
  res.end();
}).listen(port, () => console.log(`fake-idp: ${issuer}`));
