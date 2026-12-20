import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Search,
  ShoppingCart,
  Menu,
  X,
  Sun,
  Moon,
  LogIn,
  LogOut,
  User,
  ArrowRight,
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useV2Store } from "@/stores/v2Store";

interface EditorialNavProps {
  onOpenCart?: () => void;
  searchQuery?: string;
  onSearchChange?: (value: string) => void;
  onSearchSubmit?: (value: string) => void;
}

export function EditorialNav({
  onOpenCart,
  searchQuery,
  onSearchChange,
  onSearchSubmit,
}: EditorialNavProps) {
  const { user, logout, cart, theme, toggleTheme } = useV2Store(
    useShallow((s) => ({
      user: s.user,
      logout: s.logout,
      cart: s.cart,
      theme: s.theme,
      toggleTheme: s.toggleTheme,
    }))
  );
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [localSearch, setLocalSearch] = useState(searchQuery || "");

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const controlledSearch = searchQuery !== undefined ? searchQuery : localSearch;

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = controlledSearch.trim();
    if (onSearchSubmit) {
      onSearchSubmit(trimmed);
      return;
    }
    navigate(
      trimmed
        ? `/customer/dashboard?search=${encodeURIComponent(trimmed)}`
        : "/customer/dashboard"
    );
  };

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur-xs">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        {/* Brand Wordmark */}
        <Link to="/" className="flex flex-col leading-none shrink-0">
          <span className="font-display text-xl sm:text-[1.35rem] font-semibold uppercase tracking-[0.08em] text-foreground">
            Campteen
          </span>
          <span className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground mt-0.5">
            Campus Dining Platform
          </span>
        </Link>

        {/* Desktop Editorial Links (strictly backed features) */}
        <nav
          aria-label="Primary navigation"
          className="hidden lg:flex items-center gap-4 xl:gap-6 text-xs font-medium tracking-wide text-muted-foreground whitespace-nowrap"
        >
          <a
            href="/#outlets"
            onClick={(e) => {
              if (window.location.pathname === "/") {
                e.preventDefault();
                document
                  .getElementById("outlets")
                  ?.scrollIntoView({ behavior: "smooth" });
              }
            }}
            className="whitespace-nowrap hover:text-foreground transition-colors"
          >
            Campus Outlets
          </a>
          <Link
            to="/customer/dashboard"
            className="whitespace-nowrap hover:text-foreground transition-colors"
          >
            Live Menus
          </Link>
          <Link
            to="/customer/dashboard?tab=wallet"
            className="whitespace-nowrap hover:text-foreground transition-colors"
          >
            Wallet Ledger
          </Link>
          <Link
            to="/pickup"
            className="whitespace-nowrap hover:text-foreground transition-colors"
          >
            Pickup Display
          </Link>
          <Link
            to="/login/manager"
            className="whitespace-nowrap hover:text-foreground transition-colors"
          >
            Kitchen Display
          </Link>
        </nav>

        {/* Desktop & Tablet Actions */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <form
            onSubmit={handleSearch}
            className="hidden md:flex items-center border-b border-input focus-within:border-primary pb-0.5 transition-colors"
          >
            <Search className="h-3.5 w-3.5 text-muted-foreground shrink-0" strokeWidth={1.5} />
            <input
              type="search"
              value={controlledSearch}
              onChange={(e) => {
                if (onSearchChange) onSearchChange(e.target.value);
                else setLocalSearch(e.target.value);
              }}
              placeholder="Search dishes..."
              aria-label="Search campus food"
              className="w-28 xl:w-36 bg-transparent px-2 py-1 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
            />
          </form>

          {onOpenCart ? (
            <button
              type="button"
              onClick={onOpenCart}
              aria-label={`Open cart (${cartCount} items)`}
              className="inline-flex h-8 items-center gap-1.5 px-2.5 text-xs font-medium text-foreground hover:text-primary transition-colors"
            >
              <ShoppingCart className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>Cart ({cartCount})</span>
            </button>
          ) : (
            <Link
              to="/customer/dashboard"
              className="inline-flex h-8 items-center gap-1.5 px-2.5 text-xs font-medium text-foreground hover:text-primary transition-colors"
            >
              <ShoppingCart className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span className="hidden sm:inline">Cart ({cartCount})</span>
              <span className="sm:hidden">({cartCount})</span>
            </Link>
          )}

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            className="inline-flex h-8 w-8 items-center justify-center border border-border bg-card text-muted-foreground hover:text-foreground transition-colors"
          >
            {theme === "dark" ? (
              <Sun className="h-3.5 w-3.5" strokeWidth={1.5} />
            ) : (
              <Moon className="h-3.5 w-3.5" strokeWidth={1.5} />
            )}
          </button>

          {user ? (
            <div className="hidden sm:flex items-center gap-2">
              <Link
                to="/customer/dashboard"
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-medium text-primary-foreground hover:opacity-90 transition-opacity"
              >
                <User className="h-3.5 w-3.5" strokeWidth={1.5} />
                <span className="max-w-[96px] truncate">
                  {user.fullName.split(" ")[0]}
                </span>
              </Link>
              <button
                type="button"
                onClick={async () => {
                  await logout();
                  navigate("/");
                }}
                aria-label="Sign out"
                className="inline-flex h-8 w-8 items-center justify-center border border-border bg-card text-muted-foreground hover:text-destructive transition-colors"
              >
                <LogOut className="h-3.5 w-3.5" strokeWidth={1.5} />
              </button>
            </div>
          ) : (
            <Link
              to="/customer/dashboard"
              className="hidden sm:inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground hover:opacity-90 transition-opacity"
            >
              <span>Order Now</span>
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
            </Link>
          )}

          {/* Mobile Menu Toggle */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="Toggle mobile menu"
            className="inline-flex h-8 w-8 items-center justify-center border border-border bg-card text-foreground lg:hidden"
          >
            {mobileMenuOpen ? (
              <X className="h-4 w-4" strokeWidth={1.5} />
            ) : (
              <Menu className="h-4 w-4" strokeWidth={1.5} />
            )}
          </button>
        </div>
      </div>

      {/* Responsive Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="border-t border-border bg-card px-4 py-4 space-y-4 lg:hidden">
          <form
            onSubmit={(e) => {
              handleSearch(e);
              setMobileMenuOpen(false);
            }}
            className="flex items-center gap-2 border border-input bg-background px-3 py-2"
          >
            <Search className="h-4 w-4 text-muted-foreground" strokeWidth={1.5} />
            <input
              type="search"
              value={controlledSearch}
              onChange={(e) => {
                if (onSearchChange) onSearchChange(e.target.value);
                else setLocalSearch(e.target.value);
              }}
              placeholder="Search dishes across canteens..."
              className="w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
            />
          </form>

          <nav className="grid grid-cols-2 gap-2 text-xs font-medium">
            <a
              href="/#outlets"
              onClick={() => setMobileMenuOpen(false)}
              className="border border-border bg-background px-3 py-2.5 text-foreground"
            >
              Campus Outlets
            </a>
            <Link
              to="/customer/dashboard"
              onClick={() => setMobileMenuOpen(false)}
              className="border border-border bg-background px-3 py-2.5 text-foreground"
            >
              Live Menus
            </Link>
            <Link
              to="/customer/dashboard?tab=wallet"
              onClick={() => setMobileMenuOpen(false)}
              className="border border-border bg-background px-3 py-2.5 text-foreground"
            >
              Wallet Ledger
            </Link>
            <Link
              to="/pickup"
              onClick={() => setMobileMenuOpen(false)}
              className="border border-border bg-background px-3 py-2.5 text-foreground"
            >
              Pickup Display
            </Link>
            <Link
              to="/login/manager"
              onClick={() => setMobileMenuOpen(false)}
              className="border border-border bg-background px-3 py-2.5 text-foreground"
            >
              Kitchen Display
            </Link>
            <Link
              to="/login/admin"
              onClick={() => setMobileMenuOpen(false)}
              className="border border-border bg-background px-3 py-2.5 text-foreground"
            >
              Admin Console
            </Link>
            <Link
              to="/about-us"
              onClick={() => setMobileMenuOpen(false)}
              className="border border-border bg-background px-3 py-2.5 text-foreground"
            >
              About Us
            </Link>
            <Link
              to="/customer-care"
              onClick={() => setMobileMenuOpen(false)}
              className="border border-border bg-background px-3 py-2.5 text-foreground"
            >
              Customer Care
            </Link>
            <Link
              to="/privacy-policy"
              onClick={() => setMobileMenuOpen(false)}
              className="border border-border bg-background px-3 py-2.5 text-foreground"
            >
              Privacy Policy
            </Link>
          </nav>

          <div className="flex items-center gap-2 pt-1 border-t border-border">
            {user ? (
              <>
                <Link
                  to="/customer/dashboard"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex-1 inline-flex h-9 items-center justify-center rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground"
                >
                  Open Dashboard ({user.fullName.split(" ")[0]})
                </Link>
                <button
                  type="button"
                  onClick={async () => {
                    await logout();
                    setMobileMenuOpen(false);
                    navigate("/");
                  }}
                  className="h-9 border border-border px-3 text-xs font-medium text-destructive"
                >
                  Sign Out
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/login/customer"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex-1 inline-flex h-9 items-center justify-center gap-1.5 border border-border bg-background text-xs font-medium text-foreground"
                >
                  <LogIn className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Customer Login
                </Link>
                <Link
                  to="/register/customer"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex-1 inline-flex h-9 items-center justify-center rounded-full bg-primary text-xs font-medium text-primary-foreground"
                >
                  Sign Up
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
