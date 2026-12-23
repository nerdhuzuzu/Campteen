import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Star,
  Ticket,
  Wallet,
  ChefHat,
  UtensilsCrossed,
  ShoppingCart,
  Minus,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import toast from "react-hot-toast";
import { apiV2, formatINR, getSocketV2 } from "@/lib/api";
import { EDITORIAL_FOOD_ASSETS } from "@/lib/dishImages";
import { useShallow } from "zustand/react/shallow";
import { useV2Store } from "@/stores/v2Store";
import { EditorialNav } from "@/components/editorial/EditorialNav";
import { EditorialFooter } from "@/components/editorial/EditorialFooter";
import { SectionHeader } from "@/components/editorial/SectionHeader";
import { OutletRow, type EditorialOutletData } from "@/components/editorial/OutletRow";
import { FoodCard, type EditorialMenuDish } from "@/components/editorial/FoodCard";

interface PublicMenuPayload {
  establishment: EditorialOutletData;
  items: EditorialMenuDish[];
}

export function HomeLandingPage() {
  const {
    user,
    cart,
    cartCanteenName,
    addToCart,
    updateQty,
    clearCart,
  } = useV2Store(
    useShallow((s) => ({
      user: s.user,
      cart: s.cart,
      cartCanteenName: s.cartCanteenName,
      addToCart: s.addToCart,
      updateQty: s.updateQty,
      clearCart: s.clearCart,
    }))
  );
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [searchQuery, setSearchQuery] = useState("");
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);

  const isCustomer = user?.role === "CUSTOMER";

  // Live Socket.IO sync so homepage outlets, menus, orders & pickup counts stay fresh
  useEffect(() => {
    const socket = getSocketV2();
    const invalidateAll = () => {
      void queryClient.invalidateQueries({ queryKey: ["v2-public-establishments"] });
      void queryClient.invalidateQueries({ queryKey: ["v2-public-menu"] });
      void queryClient.invalidateQueries({ queryKey: ["v2-landing-pickup"] });
      void queryClient.invalidateQueries({ queryKey: ["v2-customer-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["v2-customer-wallet"] });
    };
    socket.on("establishment:updated", invalidateAll);
    socket.on("menu:updated", invalidateAll);
    socket.on("order:updated", invalidateAll);
    socket.on("pickup:updated", invalidateAll);
    return () => {
      socket.off("establishment:updated", invalidateAll);
      socket.off("menu:updated", invalidateAll);
      socket.off("order:updated", invalidateAll);
      socket.off("pickup:updated", invalidateAll);
    };
  }, [queryClient]);

  // Real active outlets from MySQL
  const outletsQuery = useQuery<EditorialOutletData[]>({
    queryKey: ["v2-public-establishments"],
    staleTime: 30_000,
    queryFn: async () => (await apiV2.get("/public/establishments")).data.data,
  });

  const allOutlets = outletsQuery.data ?? [];
  const filteredOutlets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return allOutlets;
    return allOutlets.filter(
      (est) =>
        est.name.toLowerCase().includes(q) ||
        (est.description || "").toLowerCase().includes(q) ||
        (est.location || "").toLowerCase().includes(q)
    );
  }, [allOutlets, searchQuery]);

  // Share the exact ["v2-public-menu", est.id] cache key so switching to CustomerPortal is instant
  const menuTargets = allOutlets.slice(0, 4);
  const menuQueries = useQueries({
    queries: menuTargets.map((est) => ({
      queryKey: ["v2-public-menu", est.id],
      queryFn: async () =>
        (await apiV2.get(`/public/establishments/${est.id}/menu`)).data
          .data as PublicMenuPayload,
      staleTime: 60_000,
    })),
  });

  const prefetchOutletMenu = (estId: string) => {
    void queryClient.prefetchQuery({
      queryKey: ["v2-public-menu", estId],
      staleTime: 60_000,
      queryFn: async () =>
        (await apiV2.get(`/public/establishments/${estId}/menu`)).data
          .data as PublicMenuPayload,
    });
  };

  // Live public pickup token status for primary active outlet
  const primaryOutletId = allOutlets[0]?.id || null;
  const pickupQuery = useQuery<{
    readyOrders: Array<{ id: string; pickupToken: string; orderNumber: string }>;
    preparingOrders: Array<{ id: string; pickupToken: string; orderNumber: string }>;
  }>({
    queryKey: ["v2-landing-pickup", primaryOutletId],
    enabled: Boolean(primaryOutletId),
    queryFn: async () =>
      (await apiV2.get(`/public/pickup/${primaryOutletId}`)).data.data,
    refetchInterval: 15_000,
  });

  // Authenticated customer live orders & wallet (only queried if signed in as CUSTOMER)
  const customerOrdersQuery = useQuery({
    queryKey: ["v2-customer-orders", user?.id],
    enabled: isCustomer,
    queryFn: async () => (await apiV2.get("/customer/orders")).data.data,
  });

  const customerWalletQuery = useQuery({
    queryKey: ["v2-customer-wallet", user?.id],
    enabled: isCustomer,
    queryFn: async () => (await apiV2.get("/customer/wallet")).data.data,
  });

  // Aggregate genuine platform review metrics (never fabricated)
  const reviewAggregate = useMemo(() => {
    let totalReviews = 0;
    let weightedSum = 0;
    let totalDishes = 0;
    for (const est of allOutlets) {
      const cnt = Number(est.total_reviews || 0);
      totalReviews += cnt;
      weightedSum += cnt * Number(est.avg_rating || 0);
      totalDishes += Number(est.available_items_count || 0);
    }
    const avg = totalReviews > 0 ? weightedSum / totalReviews : 0;
    return { totalReviews, avgRating: avg, totalDishes };
  }, [allOutlets]);

  // Flatten live menu items with outlet attribution
  const popularDishes = useMemo(() => {
    const flattened: Array<EditorialMenuDish & { outletName: string }> = [];
    menuQueries.forEach((mq, idx) => {
      const outletName = menuTargets[idx]?.name || "Campus Outlet";
      const items = mq.data?.items ?? [];
      for (const item of items) {
        flattened.push({
          ...item,
          outletName,
        });
      }
    });

    const q = searchQuery.trim().toLowerCase();
    const matched = q
      ? flattened.filter(
          (item) =>
            item.name.toLowerCase().includes(q) ||
            (item.description || "").toLowerCase().includes(q) ||
            (item.category_name || "").toLowerCase().includes(q)
        )
      : flattened;

    return matched
      .filter((i) => i.is_available === 1 && i.stock_quantity > 0)
      .slice(0, 6);
  }, [menuQueries, menuTargets, searchQuery]);

  const handleAddItem = (item: EditorialMenuDish & { outletName: string }) => {
    const result = addToCart({
      id: item.id,
      canteenId: item.canteen_id,
      canteenName: item.outletName,
      name: item.name,
      price: Number(item.price),
      dietaryType: item.dietary_type,
      imageUrl: item.image_url,
    });
    if (result.status === "SWITCHED_OUTLET") {
      toast(
        `Tray updated to ${item.outletName} (replaced items from ${result.previousCanteenName}).`,
        { icon: "🍽️" }
      );
    } else {
      toast.success(`Added ${item.name} to tray`);
    }
  };

  // Real order & wallet snapshot for Section 03
  const latestOrder = (customerOrdersQuery.data ?? [])[0] as
    | {
        id: string;
        order_number: string;
        pickup_token?: string | null;
        token_number?: number | null;
        status: string;
        canteen_name_snapshot: string;
        total_amount: number;
      }
    | undefined;
  const walletBalance = Number(
    customerWalletQuery.data?.balance ?? user?.walletBalance ?? 0
  );
  const latestLedgerEntry = (customerWalletQuery.data?.ledger ?? [])[0] as
    | { description: string; amount: number; entry_type: string }
    | undefined;

  const readyTokensCount = pickupQuery.data?.readyOrders?.length ?? 0;
  const preparingTokensCount = pickupQuery.data?.preparingOrders?.length ?? 0;
  const firstLiveToken =
    pickupQuery.data?.readyOrders?.[0] || pickupQuery.data?.preparingOrders?.[0];

  const orderProgressPct = latestOrder
    ? latestOrder.status === "COMPLETED"
      ? 100
      : latestOrder.status === "READY"
        ? 85
        : latestOrder.status === "PREPARING"
          ? 60
          : latestOrder.status === "ACCEPTED" || latestOrder.status === "PLACED"
            ? 30
            : 15
    : preparingTokensCount > 0 || readyTokensCount > 0
      ? 68
      : 0;

  const cartSubtotal = cart.reduce((s, i) => s + i.price * i.quantity, 0);
  const cartTotal = Number(cartSubtotal.toFixed(2));

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <EditorialNav
        onOpenCart={() => setCartDrawerOpen(true)}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onSearchSubmit={(val) => {
          setSearchQuery(val);
          document
            .getElementById("popular")
            ?.scrollIntoView({ behavior: "smooth" });
        }}
      />

      <main className="flex-1">
        {/* ================================================================ */}
        {/* SECTION 01: EDITORIAL HERO (REFERENCE SCREENSHOT STRUCTURE)       */}
        {/* ================================================================ */}
        <section className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 pt-6 pb-14">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-[0.16em] text-muted-foreground pb-8">
            <span>01 · Connected Campus Dining</span>
            <span className="hidden sm:inline">
              {allOutlets.length > 0
                ? `${allOutlets.length} Active Campus ${
                    allOutlets.length === 1 ? "Canteen" : "Canteens"
                  }`
                : "Campus Canteen Network"}
            </span>
          </div>

          {/* Massive Centered Editorial Serif Title */}
          <div className="text-center max-w-4xl mx-auto">
            <h1 className="font-display text-[2.75rem] sm:text-6xl lg:text-[4.85rem] font-normal uppercase tracking-[0.015em] leading-[0.98] text-foreground">
              <span className="inline-flex flex-wrap items-center justify-center gap-x-3 sm:gap-x-5">
                <span>Order</span>
                <span className="inline-block h-11 w-11 sm:h-16 sm:w-16 overflow-hidden rounded-full border border-border align-middle shadow-soft">
                  <img
                    src={EDITORIAL_FOOD_ASSETS.chaat}
                    alt="Spiced campus chaat bowl"
                    width={64}
                    height={64}
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                </span>
                <span>Fresh</span>
              </span>
              <span className="block">Canteen Meals</span>
              <span className="block text-[2rem] sm:text-5xl lg:text-[3.75rem] mt-1">
                Skip The Counter Line
              </span>
            </h1>

            <p className="mt-5 text-[11px] sm:text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
              Campus dining &amp; live counter tokens for college breaks.
            </p>
          </div>

          {/* 3-Column Lower Hero Composition Matching Architectural Dividers */}
          <div className="mt-10 grid grid-cols-1 lg:grid-cols-12 border-t border-b border-border lg:divide-x lg:divide-border">
            {/* Left Food Medallion */}
            <div className="lg:col-span-4 flex flex-col items-center justify-center py-8 px-4 sm:px-6 text-center">
              <div className="h-44 w-44 sm:h-52 sm:w-52 overflow-hidden rounded-full border border-border bg-card shadow-soft">
                <img
                  src={EDITORIAL_FOOD_ASSETS.chaat}
                  alt="Freshly prepared samosa chaat and snacks"
                  width={208}
                  height={208}
                  fetchPriority="high"
                  decoding="async"
                  className="h-full w-full object-cover"
                />
              </div>
              <span className="mt-4 inline-flex items-center border border-border bg-card px-3 py-1 text-[11px] font-medium text-muted-foreground">
                Freshly Prepared Daily
              </span>
            </div>

            {/* Center Editorial Copy & Primary CTA */}
            <div className="lg:col-span-4 flex flex-col items-center justify-between py-8 px-5 sm:px-8 text-center border-t border-b lg:border-t-0 lg:border-b-0 border-border space-y-6">
              <span className="text-xs font-medium tracking-widest text-muted-foreground">
                01
              </span>

              <div className="space-y-4">
                <p className="text-xs sm:text-[13px] leading-relaxed text-muted-foreground max-w-xs mx-auto">
                  Campteen is a multi-establishment campus food ordering
                  platform. Pre-order fresh meals, track live kitchen progress,
                  and pay effortlessly via student wallet or cash at the counter.
                </p>

                <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      document
                        .getElementById("outlets")
                        ?.scrollIntoView({ behavior: "smooth" })
                    }
                    className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-6 text-xs font-medium text-primary-foreground transition-opacity duration-150 ease-unslop hover:opacity-90"
                  >
                    <span>Explore Outlets</span>
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                  <Link
                    to="/customer/dashboard"
                    className="inline-flex h-10 items-center px-4 text-xs font-medium text-foreground underline underline-offset-4 decoration-border hover:decoration-foreground transition-colors"
                  >
                    Full Menu
                  </Link>
                </div>
              </div>

              {/* Honest Live Campus Trust Bar */}
              <div className="w-full max-w-xs border border-border bg-card px-3.5 py-2.5 flex items-center justify-center gap-3">
                <div className="flex -space-x-2 shrink-0">
                  <img
                    src={EDITORIAL_FOOD_ASSETS.thali}
                    alt=""
                    width={24}
                    height={24}
                    decoding="async"
                    className="h-6 w-6 rounded-full object-cover border border-card"
                  />
                  <img
                    src={EDITORIAL_FOOD_ASSETS.dosa}
                    alt=""
                    width={24}
                    height={24}
                    decoding="async"
                    className="h-6 w-6 rounded-full object-cover border border-card"
                  />
                  <img
                    src={EDITORIAL_FOOD_ASSETS.chaiCoffee}
                    alt=""
                    width={24}
                    height={24}
                    decoding="async"
                    className="h-6 w-6 rounded-full object-cover border border-card"
                  />
                </div>
                {reviewAggregate.totalReviews > 0 ? (
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-foreground">
                    <span>{reviewAggregate.totalReviews} Verified Reviews</span>
                    <Star
                      className="h-3 w-3 fill-[#d2a447] text-[#d2a447]"
                      strokeWidth={1.5}
                    />
                    <span>{reviewAggregate.avgRating.toFixed(1)}</span>
                  </span>
                ) : (
                  <span className="text-[11px] font-medium text-foreground">
                    {allOutlets.length}{" "}
                    {allOutlets.length === 1 ? "Canteen" : "Canteens"} ·{" "}
                    {reviewAggregate.totalDishes} Live Dishes
                  </span>
                )}
              </div>
            </div>

            {/* Right Food Medallion */}
            <div className="lg:col-span-4 flex flex-col items-center justify-center py-8 px-4 sm:px-6 text-center">
              <div className="h-44 w-44 sm:h-52 sm:w-52 overflow-hidden rounded-full border border-border bg-card shadow-soft">
                <img
                  src={EDITORIAL_FOOD_ASSETS.thali}
                  alt="Authentic Indian college canteen thali"
                  width={208}
                  height={208}
                  fetchPriority="high"
                  decoding="async"
                  className="h-full w-full object-cover"
                />
              </div>
              <span className="mt-4 inline-flex items-center border border-border bg-card px-3 py-1 text-[11px] font-medium text-muted-foreground">
                Pre-Order &amp; Skip Lines
              </span>
            </div>
          </div>
        </section>

        {/* ================================================================ */}
        {/* EDITORIAL INTERLUDE: EXPERIENCE OF REAL CAMPUS TASTE             */}
        {/* ================================================================ */}
        <section className="border-t border-border bg-surface-secondary/50 py-14 sm:py-16">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 text-center">
            <h2 className="font-display text-3xl sm:text-5xl font-medium uppercase tracking-[0.02em] leading-[1.06] text-foreground">
              Experience Of Real
              <span className="mt-1 flex flex-wrap items-center justify-center gap-3">
                <span>Campus Taste</span>
                <span className="inline-block h-10 w-10 sm:h-12 sm:w-12 overflow-hidden rounded-full border border-border align-middle">
                  <img
                    src={EDITORIAL_FOOD_ASSETS.dosa}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                </span>
              </span>
            </h2>
            <p className="mt-3 text-xs sm:text-sm text-muted-foreground max-w-md mx-auto leading-relaxed">
              Our kitchens cook fresh between lectures. Browse daily dishes, add
              kitchen notes, and pick up effortlessly with your counter token.
            </p>

            {/* Centered Platter with Real Live Status Card */}
            <div className="relative mx-auto mt-10 max-w-lg flex items-center justify-center">
              <div className="h-60 w-60 sm:h-72 sm:w-72 overflow-hidden rounded-full border border-border bg-card shadow-soft">
                <img
                  src={EDITORIAL_FOOD_ASSETS.thali}
                  alt="Indian college canteen meal platter"
                  width={288}
                  height={288}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover"
                />
              </div>

              <div className="sm:absolute sm:-right-4 sm:top-8 mt-4 sm:mt-0 border border-border bg-card px-4 py-3 text-left shadow-soft max-w-[210px]">
                {latestOrder ? (
                  <>
                    <p className="text-xs font-semibold text-foreground">
                      Order #{latestOrder.pickup_token || latestOrder.order_number}
                    </p>
                    <p className="mt-1 text-[11px] text-primary font-medium">
                      • {latestOrder.status}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground truncate">
                      {latestOrder.canteen_name_snapshot}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-xs font-semibold text-foreground">
                      {firstLiveToken
                        ? `Live Token #${firstLiveToken.pickupToken}`
                        : "Counter Pickup Sync"}
                    </p>
                    <p className="mt-1 text-[11px] text-primary font-medium">
                      • {readyTokensCount} Ready · {preparingTokensCount} Preparing
                    </p>
                    <Link
                      to={primaryOutletId ? `/pickup/${primaryOutletId}` : "/pickup"}
                      className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                    >
                      Open pickup board
                      <ArrowRight className="h-3 w-3" strokeWidth={1.5} />
                    </Link>
                  </>
                )}
              </div>
            </div>

            <div className="mt-10 space-y-2">
              <p className="text-xs font-medium text-foreground">
                Explore Multi-Canteen Menus —
              </p>
              <Link
                to="/customer/dashboard"
                className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-primary hover:underline"
              >
                <span>View All</span>
                <ArrowRight className="h-3 w-3" strokeWidth={1.75} />
              </Link>
            </div>
          </div>
        </section>

        {/* ================================================================ */}
        {/* SECTION 02: OUR CANTEEN OUTLETS (REAL BACKEND ESTABLISHMENTS)     */}
        {/* ================================================================ */}
        <section
          id="outlets"
          className="border-t border-border mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-14 sm:py-16"
        >
          <SectionHeader
            number="02"
            title="Our Canteen Outlets"
            subtitle="Discover distinct dining establishments across campus, offering hot meals, quick bites, and freshly brewed beverages."
            rightSlot={
              <div className="hidden sm:block h-14 w-14 overflow-hidden rounded-full border border-border bg-card shadow-soft">
                <img
                  src={EDITORIAL_FOOD_ASSETS.dosa}
                  alt="Masala dosa outlet preview"
                  width={56}
                  height={56}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover"
                />
              </div>
            }
          />

          <div className="mt-4">
            {outletsQuery.isLoading ? (
              <div className="py-12 text-center text-xs text-muted-foreground">
                Loading campus outlets…
              </div>
            ) : filteredOutlets.length === 0 ? (
              <div className="border-b border-border py-12 text-center space-y-2">
                <UtensilsCrossed
                  className="mx-auto h-6 w-6 text-muted-foreground"
                  strokeWidth={1.5}
                />
                <p className="text-sm font-medium text-foreground">
                  {searchQuery
                    ? `No campus outlets match "${searchQuery}"`
                    : "No active canteen outlets published yet"}
                </p>
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="text-xs font-medium text-primary underline underline-offset-4"
                  >
                    Clear search filter
                  </button>
                )}
              </div>
            ) : (
              <div>
                {filteredOutlets.map((est) => (
                  <OutletRow
                    key={est.id}
                    outlet={est}
                    onPrefetch={() => prefetchOutletMenu(est.id)}
                    onSelect={() =>
                      navigate(`/customer/dashboard?canteen=${est.id}`)
                    }
                  />
                ))}
              </div>
            )}
          </div>
        </section>

        {/* ================================================================ */}
        {/* SECTION 03: LIVE KITCHEN & SMART WALLET                          */}
        {/* ================================================================ */}
        <section className="border-t border-border bg-surface-secondary/50 py-14 sm:py-16">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <SectionHeader
              number="03"
              title="Live Kitchen & Smart Wallet"
              subtitle="Real-time Kitchen Display System (KDS) & transactional student wallet ledger."
              align="center"
            />

            <div className="mt-10 relative mx-auto max-w-3xl flex flex-col md:flex-row items-center justify-center gap-6 md:gap-0 py-4">
              {/* Left Floating Panel: Real Kitchen / Order Status */}
              <div className="w-full md:w-64 md:-mr-10 z-10 border border-border bg-card p-4 shadow-soft space-y-2.5">
                <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                    <ChefHat className="h-3.5 w-3.5 text-primary" strokeWidth={1.5} />
                    Live Kitchen
                  </span>
                  <Ticket className="h-3.5 w-3.5 text-[#d2a447]" strokeWidth={1.5} />
                </div>

                {latestOrder ? (
                  <>
                    <p className="font-display text-xl font-semibold text-foreground">
                      Order #{latestOrder.pickup_token || latestOrder.order_number}
                    </p>
                    <div className="h-1.5 w-full bg-muted overflow-hidden">
                      <div
                        className="h-full bg-[#d2a447] transition-all duration-300"
                        style={{ width: `${orderProgressPct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                      <span className="font-medium text-primary">
                        {latestOrder.status}
                      </span>
                      <span className="truncate max-w-[115px]">
                        {latestOrder.canteen_name_snapshot}
                      </span>
                    </div>
                    <Link
                      to="/customer/dashboard?tab=orders"
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline pt-1"
                    >
                      Track order progress
                      <ArrowRight className="h-3 w-3" strokeWidth={1.5} />
                    </Link>
                  </>
                ) : (
                  <>
                    <p className="font-display text-xl font-semibold text-foreground">
                      {firstLiveToken
                        ? `Token #${firstLiveToken.pickupToken}`
                        : "Real-Time Queue"}
                    </p>
                    <div className="h-1.5 w-full bg-muted overflow-hidden">
                      <div
                        className="h-full bg-primary transition-all duration-300"
                        style={{ width: `${orderProgressPct}%` }}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {readyTokensCount} ready · {preparingTokensCount} preparing
                      in kitchen
                    </p>
                    <Link
                      to={primaryOutletId ? `/pickup/${primaryOutletId}` : "/pickup"}
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline pt-1"
                    >
                      Open counter display
                      <ArrowRight className="h-3 w-3" strokeWidth={1.5} />
                    </Link>
                  </>
                )}
              </div>

              {/* Centerpiece Bowl Photograph */}
              <div className="h-60 w-60 sm:h-72 sm:w-72 shrink-0 overflow-hidden rounded-full border border-border bg-card shadow-soft">
                <img
                  src={EDITORIAL_FOOD_ASSETS.riceBowl}
                  alt="Paneer tikka masala rice bowl"
                  className="h-full w-full object-cover"
                />
              </div>

              {/* Right Floating Panel: Real Wallet Balance / Ledger */}
              <div className="w-full md:w-64 md:-ml-10 z-10 border border-border bg-card p-4 shadow-soft space-y-2.5">
                <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                    <Wallet className="h-3.5 w-3.5 text-primary" strokeWidth={1.5} />
                    Student Ledger
                  </span>
                </div>

                {isCustomer ? (
                  <>
                    <p className="font-display text-xl font-semibold text-foreground">
                      Balance: {formatINR(walletBalance)}
                    </p>
                    <p className="text-xs text-muted-foreground line-clamp-2">
                      {latestLedgerEntry
                        ? `${latestLedgerEntry.entry_type === "DEBIT" ? "-" : "+"}${formatINR(latestLedgerEntry.amount)} · ${latestLedgerEntry.description}`
                        : "Transactional ledger verified for instant refunds."}
                    </p>
                    <Link
                      to="/customer/dashboard?tab=wallet"
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline pt-1"
                    >
                      Open wallet ledger
                      <ArrowRight className="h-3 w-3" strokeWidth={1.5} />
                    </Link>
                  </>
                ) : (
                  <>
                    <p className="font-display text-xl font-semibold text-foreground">
                      Campus Wallet
                    </p>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      One-tap canteen payments, instant rejection refunds, and
                      monthly spending budgets.
                    </p>
                    <Link
                      to="/login/customer?redirect=/customer/dashboard?tab=wallet"
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline pt-1"
                    >
                      Sign in for wallet ledger
                      <ArrowRight className="h-3 w-3" strokeWidth={1.5} />
                    </Link>
                  </>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* ================================================================ */}
        {/* SECTION 04: EXPLORE POPULAR CAMPUS TASTES (LIVE DATABASE DISHES) */}
        {/* ================================================================ */}
        <section
          id="popular"
          className="border-t border-border mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-14 sm:py-16 space-y-8"
        >
          <SectionHeader
            number="04"
            title="Explore Popular Campus Tastes"
            subtitle="Student-favorite specialties prepared fresh daily across campus outlets."
            rightSlot={
              <Link
                to="/customer/dashboard"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
              >
                <span>Open interactive menu</span>
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
              </Link>
            }
          />

          {popularDishes.length === 0 ? (
            <div className="border border-border bg-card p-12 text-center space-y-2">
              <UtensilsCrossed
                className="mx-auto h-6 w-6 text-muted-foreground"
                strokeWidth={1.5}
              />
              <p className="text-sm font-medium text-foreground">
                {searchQuery
                  ? `No live dishes matched "${searchQuery}"`
                  : "Menu items appear here once an active canteen adds dishes."}
              </p>
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="text-xs font-medium text-primary underline underline-offset-4"
                >
                  Show all dishes
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {popularDishes.map((dish) => {
                const inCart = cart.find((c) => c.id === dish.id);
                return (
                  <FoodCard
                    key={dish.id}
                    item={dish}
                    canteenName={dish.outletName}
                    inCartQty={inCart?.quantity ?? 0}
                    onInspect={() =>
                      navigate(`/customer/dashboard?canteen=${dish.canteen_id}`)
                    }
                    onAdd={() => handleAddItem(dish)}
                    onUpdateQty={(qty) => updateQty(dish.id, qty)}
                  />
                );
              })}
            </div>
          )}
        </section>

        {/* ================================================================ */}
        {/* FINAL CTA: LET'S TRANSFORM CAMPUS DINING                         */}
        {/* ================================================================ */}
        <section className="border-t border-border py-14 sm:py-18 px-4 text-center">
          <div className="mx-auto max-w-xl space-y-5">
            <h2 className="font-display text-3xl sm:text-5xl font-medium uppercase tracking-[0.02em] leading-[1.05] text-foreground">
              Let&apos;s Transform
              <span className="block">Campus Dining</span>
            </h2>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              Order fresh food from your campus canteens or manage daily kitchen
              operations from one unified platform.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <Link
                to="/customer/dashboard"
                className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-6 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
              >
                <span>Browse Full Menus</span>
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
              </Link>
            </div>
          </div>
        </section>
      </main>

      <EditorialFooter />

      {/* ================================================================== */}
      {/* SLIDE-OVER EDITORIAL CART / TRAY DRAWER FOR GUEST & QUICK CHECKOUT */}
      {/* ================================================================== */}
      {cartDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-xs">
          <div
            className="flex-1"
            onClick={() => setCartDrawerOpen(false)}
          />
          <aside className="w-full max-w-md border-l border-border bg-card p-6 flex flex-col justify-between shadow-lift">
            <div className="space-y-4 overflow-y-auto">
              <div className="flex items-center justify-between border-b border-border pb-4">
                <div>
                  <h2 className="font-display text-2xl font-semibold text-foreground">
                    Your Order Tray
                  </h2>
                  {cartCanteenName && (
                    <p className="text-xs text-muted-foreground">
                      From {cartCanteenName}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setCartDrawerOpen(false)}
                  aria-label="Close tray drawer"
                  className="p-1.5 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-4 w-4" strokeWidth={1.5} />
                </button>
              </div>

              {cart.length === 0 ? (
                <div className="py-16 text-center space-y-2">
                  <ShoppingCart
                    className="mx-auto h-7 w-7 text-muted-foreground"
                    strokeWidth={1.5}
                  />
                  <p className="text-sm font-medium text-foreground">
                    Your tray is empty
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Add items from Popular Campus Tastes or browse full canteen
                    menus.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-border">
                  {cart.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between gap-3 py-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-foreground truncate">
                          {c.name}
                        </p>
                        <p className="text-muted-foreground tabular-nums">
                          {formatINR(c.price)} × {c.quantity} ={" "}
                          <span className="font-semibold text-foreground">
                            {formatINR(c.price * c.quantity)}
                          </span>
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => updateQty(c.id, c.quantity - 1)}
                          className="flex h-7 w-7 items-center justify-center border border-border hover:bg-muted"
                        >
                          <Minus className="h-3 w-3" strokeWidth={1.5} />
                        </button>
                        <span className="w-6 text-center font-medium tabular-nums">
                          {c.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateQty(c.id, c.quantity + 1)}
                          className="flex h-7 w-7 items-center justify-center border border-border hover:bg-muted"
                        >
                          <Plus className="h-3 w-3" strokeWidth={1.5} />
                        </button>
                        <button
                          type="button"
                          onClick={() => updateQty(c.id, 0)}
                          className="ml-1 text-muted-foreground hover:text-destructive"
                          aria-label={`Remove ${c.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {cart.length > 0 && (
              <div className="border-t border-border pt-4 space-y-3 text-xs">
                <div className="space-y-1.5 text-muted-foreground tabular-nums">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span className="text-foreground font-medium">
                      {formatINR(cartSubtotal)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-border pt-2 text-sm font-semibold text-foreground">
                    <span>Estimated total</span>
                    <span>{formatINR(cartTotal)}</span>
                  </div>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => clearCart()}
                    className="h-10 border border-border px-4 text-xs font-medium text-muted-foreground hover:text-destructive"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCartDrawerOpen(false);
                      navigate("/customer/dashboard?checkout=1");
                    }}
                    className="flex-1 inline-flex h-10 items-center justify-center gap-2 rounded-full bg-primary px-5 text-xs font-medium text-primary-foreground hover:opacity-90"
                  >
                    <span>Proceed to Checkout</span>
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </div>
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
