import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { apiV2 } from "@/lib/api";
import { EditorialNav } from "@/components/editorial/EditorialNav";
import { EditorialFooter } from "@/components/editorial/EditorialFooter";

const POLICY_SECTIONS: Array<{ title: string; points: string[] }> = [
  {
    title: "1. Information We Collect",
    points: [
      "Account details you provide during registration or sign-in: full name, email address, encrypted password hash (if registering with email and password), optional mobile phone number, and assigned portal role (Customer, Manager, or Admin).",
      "Google account details if you choose Continue with Google: your verified email address, full name, Google account identifier (sub), and Google profile image URL.",
      "Order, cart, and feedback records: selected campus canteen, dishes, quantities, special cooking instructions, reviews, ratings, and any Customer Care support tickets you submit.",
      "Technical session and notification records: browser authentication token/cookie for keeping you logged in, optional Web Push subscription endpoint if you enable order alerts, and Food Guide assistant session messages/filters when used.",
    ],
  },
  {
    title: "2. Account and Authentication Information",
    points: [
      "Email-and-password registrations and password resets use a one-time 6-digit verification code sent via Gmail SMTP. Campteen stores a cryptographic hash of the OTP along with its 5-minute expiry, attempt counter, and resend cooldown status.",
      "Passwords are never stored in plaintext; they are salted and hashed with bcrypt before persistence in MySQL.",
      "If you sign in with Google OAuth 2.0, Campteen verifies the Google ID token on the backend and prevents duplicate accounts by linking verified accounts matching your email where permitted by role security rules.",
    ],
  },
  {
    title: "3. How We Use Information",
    points: [
      "To authenticate your account and enforce role-based access control across Customer, Canteen Manager, and Administrator portals.",
      "To verify menu availability and prices on the backend, process canteen orders, generate counter pickup tokens, and broadcast live preparation updates to you and the assigned kitchen.",
      "To send OTP verification emails, deliver opt-in browser order status notifications, respond to Customer Care requests, and provide contextual menu answers in the Food Guide assistant.",
    ],
  },
  {
    title: "4. Orders and Payment Information",
    points: [
      "Each order stores an order number, counter pickup token, canteen association, itemized menu snapshot, server-calculated subtotal and total, payment mode (Student Wallet or Cash at Counter), and payment/fulfillment statuses.",
      "Campteen does not collect, process, or store debit card numbers, credit card details, CVVs, or third-party UPI payment credentials.",
    ],
  },
  {
    title: "5. Wallet Information",
    points: [
      "Student Wallet balances are stored per customer account alongside double-entry wallet ledger entries (credits, order debits, and refunds) with reference order or transaction IDs.",
      "If an order paid using Student Wallet is cancelled within eligible states or rejected by a canteen manager, the corresponding amount is automatically refunded to your wallet balance and logged in your ledger.",
    ],
  },
  {
    title: "6. Data Protection and Security",
    points: [
      "Passports and API authentication rely on signed JWT tokens (delivered via HTTP-only cookies and authenticated API headers), bcrypt password hashing, hashed OTP codes, parameterized MySQL queries, HTTP security headers, and route-level rate limiting.",
      "Real-time Socket.IO channels validate user identity and outlet permissions before joining canteen kitchen rooms.",
      "While these safeguards protect account credentials and operational flows in transit and during verification, standard database storage security depends on the underlying MySQL hosting environment rather than application-level full-database encryption.",
    ],
  },
  {
    title: "7. Data Retention",
    points: [
      "Customer profiles, order receipts, wallet ledger transactions, ratings, and Customer Care tickets are retained in the Campteen MySQL database to maintain accurate transaction records, canteen reporting, and support history.",
      "Temporary OTP verification codes expire after their short validity window or upon verification. Customer push alert preferences or browser subscriptions can be disabled by the user in the portal.",
    ],
  },
  {
    title: "8. Sharing of Information",
    points: [
      "When you place an order, the selected canteen's assigned Manager (and platform Administrators) receive the order details required to prepare, verify, refund, or complete counter pickup.",
      "Verification OTP emails are transmitted through the configured Gmail SMTP email service. When you choose Continue with Google, authentication interacts with Google OAuth services.",
      "Public outlet pages and Pickup Display boards expose only non-personal outlet details, menus, and anonymous token numbers—never your email address, password, or wallet ledger.",
    ],
  },
  {
    title: "9. User Rights",
    points: [
      "You can view and update your full name and optional mobile phone number inside the Customer Account section, review your past orders and wallet ledger entries, and enable or pause browser push notifications.",
      "For account questions, data correction requests, or support regarding your records, contact Customer Care using your registered email address.",
    ],
  },
];

export function PrivacyPolicyPage() {
  const { data: supportInfo } = useQuery<{ supportEmail: string }>({
    queryKey: ["v2-public-support-info"],
    queryFn: async () => {
      const res = await apiV2.get("/public/support-info");
      return res.data.data;
    },
  });

  const supportEmail = supportInfo?.supportEmail || "campteen.zeal@gmail.com";

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <EditorialNav />

      <main className="flex-1">
        <section className="border-b border-border bg-card/50">
          <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-12 space-y-3">
            <div className="inline-flex items-center gap-2 text-[11px] uppercase tracking-[0.22em] text-muted-foreground">
              <ShieldCheck className="h-3.5 w-3.5 text-[#173E32] dark:text-[#8ec9ad]" />
              <span>Privacy Policy</span>
            </div>
            <h1 className="font-display text-3xl sm:text-5xl font-medium tracking-tight text-foreground">
              How Campteen handles your information.
            </h1>
            <p className="text-sm text-muted-foreground max-w-2xl leading-relaxed">
              This policy describes the data actually collected, processed, and
              protected by the Campteen campus canteen ordering platform.
            </p>
          </div>
        </section>

        <section className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-10 space-y-6">
          {POLICY_SECTIONS.map((sec) => (
            <article
              key={sec.title}
              className="border border-border bg-card p-6 space-y-3"
            >
              <h2 className="font-display text-xl font-medium text-foreground">
                {sec.title}
              </h2>
              <ul className="space-y-2 text-xs sm:text-sm leading-relaxed text-muted-foreground list-disc pl-5">
                {sec.points.map((pt) => (
                  <li key={pt}>{pt}</li>
                ))}
              </ul>
            </article>
          ))}

          {/* Section 10: Contact Information */}
          <article className="border border-border bg-card p-6 space-y-3">
            <h2 className="font-display text-xl font-medium text-foreground">
              10. Contact Information
            </h2>
            <p className="text-xs sm:text-sm leading-relaxed text-muted-foreground">
              If you have questions about this Privacy Policy, your account data, or
              a support ticket, reach out via our configured support email at{" "}
              <a
                href={`mailto:${supportEmail}`}
                className="font-medium text-foreground underline"
              >
                {supportEmail}
              </a>{" "}
              or submit an inquiry directly through our{" "}
              <Link
                to="/customer-care"
                className="font-medium text-[#173E32] dark:text-[#8ec9ad] underline"
              >
                Customer Care page
              </Link>
              .
            </p>
          </article>
        </section>
      </main>

      <EditorialFooter />
    </div>
  );
}
