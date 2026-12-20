import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Mail,
  HelpCircle,
  Wallet,
  ShoppingBag,
  XCircle,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Send,
  Ticket,
} from "lucide-react";
import toast from "react-hot-toast";
import { apiV2 } from "@/lib/api";
import { useV2Store } from "@/stores/v2Store";
import { EditorialNav } from "@/components/editorial/EditorialNav";
import { EditorialFooter } from "@/components/editorial/EditorialFooter";

type SupportCategory =
  | "ORDER_ISSUE"
  | "PAYMENT_WALLET"
  | "CANCELLED_REJECTED"
  | "ACCOUNT_OTP"
  | "GENERAL_FEEDBACK";

const CATEGORY_OPTIONS: Array<{ id: SupportCategory; label: string }> = [
  { id: "ORDER_ISSUE", label: "Order & Counter Pickup Issue" },
  { id: "PAYMENT_WALLET", label: "Wallet Balance & Payment Ledger" },
  { id: "CANCELLED_REJECTED", label: "Cancelled or Rejected Order" },
  { id: "ACCOUNT_OTP", label: "Account, Login & Email OTP" },
  { id: "GENERAL_FEEDBACK", label: "General Question or Feedback" },
];

const FAQS: Array<{ q: string; a: string }> = [
  {
    q: "How do I pick up my order at the canteen?",
    a: "Once your order is confirmed, Campteen assigns an order number and pickup token visible on your Live Orders screen and on the outlet's Pickup Display. Show your order or token number directly at the counter—no QR code scanning is required.",
  },
  {
    q: "Which payment methods are supported on Campteen?",
    a: "You can pay using your Campteen Student Wallet or select Cash at Counter during checkout. All item totals are calculated and verified on the server when the order is placed.",
  },
  {
    q: "What happens if my wallet-paid order is cancelled or rejected?",
    a: "When an order paid via Student Wallet is cancelled by you within the permitted window or rejected by the canteen manager, the order amount is automatically refunded to your Student Wallet and recorded in your Wallet Ledger.",
  },
  {
    q: "Why didn’t I receive my Email OTP?",
    a: "Registration and password-reset OTPs are valid for 5 minutes and sent via Gmail SMTP. Check your spam or promotions folder if it does not arrive in your inbox, wait for the 30-second resend timer, or use Continue with Google on the customer login screen.",
  },
  {
    q: "Can I browse canteen menus without signing in?",
    a: "Yes. You can browse all active campus outlets, check dish availability, filter by dietary preference or price, and add items to your tray as a guest. Sign-in is only required when you proceed to checkout.",
  },
];

export function CustomerCarePage() {
  const user = useV2Store((s) => s.user);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [category, setCategory] = useState<SupportCategory>("ORDER_ISSUE");
  const [orderNumber, setOrderNumber] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submittedTicket, setSubmittedTicket] = useState<{
    ticketNumber: string;
    category: string;
  } | null>(null);

  useEffect(() => {
    if (user?.fullName && !fullName) setFullName(user.fullName);
    if (user?.email && !email) setEmail(user.email);
  }, [user, fullName, email]);

  const { data: supportInfo } = useQuery<{
    supportEmail: string;
    emailConfigured: boolean;
    supportPhone: string | null;
  }>({
    queryKey: ["v2-public-support-info"],
    queryFn: async () => {
      const res = await apiV2.get("/public/support-info");
      return res.data.data;
    },
  });

  const { data: myTickets = [], refetch: refetchTickets } = useQuery<
    Array<{
      id: string;
      ticket_number: string;
      category: string;
      order_number: string | null;
      message: string;
      status: string;
      created_at: string;
    }>
  >({
    queryKey: ["v2-customer-support-tickets", user?.id],
    enabled: user?.role === "CUSTOMER",
    queryFn: async () => {
      const res = await apiV2.get("/customer/support/tickets");
      return res.data.data ?? [];
    },
  });

  const configuredSupportEmail =
    supportInfo?.supportEmail || "campteen.zeal@gmail.com";

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiV2.post("/public/support", {
        fullName: fullName.trim(),
        email: email.trim(),
        category,
        orderNumber: orderNumber.trim() || null,
        message: message.trim(),
      });
      const created = res.data.data as {
        ticketNumber: string;
        category: string;
      };
      setSubmittedTicket(created);
      setOrderNumber("");
      setMessage("");
      toast.success(`Support ticket ${created.ticketNumber} submitted.`);
      if (user?.role === "CUSTOMER") {
        void refetchTickets();
      }
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Could not submit your support request. Please check your entries.";
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <EditorialNav />

      <main className="flex-1">
        {/* Welcome / Help Header */}
        <section className="border-b border-border bg-card/50">
          <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-12 space-y-4">
            <p className="text-[11px] uppercase tracking-[0.22em] text-muted-foreground">
              Customer Care · Support Center
            </p>
            <h1 className="font-display text-3xl sm:text-5xl font-medium tracking-tight text-foreground">
              How can we help with your campus order?
            </h1>
            <p className="text-sm sm:text-base text-muted-foreground max-w-2xl">
              Find quick answers for counter pickup tokens, wallet balances, and
              cancelled or rejected orders—or submit a tracked support ticket
              directly to our campus operations inbox.
            </p>

            {/* Configured Support Contact Box */}
            <div className="pt-2 flex flex-wrap items-center gap-3">
              <a
                href={`mailto:${configuredSupportEmail}`}
                className="inline-flex items-center gap-2 border border-border bg-card px-4 py-2.5 text-xs font-medium text-foreground hover:bg-muted transition-colors"
              >
                <Mail className="h-3.5 w-3.5 text-[#173E32] dark:text-[#8ec9ad]" />
                <span>Support Email: {configuredSupportEmail}</span>
              </a>
              <span className="text-xs text-muted-foreground">
                Official email support channel (tickets submitted below are saved
                directly with a reference ID).
              </span>
            </div>
          </div>
        </section>

        {/* Focused Topic Guides */}
        <section className="border-b border-border">
          <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-10 grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="border border-border bg-card p-5 space-y-2">
              <ShoppingBag className="h-4 w-4 text-[#173E32] dark:text-[#8ec9ad]" />
              <h2 className="text-sm font-semibold text-foreground">
                Order & Counter Assistance
              </h2>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Check your Live Orders tab or the outlet’s Pickup Display screen.
                Orders progress from Placed → Accepted → Preparing → Ready. Present
                your token number at the counter once marked Ready.
              </p>
              <Link
                to="/pickup"
                className="inline-block pt-1 text-xs font-medium text-[#173E32] dark:text-[#8ec9ad] hover:underline"
              >
                Open Live Pickup Display →
              </Link>
            </div>

            <div className="border border-border bg-card p-5 space-y-2">
              <Wallet className="h-4 w-4 text-[#173E32] dark:text-[#8ec9ad]" />
              <h2 className="text-sm font-semibold text-foreground">
                Payment & Wallet Assistance
              </h2>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Every Student Wallet top-up, order debit, and refund is logged in
                your Wallet Ledger with timestamped references. Cash orders are
                settled directly at the canteen counter.
              </p>
              <Link
                to="/customer/dashboard?tab=wallet"
                className="inline-block pt-1 text-xs font-medium text-[#173E32] dark:text-[#8ec9ad] hover:underline"
              >
                View Wallet Ledger →
              </Link>
            </div>

            <div className="border border-border bg-card p-5 space-y-2">
              <XCircle className="h-4 w-4 text-[#173E32] dark:text-[#8ec9ad]" />
              <h2 className="text-sm font-semibold text-foreground">
                Cancelled or Rejected Orders
              </h2>
              <p className="text-xs leading-relaxed text-muted-foreground">
                If a canteen rejects an order or you cancel before preparation
                begins, Student Wallet payments are automatically refunded back to
                your wallet balance. Include your Order ID below if something looks off.
              </p>
            </div>
          </div>
        </section>

        {/* FAQs + Support Ticket Form */}
        <section className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-12 grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Left: FAQs */}
          <div className="lg:col-span-6 space-y-4">
            <div className="flex items-center gap-2">
              <HelpCircle className="h-4 w-4 text-[#173E32] dark:text-[#8ec9ad]" />
              <h2 className="font-display text-2xl font-medium text-foreground">
                Frequently Asked Questions
              </h2>
            </div>

            <div className="divide-y divide-border border border-border bg-card">
              {FAQS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={item.q}>
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      aria-expanded={isOpen}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left text-xs sm:text-sm font-medium text-foreground hover:bg-muted/40 transition-colors"
                    >
                      <span>{item.q}</span>
                      {isOpen ? (
                        <ChevronUp className="h-4 w-4 shrink-0 text-muted-foreground" />
                      ) : (
                        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                      )}
                    </button>
                    {isOpen && (
                      <div className="px-4 pb-4 text-xs leading-relaxed text-muted-foreground">
                        {item.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Signed-in Customer Ticket History */}
            {user?.role === "CUSTOMER" && myTickets.length > 0 && (
              <div className="border border-border bg-card p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <Ticket className="h-4 w-4 text-[#173E32] dark:text-[#8ec9ad]" />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                    Your Recent Tickets ({myTickets.length})
                  </h3>
                </div>
                <div className="space-y-2">
                  {myTickets.slice(0, 5).map((t) => (
                    <div
                      key={t.id}
                      className="border border-border bg-background p-3 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-foreground">
                          {t.ticket_number}
                        </span>
                        <span className="px-2 py-0.5 text-[10px] font-semibold uppercase bg-muted text-foreground">
                          {t.status}
                        </span>
                      </div>
                      <p className="text-muted-foreground line-clamp-2">{t.message}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right: Contact Support Form */}
          <div className="lg:col-span-6">
            <div className="border border-border bg-card p-6 space-y-4">
              <div>
                <h2 className="font-display text-2xl font-medium text-foreground">
                  Contact Support
                </h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  Submit your issue below to log an official support ticket in Campteen.
                </p>
              </div>

              {submittedTicket ? (
                <div className="border border-border bg-background p-5 space-y-3">
                  <div className="flex items-center gap-2 text-[#173E32] dark:text-[#8ec9ad]">
                    <CheckCircle2 className="h-5 w-5" />
                    <span className="text-sm font-semibold">
                      Support Ticket Recorded
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Your reference number is{" "}
                    <span className="font-mono font-semibold text-foreground">
                      {submittedTicket.ticketNumber}
                    </span>
                    . Keep this reference handy if you follow up via{" "}
                    <a
                      href={`mailto:${configuredSupportEmail}`}
                      className="underline text-foreground"
                    >
                      {configuredSupportEmail}
                    </a>
                    .
                  </p>
                  <button
                    type="button"
                    onClick={() => setSubmittedTicket(null)}
                    className="inline-flex h-9 items-center rounded-full border border-border bg-card px-4 text-xs font-medium text-foreground hover:bg-muted transition-colors"
                  >
                    Submit Another Request
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block font-medium text-foreground">
                        Full Name
                      </label>
                      <input
                        type="text"
                        required
                        minLength={2}
                        maxLength={120}
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Your full name"
                        className="h-10 w-full border border-input bg-background px-3 text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-medium text-foreground">
                        Email Address
                      </label>
                      <input
                        type="email"
                        required
                        maxLength={191}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@gmail.com"
                        className="h-10 w-full border border-input bg-background px-3 text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block font-medium text-foreground">
                        Issue Category
                      </label>
                      <select
                        value={category}
                        onChange={(e) =>
                          setCategory(e.target.value as SupportCategory)
                        }
                        className="h-10 w-full border border-input bg-background px-3 text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                      >
                        {CATEGORY_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block font-medium text-foreground">
                        Order ID / Number{" "}
                        <span className="text-muted-foreground font-normal">
                          (optional)
                        </span>
                      </label>
                      <input
                        type="text"
                        maxLength={64}
                        value={orderNumber}
                        onChange={(e) => setOrderNumber(e.target.value)}
                        placeholder="e.g. CB-1024 or #104"
                        className="h-10 w-full border border-input bg-background px-3 font-mono text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block font-medium text-foreground">
                      Message / Issue Description
                    </label>
                    <textarea
                      required
                      minLength={10}
                      maxLength={2000}
                      rows={4}
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      placeholder="Describe what happened, the outlet name, and any order or payment details..."
                      className="w-full border border-input bg-background p-3 text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-full bg-[#173E32] px-5 text-xs font-medium text-[#F8F7F1] hover:opacity-90 disabled:opacity-60 transition-opacity"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {submitting ? "Submitting Ticket…" : "Submit Support Request"}
                  </button>
                </form>
              )}
            </div>
          </div>
        </section>
      </main>

      <EditorialFooter />
    </div>
  );
}
