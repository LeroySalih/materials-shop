// The foot of every page except the game itself: the policies (terms, privacy, refunds), contact and pricing.
import { Link } from "./router";

export function SiteFooter() {
  return (
    <footer className="sitefoot">
      <nav aria-label="Policies">
        <Link to="/pricing">Pricing</Link>
        <Link to="/terms">Terms of service</Link>
        <Link to="/privacy">Privacy</Link>
        <Link to="/refunds">Refunds</Link>
        <Link to="/contact">Contact</Link>
      </nav>
    </footer>
  );
}
