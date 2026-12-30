// The foot of every page except the game itself: the policies (terms, privacy) and contact.
import { umsPages } from "./place";
import { Link } from "./router";

export function SiteFooter() {
  return (
    <footer className="sitefoot">
      <nav aria-label="Policies">
        <Link to="/terms">Terms of service</Link>
        <Link to="/privacy">Privacy</Link>
        <Link to="/contact">Contact</Link>
        {/* UMS's own page, open to anyone (design rule 21). */}
        <a href={umsPages().concern}>Report a concern</a>
        <span className="build" title="When this version of the site was built">
          Version {__BUILD__} UTC
        </span>
      </nav>
    </footer>
  );
}
