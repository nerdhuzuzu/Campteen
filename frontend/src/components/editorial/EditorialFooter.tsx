import { Link } from "react-router-dom";

export function EditorialFooter() {
  return (
    <footer className="border-t border-border bg-surface-secondary">
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8 space-y-6 text-center">
        <div>
          <Link
            to="/"
            className="font-display text-lg font-semibold uppercase tracking-[0.1em] text-foreground"
          >
            CAMPTEEN
          </Link>
          <p className="mt-1 text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
            Centralized Campus Dining &amp; Canteen Operations
          </p>
        </div>

        <nav
          aria-label="Footer navigation"
          className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-muted-foreground"
        >
          <Link to="/customer-care" className="hover:text-foreground transition-colors">
            Customer Care
          </Link>
          <Link to="/about-us" className="hover:text-foreground transition-colors">
            About Us
          </Link>
          <Link to="/privacy-policy" className="hover:text-foreground transition-colors">
            Privacy Policy
          </Link>
        </nav>
      </div>
    </footer>
  );
}
