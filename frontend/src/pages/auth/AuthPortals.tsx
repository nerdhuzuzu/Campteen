import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  UtensilsCrossed,
  Mail,
  Lock,
  ShieldCheck,
  ChefHat,
  ArrowRight,
  KeyRound,
  CheckCircle2,
  Share2,
  Clock,
  Store,
  CreditCard,
  Ticket,
  ClipboardList,
  AlertCircle,
  Loader2,
  Sun,
  Moon,
  X,
} from "lucide-react";
import toast from "react-hot-toast";
import { apiV2 } from "@/lib/api";
import { useShallow } from "zustand/react/shallow";
import { useV2Store } from "@/stores/v2Store";
import { ShareQrModal } from "@/components/ShareQrModal";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { EDITORIAL_FOOD_ASSETS } from "@/lib/dishImages";

type PortalRoleTab = "customer" | "manager" | "admin";

const PORTAL_HERO_CONFIG: Record<
  PortalRoleTab,
  {
    eyebrow: string;
    badge: string;
    dotClass: string;
    iconBgClass: string;
    icon: ReactNode;
    headline: string;
    subtext: string;
    footerLeft: string;
    footerRight: string;
    highlights: Array<{ code: string; icon: ReactNode; text: string }>;
  }
> = {
  customer: {
    eyebrow: "College dining",
    badge: "Campus Canteen",
    dotClass: "bg-primary",
    iconBgClass: "bg-primary text-primary-foreground",
    icon: <UtensilsCrossed className="h-4 w-4" strokeWidth={1.75} />,
    headline: "Good food on campus, without the counter line.",
    subtext:
      "See today's menu across college canteens, pay online or with cash, and pick up when your ticket number is called.",
    footerLeft: "Daily campus menus",
    footerRight: "Easy counter pickup",
    highlights: [
      {
        code: "01",
        icon: <Store className="h-4 w-4 text-primary" strokeWidth={1.5} />,
        text: "See today's fresh items and kitchen prep times before you walk over",
      },
      {
        code: "02",
        icon: <Ticket className="h-4 w-4 text-primary" strokeWidth={1.5} />,
        text: "Pay via student wallet or cash at the counter and pick up with your ticket number",
      },
      {
        code: "03",
        icon: <CreditCard className="h-4 w-4 text-primary" strokeWidth={1.5} />,
        text: "Keep track of active orders, receipts, and monthly canteen spending in one place",
      },
    ],
  },
  manager: {
    eyebrow: "Outlet operations",
    badge: "Manager console",
    dotClass: "bg-secondary",
    iconBgClass: "bg-secondary text-secondary-foreground",
    icon: <ChefHat className="h-4 w-4" strokeWidth={1.75} />,
    headline: "Kitchen dispatch, live stock, and daily counter flow.",
    subtext:
      "Manage your assigned canteen or cafe from one operational desk—accept orders, call ticket numbers, and update dish stock.",
    footerLeft: "Assigned outlet isolation",
    footerRight: "Socket.IO order sync",
    highlights: [
      {
        code: "01",
        icon: <Clock className="h-4 w-4 text-[#7ca8a8]" strokeWidth={1.5} />,
        text: "Real-time kitchen queue with instant accept, preparing, and ready transitions",
      },
      {
        code: "02",
        icon: <ChefHat className="h-4 w-4 text-[#7ca8a8]" strokeWidth={1.5} />,
        text: "Live menu controls, dish photos, stock quantities, and sold-out toggles",
      },
      {
        code: "03",
        icon: (
          <ClipboardList className="h-4 w-4 text-[#7ca8a8]" strokeWidth={1.5} />
        ),
        text: "Verified daily revenue, payment status breakdown, and CSV sales exports",
      },
    ],
  },
  admin: {
    eyebrow: "Platform governance",
    badge: "Administrator HQ",
    dotClass: "bg-[#efe9de]",
    iconBgClass: "bg-[#2a2724] text-[#efe9de] border border-[#3d3834]",
    icon: <ShieldCheck className="h-4 w-4" strokeWidth={1.75} />,
    headline: "Structured oversight across every campus outlet.",
    subtext:
      "Provision canteens and manager accounts, audit platform transactions, and inspect service health from a single command console.",
    footerLeft: "Environment-provisioned access",
    footerRight: "Role-based audit logs",
    highlights: [
      {
        code: "01",
        icon: (
          <ShieldCheck className="h-4 w-4 text-[#c1b8ac]" strokeWidth={1.5} />
        ),
        text: "Establishment onboarding, suspension controls, and manager role assignments",
      },
      {
        code: "02",
        icon: (
          <CreditCard className="h-4 w-4 text-[#c1b8ac]" strokeWidth={1.5} />
        ),
        text: "Platform-wide payment verification, outlet revenue reports, and customer logs",
      },
      {
        code: "03",
        icon: (
          <ClipboardList className="h-4 w-4 text-[#c1b8ac]" strokeWidth={1.5} />
        ),
        text: "Immutable security audit trail, Gmail SMTP diagnostics, and CSV exports",
      },
    ],
  },
};

function AuthShell({
  title,
  subtitle,
  activeTab,
  showShareButton = false,
  onOpenShare,
  children,
}: {
  roleBadge?: string;
  title: string;
  subtitle: string;
  activeTab: PortalRoleTab;
  showShareButton?: boolean;
  onOpenShare?: () => void;
  children: React.ReactNode;
}) {
  const { theme, toggleTheme } = useV2Store(
    useShallow((s) => ({ theme: s.theme, toggleTheme: s.toggleTheme }))
  );
  const cfg = PORTAL_HERO_CONFIG[activeTab];

  const heroImage =
    activeTab === "manager"
      ? EDITORIAL_FOOD_ASSETS.riceBowl
      : activeTab === "admin"
        ? EDITORIAL_FOOD_ASSETS.chaiCoffee
        : EDITORIAL_FOOD_ASSETS.thali;

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col lg:flex-row">
      {/* Left Forest-Green Editorial Showcase Panel */}
      <aside className="hidden lg:flex lg:w-5/12 xl:w-[46%] flex-col justify-between border-r border-[#245546] bg-[#173E32] p-10 xl:p-12 text-[#F8F7F1]">
        <div className="flex items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center border border-[#F8F7F1]/25 bg-[#F8F7F1]/10 text-[#F8F7F1]">
              {cfg.icon}
            </div>
            <div>
              <span className="font-display text-xl font-semibold uppercase tracking-[0.08em] text-[#F8F7F1]">
                Campteen
              </span>
              <span className="block text-[10px] uppercase tracking-[0.16em] text-[#DCE8D9]">
                {cfg.badge}
              </span>
            </div>
          </Link>

          <span className="inline-flex items-center gap-1.5 border border-[#F8F7F1]/20 bg-[#123228] px-3 py-1 text-[11px] uppercase tracking-wider text-[#DCE8D9]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#D2A447]" />
            {cfg.eyebrow}
          </span>
        </div>

        <div className="my-auto max-w-md space-y-6">
          <div className="flex items-center gap-5">
            <div className="h-24 w-24 shrink-0 overflow-hidden rounded-full border-2 border-[#D2A447]/65 bg-[#F8F7F1] shadow-soft">
              <img
                src={heroImage}
                alt="Fresh Indian campus dining"
                className="h-full w-full object-cover"
              />
            </div>
            <p className="text-[11px] uppercase tracking-[0.18em] text-[#DCE8D9]">
              Elevated dining reimagined for university campuses
            </p>
          </div>

          <div className="space-y-3">
            <h1 className="font-display text-3xl xl:text-4xl font-medium leading-[1.08] tracking-tight text-[#F8F7F1]">
              {cfg.headline}
            </h1>
            <p className="text-sm leading-relaxed text-[#DCE8D9]/85">
              {cfg.subtext}
            </p>
          </div>

          <div className="divide-y divide-[#F8F7F1]/15 border border-[#F8F7F1]/20 bg-[#123228]/70">
            {cfg.highlights.map((item) => (
              <div
                key={item.code}
                className="flex items-start gap-3 px-4 py-3.5"
              >
                <span className="mt-0.5 font-mono text-[11px] tabular-nums text-[#D2A447]">
                  {item.code}
                </span>
                <p className="text-xs leading-relaxed text-[#F8F7F1]/90">
                  {item.text}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-[#F8F7F1]/15 pt-5 text-xs text-[#DCE8D9]/80">
          <span>{cfg.footerLeft}</span>
          <span className="font-mono text-[11px]">{cfg.footerRight}</span>
        </div>
      </aside>

      {/* Right Authentication Form Panel */}
      <div className="flex flex-1 flex-col justify-between p-4 sm:p-8 lg:p-10">
        {/* Top Bar */}
        <header className="flex flex-wrap items-center justify-between gap-2">
          <Link to="/" className="flex items-center gap-2.5 lg:hidden min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center bg-[#173E32] text-[#F8F7F1]">
              {cfg.icon}
            </div>
            <div className="min-w-0">
              <span className="block truncate font-display text-lg font-semibold uppercase tracking-[0.06em] text-foreground">
                Campteen
              </span>
              <span className="block truncate text-[10px] uppercase tracking-wider text-muted-foreground">
                {cfg.badge}
              </span>
            </div>
          </Link>

          <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5 sm:gap-2">
            <Link
              to="/"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors duration-150 ease-unslop hover:border-primary/40"
              title="Browse public campus menus"
            >
              <Store className="h-3.5 w-3.5 text-primary" strokeWidth={1.5} />
              <span>Menus</span>
            </Link>

            {showShareButton && onOpenShare && (
              <button
                type="button"
                onClick={onOpenShare}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors duration-150 ease-unslop hover:border-primary/40"
                title="Share Campteen via QR code"
              >
                <Share2 className="h-3.5 w-3.5 text-primary" strokeWidth={1.5} />
                <span>Share</span>
              </button>
            )}

            <nav
              aria-label="Portal Role Switcher"
              className="inline-flex shrink-0 border border-border bg-card text-xs font-medium"
            >
              <Link
                to="/login/customer"
                className={`px-2.5 py-2 whitespace-nowrap transition-colors duration-150 ease-unslop ${
                  activeTab === "customer"
                    ? "bg-[#173E32] text-[#F8F7F1]"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Customer
              </Link>
              <Link
                to="/login/manager"
                className={`px-2.5 py-2 whitespace-nowrap transition-colors duration-150 ease-unslop border-l border-border ${
                  activeTab === "manager"
                    ? "bg-[#173E32] text-[#F8F7F1]"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Manager
              </Link>
              <Link
                to="/login/admin"
                className={`px-2.5 py-2 whitespace-nowrap transition-colors duration-150 ease-unslop border-l border-border ${
                  activeTab === "admin"
                    ? "bg-[#173E32] text-[#F8F7F1]"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Admin
              </Link>
            </nav>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className="flex h-9 w-9 shrink-0 items-center justify-center border border-border bg-card text-muted-foreground transition-colors duration-150 ease-unslop hover:text-foreground"
            >
              {theme === "dark" ? (
                <Sun className="h-4 w-4" strokeWidth={1.5} />
              ) : (
                <Moon className="h-4 w-4" strokeWidth={1.5} />
              )}
            </button>
          </div>
        </header>

        {/* Main Card Container */}
        <main className="mx-auto my-8 w-full max-w-md">
          <div className="mb-5">
            <div className="mb-1.5 inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.14em] font-medium text-muted-foreground">
              <span className="h-1.5 w-1.5 rounded-full bg-[#D2A447]" />
              <span>{cfg.badge}</span>
            </div>
            <h2 className="font-display text-3xl font-semibold tracking-tight text-foreground">
              {title}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
          </div>

          <div className="border border-border bg-card p-6 sm:p-7 shadow-soft text-card-foreground">
            {children}
          </div>
        </main>

        <footer className="text-center text-xs text-muted-foreground">
          Campteen · Everyday campus dining
        </footer>
      </div>
    </div>
  );
}

// ── 1. Customer Login Page (Email + Password, Forgot Password via Gmail OTP, Share QR Modal) ──
export function CustomerLoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirectTarget = searchParams.get("redirect") || "/customer/dashboard";
  const setSession = useV2Store((s) => s.setSession);
  const cartCount = useV2Store((s) =>
    s.cart.reduce((sum, item) => sum + item.quantity, 0)
  );
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);

  // Password Recovery Modal State
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [resetOtp, setResetOtp] = useState("");
  const [resetNewPassword, setResetNewPassword] = useState("");
  const [resetOtpSent, setResetOtpSent] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await apiV2.post("/auth/customer/login", {
        identifier,
        password,
      });
      setSession(res.data.data.user, res.data.data.token);
      toast.success(
        cartCount > 0
          ? `Welcome back! Your tray (${cartCount} item${cartCount === 1 ? "" : "s"}) is ready for checkout.`
          : "Welcome back to Campteen!"
      );
      navigate(
        redirectTarget === "checkout"
          ? "/customer/dashboard?checkout=1"
          : redirectTarget.startsWith("/")
            ? redirectTarget
            : "/customer/dashboard"
      );
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Customer sign-in failed.";
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleSendResetOtp = async () => {
    if (!resetEmail.trim()) {
      toast.error("Enter your registered Gmail / Email address.");
      return;
    }
    setResetLoading(true);
    setResetError(null);
    try {
      const res = await apiV2.post("/auth/customer/send-otp", {
        channel: "EMAIL",
        target: resetEmail.trim(),
        purpose: "RESET_PASSWORD",
      });
      setResetOtpSent(true);
      toast.success(
        res.data.message || "Password reset code sent to your email."
      );
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Failed to send password reset code.";
      setResetError(msg);
      toast.error(msg);
    } finally {
      setResetLoading(false);
    }
  };

  const handleConfirmResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetLoading(true);
    setResetError(null);
    try {
      const res = await apiV2.post("/auth/customer/reset-password", {
        target: resetEmail.trim(),
        otp: resetOtp.trim(),
        newPassword: resetNewPassword,
      });
      toast.success(res.data.message || "Password reset! You may now sign in.");
      setResetModalOpen(false);
      setIdentifier(resetEmail.trim());
      setResetOtp("");
      setResetNewPassword("");
      setResetOtpSent(false);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Password reset failed.";
      setResetError(msg);
      toast.error(msg);
    } finally {
      setResetLoading(false);
    }
  };

  return (
    <>
      <AuthShell
        activeTab="customer"
        title="Welcome back"
        subtitle="Sign in with your verified email to order from campus canteens."
        showShareButton={true}
        onOpenShare={() => setShareModalOpen(true)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="customer-login-email"
              className="mb-1.5 block text-xs font-medium text-foreground"
            >
              Email address
            </label>
            <div className="relative">
              <Mail
                className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground"
                strokeWidth={1.5}
              />
              <input
                id="customer-login-email"
                type="email"
                autoComplete="email"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="yourname@gmail.com"
                className="h-10 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground transition-colors duration-150 ease-unslop focus:border-primary focus:ring-2 focus:ring-primary/15 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label
                htmlFor="customer-login-password"
                className="block text-xs font-medium text-foreground"
              >
                Password
              </label>
              <button
                type="button"
                onClick={() => {
                  setResetEmail(identifier);
                  setResetError(null);
                  setResetModalOpen(true);
                }}
                className="text-xs font-medium text-primary transition-colors duration-150 ease-unslop hover:underline"
              >
                Forgot password?
              </button>
            </div>
            <PasswordInput
              id="customer-login-password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              leftIcon={
                <Lock
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 z-10 h-4 w-4 text-muted-foreground"
                  strokeWidth={1.5}
                />
              }
              className="h-10 w-full rounded-lg border border-input bg-background pl-9 pr-10 text-sm text-foreground placeholder:text-muted-foreground transition-colors duration-150 ease-unslop focus:border-primary focus:ring-2 focus:ring-primary/15 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-full bg-[#173E32] text-sm font-medium text-[#F8F7F1] transition-opacity duration-150 ease-unslop hover:opacity-90 disabled:opacity-50"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
                Signing in…
              </>
            ) : (
              <>
                Sign in to Campteen
                <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
              </>
            )}
          </button>

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-border" />
            <span className="mx-3 shrink text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              or
            </span>
            <div className="flex-grow border-t border-border" />
          </div>

          <GoogleSignInButton
            onSuccess={() =>
              navigate(
                redirectTarget === "checkout"
                  ? "/customer/dashboard?checkout=1"
                  : redirectTarget.startsWith("/")
                    ? redirectTarget
                    : "/customer/dashboard"
              )
            }
          />

          <div className="flex items-center justify-between border-t border-border pt-4 text-xs text-muted-foreground">
            <span>New to Campteen?</span>
            <Link
              to={
                searchParams.get("redirect")
                  ? `/register/customer?redirect=${encodeURIComponent(
                      searchParams.get("redirect")!
                    )}`
                  : "/register/customer"
              }
              className="font-medium text-primary transition-colors duration-150 ease-unslop hover:underline"
            >
              Create account
            </Link>
          </div>
        </form>
      </AuthShell>

      {/* QR Code exists ONLY inside this modal when triggered by the Share button */}
      <ShareQrModal
        isOpen={shareModalOpen}
        onClose={() => setShareModalOpen(false)}
      />

      {/* Password Recovery via Gmail OTP Modal */}
      {resetModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-password-heading"
        >
          <div className="relative w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-lift space-y-4 text-card-foreground">
            <button
              type="button"
              onClick={() => setResetModalOpen(false)}
              aria-label="Close password reset dialog"
              className="absolute right-4 top-4 rounded-lg p-1.5 text-muted-foreground transition-colors duration-150 ease-unslop hover:bg-muted hover:text-foreground"
            >
              <X className="h-4 w-4" strokeWidth={1.5} />
            </button>

            <div>
              <span className="text-xs font-medium text-primary">
                Email OTP recovery
              </span>
              <h3
                id="reset-password-heading"
                className="mt-0.5 text-lg font-semibold tracking-tight text-foreground"
              >
                Reset customer password
              </h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Receive a 6-digit verification code via email to set a new password.
              </p>
            </div>

            {resetError && (
              <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-[#dc2626] dark:text-[#e5484d]">
                {resetError}
              </div>
            )}

            <form
              onSubmit={handleConfirmResetPassword}
              className="space-y-3 text-xs"
            >
              <div>
                <label className="mb-1.5 block font-medium text-foreground">
                  Registered email address
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="email"
                    autoComplete="email"
                    required
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    placeholder="yourname@gmail.com"
                    className="h-10 w-full shrink-0 sm:w-auto sm:flex-1 rounded-lg border border-input bg-background px-3 text-foreground placeholder:text-muted-foreground transition-colors duration-150 ease-unslop focus:border-primary focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={resetLoading}
                    onClick={handleSendResetOtp}
                    className="h-10 shrink-0 rounded-lg border border-border bg-muted/60 px-3.5 font-medium text-foreground transition-colors duration-150 ease-unslop hover:bg-muted disabled:opacity-50"
                  >
                    {resetOtpSent ? "Resend OTP" : "Send OTP"}
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block font-medium text-foreground">
                  6-digit verification code
                </label>
                <input
                  type="text"
                  required
                  maxLength={6}
                  value={resetOtp}
                  onChange={(e) =>
                    setResetOtp(e.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  placeholder="Enter 6-digit code"
                  className="h-10 w-full rounded-lg border border-input bg-background px-3 font-mono tracking-widest tabular-nums text-foreground placeholder:text-muted-foreground transition-colors duration-150 ease-unslop focus:border-primary focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="customer-reset-password"
                  className="mb-1.5 block font-medium text-foreground"
                >
                  New password (min 8 characters)
                </label>
                <PasswordInput
                  id="customer-reset-password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={resetNewPassword}
                  onChange={(e) => setResetNewPassword(e.target.value)}
                  placeholder="Enter new password"
                  className="h-10 w-full rounded-lg border border-input bg-background pl-3 pr-10 text-foreground placeholder:text-muted-foreground transition-colors duration-150 ease-unslop focus:border-primary focus:ring-2 focus:ring-primary/15 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResetModalOpen(false)}
                  className="h-9 rounded-lg border border-border bg-background px-4 font-medium text-foreground transition-colors duration-150 ease-unslop hover:bg-muted"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resetLoading}
                  className="h-9 rounded-lg bg-primary px-4 font-medium text-primary-foreground transition-opacity duration-150 ease-unslop hover:opacity-90 disabled:opacity-50"
                >
                  {resetLoading ? "Updating…" : "Reset password"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

// ── 2. Customer Registration (Gmail / Email-Only OTP — Mobile SMS Disabled) ──
export function CustomerRegisterPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirectTarget = searchParams.get("redirect") || "/customer/dashboard";
  const setSession = useV2Store((s) => s.setSession);
  const cartCount = useV2Store((s) =>
    s.cart.reduce((sum, item) => sum + item.quantity, 0)
  );

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpVerified, setOtpVerified] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [providerInfo, setProviderInfo] = useState<{
    providerName?: string;
    deliveryStatus?: string;
    expiryMinutes?: number;
  } | null>(null);
  const [deliveryErrorBanner, setDeliveryErrorBanner] = useState<{
    message: string;
    setupGuidance?: string;
  } | null>(null);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = setInterval(() => {
      setCooldownSec((c) => (c > 0 ? c - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSec]);

  const targetEmail = email.trim();

  const handleSendOtp = async () => {
    if (!targetEmail) {
      toast.error("Enter your Gmail / Email address first.");
      return;
    }

    setSendingOtp(true);
    setDeliveryErrorBanner(null);

    try {
      const res = await apiV2.post("/auth/customer/send-otp", {
        channel: "EMAIL",
        target: targetEmail,
        purpose: "SIGNUP",
      });
      const data = res.data.data;
      setOtpSent(true);
      setOtpVerified(false);
      setCooldownSec(Number(data?.resendCooldownSeconds || 30));
      setProviderInfo({
        providerName: data?.providerName,
        deliveryStatus: data?.deliveryStatus,
        expiryMinutes: data?.expiryMinutes || 5,
      });
      toast.success(
        res.data.message || `Verification code sent to ${targetEmail}!`
      );
    } catch (err: unknown) {
      const errData = (
        err as {
          response?: {
            data?: { error?: string; setupGuidance?: string };
          };
        }
      )?.response?.data;
      const msg = errData?.error || "Could not send verification Email OTP.";
      setOtpSent(false);
      setDeliveryErrorBanner({
        message: msg,
        setupGuidance: errData?.setupGuidance,
      });
      toast.error(msg);
    } finally {
      setSendingOtp(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (otp.trim().length !== 6) {
      toast.error("Enter the 6-digit verification code from your email.");
      return;
    }
    setVerifyingOtp(true);
    try {
      await apiV2.post("/auth/customer/verify-otp", {
        target: targetEmail,
        otp: otp.trim(),
        purpose: "SIGNUP",
      });
      setOtpVerified(true);
      toast.success("Email OTP verified! Set your password to complete signup.");
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Invalid OTP code.";
      setOtpVerified(false);
      toast.error(msg);
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirmPassword) {
      toast.error("Passwords do not match.");
      return;
    }
    if (otp.trim().length !== 6) {
      toast.error("Please enter your 6-digit Email OTP verification code.");
      return;
    }
    setLoading(true);
    try {
      const res = await apiV2.post("/auth/customer/register", {
        fullName,
        channel: "EMAIL",
        email: targetEmail,
        otp: otp.trim(),
        password,
        confirmPassword,
      });
      setSession(res.data.data.user, res.data.data.token);
      toast.success(
        cartCount > 0
          ? `Account created! Your tray (${cartCount} item${cartCount === 1 ? "" : "s"}) is preserved for checkout.`
          : "Welcome to Campteen!"
      );
      navigate(
        redirectTarget === "checkout"
          ? "/customer/dashboard?checkout=1"
          : redirectTarget.startsWith("/")
            ? redirectTarget
            : "/customer/dashboard"
      );
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Customer registration failed.";
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      activeTab="customer"
      title="Create your account"
      subtitle="Verify your email address with a 6-digit code to start ordering."
    >
      {/* Active Verification Banner */}
      <div className="mb-5 flex items-center gap-2 rounded-lg border border-primary/25 bg-primary/10 px-3.5 py-2.5 text-xs font-medium text-foreground">
        <Mail className="h-4 w-4 shrink-0 text-primary" strokeWidth={1.5} />
        <span>
          We&apos;ll send a 6-digit verification code to your email address
        </span>
      </div>

      <form onSubmit={handleRegister} className="space-y-4">
        <div>
          <label
            htmlFor="customer-register-name"
            className="mb-1.5 block text-xs font-medium text-foreground"
          >
            Full name
          </label>
          <input
            id="customer-register-name"
            type="text"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Aarav Mehta"
            className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground transition-colors duration-150 ease-unslop focus:border-primary focus:ring-2 focus:ring-primary/15 focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="customer-register-email"
            className="mb-1.5 block text-xs font-medium text-foreground"
          >
            Email address
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id="customer-register-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setOtpVerified(false);
              }}
              placeholder="yourname@gmail.com"
              className="h-10 w-full shrink-0 sm:w-auto sm:flex-1 rounded-lg border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground transition-colors duration-150 ease-unslop focus:border-primary focus:ring-2 focus:ring-primary/15 focus:outline-none"
            />
            <button
              type="button"
              disabled={sendingOtp || cooldownSec > 0}
              onClick={handleSendOtp}
              className="h-10 shrink-0 rounded-lg border border-border bg-muted/60 px-3.5 text-xs font-medium text-foreground transition-colors duration-150 ease-unslop hover:bg-muted disabled:opacity-50"
            >
              {sendingOtp
                ? "Sending…"
                : cooldownSec > 0
                  ? `Resend (${cooldownSec}s)`
                  : otpSent
                    ? "Resend OTP"
                    : "Send OTP"}
            </button>
          </div>
        </div>

        {/* Genuine Provider Delivery Error Banner */}
        {deliveryErrorBanner && (
          <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-foreground space-y-1">
            <div className="flex items-center gap-1.5 font-medium text-[#dc2626] dark:text-[#e5484d]">
              <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.5} />
              <span>Email OTP delivery error</span>
            </div>
            <p className="leading-relaxed text-muted-foreground">
              {deliveryErrorBanner.message}
            </p>
            {deliveryErrorBanner.setupGuidance && (
              <p className="font-mono text-[11px] text-foreground bg-muted rounded px-2 py-1">
                {deliveryErrorBanner.setupGuidance}
              </p>
            )}
          </div>
        )}

        {/* Provider Acceptance Confirmation Banner */}
        {otpSent && providerInfo && !deliveryErrorBanner && (
          <div className="rounded-lg border border-[#16a34a]/30 bg-[#16a34a]/10 px-3 py-2 text-xs text-foreground flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-medium text-[#16a34a] dark:text-[#4cc38a]">
              <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.5} />
              Accepted by {providerInfo.providerName}
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums text-muted-foreground">
              <Clock className="h-3 w-3" strokeWidth={1.5} />{" "}
              {providerInfo.expiryMinutes || 5}m expiry
            </span>
          </div>
        )}

        <div>
          <label
            htmlFor="customer-register-otp"
            className="mb-1.5 block text-xs font-medium text-foreground"
          >
            6-digit email verification code
          </label>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <KeyRound
                className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground"
                strokeWidth={1.5}
              />
              <input
                id="customer-register-otp"
                type="text"
                required
                maxLength={6}
                value={otp}
                onChange={(e) =>
                  setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))
                }
                placeholder="6-digit code"
                className="h-10 w-full rounded-lg border border-input bg-background pl-9 pr-3 font-mono text-sm tracking-widest tabular-nums text-foreground placeholder:text-muted-foreground transition-colors duration-150 ease-unslop focus:border-primary focus:ring-2 focus:ring-primary/15 focus:outline-none"
              />
            </div>
            <button
              type="button"
              disabled={verifyingOtp || otp.trim().length !== 6}
              onClick={handleVerifyOtp}
              className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border px-3.5 text-xs font-medium transition-colors duration-150 ease-unslop ${
                otpVerified
                  ? "border-[#16a34a]/40 bg-[#16a34a]/10 text-[#16a34a] dark:text-[#4cc38a]"
                  : "border-border bg-muted/60 text-foreground hover:bg-muted"
              } disabled:opacity-50`}
            >
              <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} />
              {verifyingOtp
                ? "Checking…"
                : otpVerified
                  ? "Verified"
                  : "Verify"}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="customer-register-password"
              className="mb-1.5 block text-xs font-medium text-foreground"
            >
              Password
            </label>
            <PasswordInput
              id="customer-register-password"
              autoComplete="new-password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Min 8 characters"
              className="h-10 w-full rounded-lg border border-input bg-background pl-3 pr-10 text-sm text-foreground placeholder:text-muted-foreground transition-colors duration-150 ease-unslop focus:border-primary focus:ring-2 focus:ring-primary/15 focus:outline-none"
            />
          </div>
          <div>
            <label
              htmlFor="customer-register-confirm-password"
              className="mb-1.5 block text-xs font-medium text-foreground"
            >
              Confirm password
            </label>
            <PasswordInput
              id="customer-register-confirm-password"
              autoComplete="new-password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Repeat password"
              className="h-10 w-full rounded-lg border border-input bg-background pl-3 pr-10 text-sm text-foreground placeholder:text-muted-foreground transition-colors duration-150 ease-unslop focus:border-primary focus:ring-2 focus:ring-primary/15 focus:outline-none"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-full bg-[#173E32] text-sm font-medium text-[#F8F7F1] transition-opacity duration-150 ease-unslop hover:opacity-90 disabled:opacity-50"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
              Creating account…
            </>
          ) : (
            <>
              Verify & create account
              <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
            </>
          )}
        </button>

        <div className="relative flex items-center py-1">
          <div className="flex-grow border-t border-border" />
          <span className="mx-3 shrink text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            or
          </span>
          <div className="flex-grow border-t border-border" />
        </div>

        <GoogleSignInButton
          onSuccess={() =>
            navigate(
              redirectTarget === "checkout"
                ? "/customer/dashboard?checkout=1"
                : redirectTarget.startsWith("/")
                  ? redirectTarget
                  : "/customer/dashboard"
            )
          }
        />

        <div className="flex items-center justify-between border-t border-border pt-4 text-xs text-muted-foreground">
          <span>Already have an account?</span>
          <Link
            to={
              searchParams.get("redirect")
                ? `/login/customer?redirect=${encodeURIComponent(
                    searchParams.get("redirect")!
                  )}`
                : "/login/customer"
            }
            className="font-medium text-primary transition-colors duration-150 ease-unslop hover:underline"
          >
            Customer sign in
          </Link>
        </div>
      </form>
    </AuthShell>
  );
}

// ── 3. Canteen Manager Login (Teal/Emerald Ops Identity) ────────────────────
export function ManagerLoginPage() {
  const navigate = useNavigate();
  const setSession = useV2Store((s) => s.setSession);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await apiV2.post("/auth/manager/login", {
        identifier,
        password,
      });
      setSession(res.data.data.user, res.data.data.token);
      toast.success(`Signed in to ${res.data.data.user.canteenName}`);
      navigate("/manager/dashboard");
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Manager authentication failed.";
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      activeTab="manager"
      title="Manager sign in"
      subtitle="Sign in with your assigned outlet manager email or mobile number."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="manager-login-identifier"
            className="mb-1.5 block text-xs font-medium text-foreground"
          >
            Manager email or mobile number
          </label>
          <div className="relative">
            <ChefHat
              className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground"
              strokeWidth={1.5}
            />
            <input
              id="manager-login-identifier"
              type="text"
              autoComplete="username"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="manager@establishment.com"
              className="h-10 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground transition-colors duration-150 ease-unslop focus:border-secondary focus:ring-2 focus:ring-secondary/15 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="manager-login-password"
            className="mb-1.5 block text-xs font-medium text-foreground"
          >
            Password
          </label>
          <PasswordInput
            id="manager-login-password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter password"
            leftIcon={
              <Lock
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 z-10 h-4 w-4 text-muted-foreground"
                strokeWidth={1.5}
              />
            }
            className="h-10 w-full rounded-lg border border-input bg-background pl-9 pr-10 text-sm text-foreground placeholder:text-muted-foreground transition-colors duration-150 ease-unslop focus:border-secondary focus:ring-2 focus:ring-secondary/15 focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-full bg-[#173E32] text-sm font-medium text-[#F8F7F1] transition-opacity duration-150 ease-unslop hover:opacity-90 disabled:opacity-50"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
              Opening console…
            </>
          ) : (
            <>
              Open outlet console
              <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
            </>
          )}
        </button>

        <div className="border-t border-border pt-3.5 text-xs text-muted-foreground">
          Manager access is scoped strictly to your assigned establishment. Contact the platform administrator if credentials or outlet assignment need updating.
        </div>
      </form>
    </AuthShell>
  );
}

// ── 4. Administrator Login (Structured Charcoal Governance Identity) ────────
export function AdminLoginPage() {
  const navigate = useNavigate();
  const setSession = useV2Store((s) => s.setSession);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await apiV2.post("/auth/admin/login", {
        identifier,
        password,
      });
      setSession(res.data.data.user, res.data.data.token);
      toast.success("Authenticated as Platform Administrator");
      navigate("/admin/dashboard");
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Administrator login failed.";
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      activeTab="admin"
      title="Administrator sign in"
      subtitle="Restricted access for provisioned Campteen platform administrators."
    >
      <div className="mb-4 flex items-center justify-between rounded-lg border border-border bg-muted/60 px-3 py-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <ShieldCheck className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.5} />
          Privileged console
        </span>
        <span className="font-mono text-[11px] text-muted-foreground">
          Audit-logged
        </span>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="admin-login-email"
            className="mb-1.5 block text-xs font-medium text-foreground"
          >
            Administrator email
          </label>
          <div className="relative">
            <ShieldCheck
              className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground"
              strokeWidth={1.5}
            />
            <input
              id="admin-login-email"
              type="email"
              autoComplete="email"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="admin@campteen.com"
              className="h-10 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground transition-colors duration-150 ease-unslop focus:border-foreground focus:ring-2 focus:ring-foreground/15 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="admin-login-password"
            className="mb-1.5 block text-xs font-medium text-foreground"
          >
            Password
          </label>
          <PasswordInput
            id="admin-login-password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter password"
            leftIcon={
              <Lock
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 z-10 h-4 w-4 text-muted-foreground"
                strokeWidth={1.5}
              />
            }
            className="h-10 w-full rounded-lg border border-input bg-background pl-9 pr-10 text-sm text-foreground placeholder:text-muted-foreground transition-colors duration-150 ease-unslop focus:border-foreground focus:ring-2 focus:ring-foreground/15 focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-full bg-[#173E32] text-sm font-medium text-[#F8F7F1] transition-opacity duration-150 ease-unslop hover:opacity-90 disabled:opacity-50"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
              Verifying access…
            </>
          ) : (
            <>
              Sign in to Admin HQ
              <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
            </>
          )}
        </button>

        <div className="border-t border-border pt-3.5 text-xs text-muted-foreground">
          Public registration is disabled. Administrator credentials are provisioned securely via environment bootstrap.
        </div>
      </form>
    </AuthShell>
  );
}
