import { Link } from "react-router-dom";
import {
  UtensilsCrossed,
  Clock,
  ClipboardList,
  Ticket,
  ShieldCheck,
  Store,
  ArrowRight,
} from "lucide-react";
import { EditorialNav } from "@/components/editorial/EditorialNav";
import { EditorialFooter } from "@/components/editorial/EditorialFooter";

export function AboutUsPage() {
  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <EditorialNav />

      <main className="flex-1">
        {/* Hero */}
        <section className="border-b border-border bg-card/50">
          <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-4">
            <p className="text-[11px] uppercase tracking-[0.22em] text-muted-foreground">
              01 · About Campteen
            </p>
            <h1 className="font-display text-3xl sm:text-5xl font-medium tracking-tight text-foreground max-w-3xl">
              Centralized dining and counter pickup built for college campuses.
            </h1>
            <p className="text-sm sm:text-base leading-relaxed text-muted-foreground max-w-2xl">
              Campteen connects students, campus canteens, and administrators in one
              shared space—bringing live outlet menus, counter pickup tokens, and
              kitchen operations together without unnecessary clutter.
            </p>
            <div className="pt-2 flex flex-wrap items-center gap-3">
              <Link
                to="/customer/dashboard"
                className="inline-flex h-10 items-center gap-2 rounded-full bg-[#173E32] px-5 text-xs font-medium text-[#F8F7F1] hover:opacity-90 transition-opacity"
              >
                Browse Live Menus
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                to="/customer-care"
                className="inline-flex h-10 items-center gap-2 rounded-full border border-border bg-card px-5 text-xs font-medium text-foreground hover:bg-muted transition-colors"
              >
                Customer Care
              </Link>
            </div>
          </div>
        </section>

        {/* Problem Addressed */}
        <section className="border-b border-border">
          <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-12 grid grid-cols-1 gap-8 md:grid-cols-12">
            <div className="md:col-span-4 space-y-2">
              <p className="text-[11px] uppercase tracking-[0.22em] text-muted-foreground">
                02 · Why Campteen Exists
              </p>
              <h2 className="font-display text-2xl font-medium text-foreground">
                Replacing guesswork between lectures.
              </h2>
            </div>
            <div className="md:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="border border-border bg-card p-5 space-y-2">
                <Clock className="h-4 w-4 text-[#173E32] dark:text-[#8ec9ad]" />
                <h3 className="text-sm font-semibold text-foreground">
                  Short break windows
                </h3>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Students often walk to an outlet between classes only to face
                  crowded billing counters or learn that a dish has sold out.
                  Campteen surfaces live item availability and prep estimates before
                  you leave the classroom.
                </p>
              </div>
              <div className="border border-border bg-card p-5 space-y-2">
                <ClipboardList className="h-4 w-4 text-[#173E32] dark:text-[#8ec9ad]" />
                <h3 className="text-sm font-semibold text-foreground">
                  Coordinated kitchen flow
                </h3>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Canteen staff receive structured digital tickets in real time,
                  helping kitchens pace preparation, keep stock accurate, and call
                  ready token numbers cleanly at pickup.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* How Students & Managers Use Campteen */}
        <section className="border-b border-border bg-card/30">
          <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-12 space-y-8">
            <div className="space-y-2">
              <p className="text-[11px] uppercase tracking-[0.22em] text-muted-foreground">
                03 · How the Platform Works
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-medium text-foreground">
                Designed around two sides of every campus counter.
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="border border-border bg-card p-6 space-y-4">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex h-8 w-8 items-center justify-center bg-muted text-[#173E32] dark:text-[#8ec9ad]">
                    <UtensilsCrossed className="h-4 w-4" />
                  </span>
                  <h3 className="font-display text-lg font-semibold text-foreground">
                    For Students & Campus Diners
                  </h3>
                </div>
                <ul className="space-y-2.5 text-xs leading-relaxed text-muted-foreground">
                  <li>
                    <strong className="text-foreground">Open Menu Discovery:</strong>{" "}
                    Browse active outlets, daily dishes, dietary tags, and prices
                    without having to sign in first.
                  </li>
                  <li>
                    <strong className="text-foreground">Clear Checkout:</strong>{" "}
                    Review itemized prices, then pay with your Student
                    Wallet or choose Cash at Counter when picking up.
                  </li>
                  <li>
                    <strong className="text-foreground">Token-Based Pickup:</strong>{" "}
                    Every confirmed order issues a unique counter token synced live
                    to your order screen and the outlet pickup display.
                  </li>
                </ul>
              </div>

              <div className="border border-border bg-card p-6 space-y-4">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex h-8 w-8 items-center justify-center bg-muted text-[#173E32] dark:text-[#8ec9ad]">
                    <Store className="h-4 w-4" />
                  </span>
                  <h3 className="font-display text-lg font-semibold text-foreground">
                    For Canteen Managers
                  </h3>
                </div>
                <ul className="space-y-2.5 text-xs leading-relaxed text-muted-foreground">
                  <li>
                    <strong className="text-foreground">Kitchen Display System:</strong>{" "}
                    Receive paid and counter orders instantaneously via Socket.IO,
                    prioritized by status and preparation timing.
                  </li>
                  <li>
                    <strong className="text-foreground">Menu & Stock Control:</strong>{" "}
                    Add or update dishes, track ingredients with recipe-linked
                    inventory deduction, and flag low-stock alerts automatically.
                  </li>
                  <li>
                    <strong className="text-foreground">Operational Analytics:</strong>{" "}
                    Review daily revenue, order counts, customer reviews, and export
                    reports directly from the manager console.
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* Mission & Vision */}
        <section>
          <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-12 grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="border border-border bg-card p-6 space-y-2">
              <div className="flex items-center gap-2 text-xs uppercase tracking-wider font-semibold text-[#173E32] dark:text-[#8ec9ad]">
                <Ticket className="h-4 w-4" />
                <span>Our Mission</span>
              </div>
              <p className="text-sm leading-relaxed text-foreground">
                To make everyday campus dining calm, transparent, and predictable—giving
                students clear visibility into live menus and giving kitchen teams
                organized order tools.
              </p>
            </div>

            <div className="border border-border bg-card p-6 space-y-2">
              <div className="flex items-center gap-2 text-xs uppercase tracking-wider font-semibold text-[#173E32] dark:text-[#8ec9ad]">
                <ShieldCheck className="h-4 w-4" />
                <span>Our Vision</span>
              </div>
              <p className="text-sm leading-relaxed text-foreground">
                A campus dining ecosystem where every canteen operates on real-time
                availability, honest pricing, and dependable counter pickup without
                paper slips or long wait uncertainty.
              </p>
            </div>
          </div>
        </section>
      </main>

      <EditorialFooter />
    </div>
  );
}
