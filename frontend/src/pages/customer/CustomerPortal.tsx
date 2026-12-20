import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  UtensilsCrossed,
  Store,
  ShoppingBag,
  ShoppingCart,
  User,
  Wallet,
  Plus,
  Minus,
  Trash2,
  LogOut,
  LogIn,
  UserPlus,
  Lock,
  Search,
  MapPin,
  Clock,
  Star,
  Compass,
  CreditCard,
  ShieldCheck,
  Ticket,
  TrendingUp,
  Sun,
  Moon,
  Scale,
  Mic,
  MicOff,
  AlertTriangle,
  Download,
  X,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Receipt,
  ChevronDown,
  ChevronUp,
  Bell,
  BellOff,
  MessageSquare,
  Pencil,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import toast from "react-hot-toast";
import { apiV2, formatINR, getSocketV2, resolveMediaUrl } from "@/lib/api";
import { resolveDishPhoto } from "@/lib/dishImages";
import { OutletRow } from "@/components/editorial/OutletRow";
import { FoodCard } from "@/components/editorial/FoodCard";
import { StatusPill } from "@/components/editorial/StatusPill";
import {
  isWebPushSupported,
  subscribeCustomerWebPush,
  unsubscribeCustomerWebPush,
} from "@/lib/pushNotifications";
import { AiKitchenGuide } from "@/components/customer/AiKitchenGuide";
import { useShallow } from "zustand/react/shallow";
import { useV2Store } from "@/stores/v2Store";

type CustomerTab = "browse" | "orders" | "spending" | "wallet" | "ai" | "profile";

interface ActiveEstablishment {
  id: string;
  name: string;
  type: string;
  description: string | null;
  logo_url?: string | null;
  cover_image_url?: string | null;
  location: string | null;
  opening_time: string;
  closing_time: string;
  status?: string;
  crowd_level: string;
  crowd_count: number;
  available_items_count: number;
  total_items_count?: number;
  avg_rating?: number;
  total_reviews?: number;
}

interface CustomerReviewRecord {
  id: string;
  order_id: string;
  canteen_id: string;
  menu_item_id: string | null;
  target_type: "MENU_ITEM" | "CANTEEN";
  rating: number;
  comment: string | null;
  status: "VISIBLE" | "HIDDEN" | "REMOVED";
  manager_reply: string | null;
  replied_at: string | null;
  created_at: string;
  dish_name?: string | null;
  canteen_name?: string | null;
}

interface MenuItemRecord {
  id: string;
  canteen_id: string;
  category_id: string | null;
  category_name: string | null;
  canteen_name?: string;
  name: string;
  description: string | null;
  price: number;
  dietary_type: "VEG" | "NON_VEG" | "VEGAN" | "EGG";
  preparation_time: number;
  stock_quantity: number;
  is_available: number;
  image_url: string | null;
  avg_rating: number;
  total_reviews: number;
}

function DietaryBadge({ type }: { type: string }) {
  const isVeg = type === "VEG" || type === "VEGAN";
  const label =
    type === "NON_VEG"
      ? "Non-veg"
      : type === "VEGAN"
        ? "Vegan"
        : type === "EGG"
          ? "Egg"
          : "Veg";
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/60 px-2 py-0.5 text-xs font-normal text-muted-foreground">
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          isVeg
            ? "bg-[#16a34a] dark:bg-[#4cc38a]"
            : type === "EGG"
              ? "bg-amber-500"
              : "bg-[#dc2626] dark:bg-[#e5484d]"
        }`}
      />
      {label}
    </span>
  );
}

interface CustomerOrderRecord {
  id: string;
  order_number: string;
  token_number?: number | null;
  pickup_token?: string | null;
  canteen_id: string;
  canteen_name_snapshot: string;
  status: string;
  subtotal: number;
  tax_amount: number;
  total_amount: number;
  payment_method: string;
  payment_status: string;
  transaction_ref?: string | null;
  gateway_order_id?: string | null;
  gateway_payment_id?: string | null;
  payment_channel?: string | null;
  failure_reason?: string | null;
  paid_at?: string | null;
  rejection_reason: string | null;
  special_instructions?: string | null;
  created_at: string;
  items: Array<{
    id: string;
    menu_item_id: string;
    item_name_snapshot: string;
    unit_price_snapshot: number;
    quantity: number;
    line_total: number;
  }>;
}

function getSemanticStatusMeta(status: string): {
  label: string;
  dotClass: string;
  textClass: string;
} {
  switch (status) {
    case "READY":
      return {
        label: "Your order is ready",
        dotClass: "bg-[#16a34a] dark:bg-[#4cc38a]",
        textClass: "text-[#16a34a] dark:text-[#4cc38a]",
      };
    case "PREPARING":
      return {
        label: "Preparing",
        dotClass: "bg-primary",
        textClass: "text-primary",
      };
    case "COMPLETED":
      return {
        label: "Completed",
        dotClass: "bg-[#16a34a] dark:bg-[#4cc38a]",
        textClass: "text-muted-foreground",
      };
    case "REJECTED":
    case "CANCELLED":
      return {
        label: status === "REJECTED" ? "Declined" : "Cancelled",
        dotClass: "bg-[#dc2626] dark:bg-[#e5484d]",
        textClass: "text-[#dc2626] dark:text-[#e5484d]",
      };
    default:
      // PLACED or ACCEPTED -> Confirmed
      return {
        label: "Confirmed",
        dotClass: "bg-secondary",
        textClass: "text-foreground",
      };
  }
}

function ThermalPickupTicket({
  pickupToken,
  orderNumber,
  canteenName,
  status,
  compact = false,
}: {
  pickupToken: string;
  orderNumber?: string;
  canteenName: string;
  status: string;
  compact?: boolean;
}) {
  const meta = getSemanticStatusMeta(status);
  return (
    <div
      className={`relative rounded-xl border border-border bg-muted/50 ${
        compact ? "px-4 py-3" : "px-5 py-4"
      }`}
    >
      <div className="flex items-center justify-between gap-4">
        <div>
          <span className="text-xs text-muted-foreground">Pickup ticket</span>
          <p
            className={`font-mono font-medium tabular-nums tracking-normal text-foreground ${
              compact ? "text-xl leading-tight" : "text-2xl leading-tight mt-0.5"
            }`}
          >
            #{pickupToken}
          </p>
        </div>
        <div className="text-right">
          <span
            className={`inline-flex items-center gap-1.5 text-xs font-medium ${meta.textClass}`}
          >
            <span className={`h-2 w-2 rounded-full ${meta.dotClass}`} />
            {meta.label}
          </span>
          {orderNumber && (
            <p className="mt-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
              {orderNumber}
            </p>
          )}
        </div>
      </div>

      <div className="relative my-2.5 border-t border-dashed border-border">
        <span
          aria-hidden="true"
          className="absolute -left-5 -top-1.5 h-3 w-3 rounded-full border-r border-border bg-card"
        />
        <span
          aria-hidden="true"
          className="absolute -right-5 -top-1.5 h-3 w-3 rounded-full border-l border-border bg-card"
        />
      </div>

      <p className="text-xs text-muted-foreground">
        Collect at <span className="font-medium text-foreground">{canteenName}</span> counter when called
      </p>
    </div>
  );
}

const ORDER_STEPS = ["PLACED", "ACCEPTED", "PREPARING", "READY", "COMPLETED"];

export function CustomerPortal() {
  const {
    user,
    logout,
    theme,
    toggleTheme,
    cart,
    cartCanteenId,
    cartCanteenName,
    addToCart,
    updateQty,
    clearCart,
  } = useV2Store(
    useShallow((s) => ({
      user: s.user,
      logout: s.logout,
      theme: s.theme,
      toggleTheme: s.toggleTheme,
      cart: s.cart,
      cartCanteenId: s.cartCanteenId,
      cartCanteenName: s.cartCanteenName,
      addToCart: s.addToCart,
      updateQty: s.updateQty,
      clearCart: s.clearCart,
    }))
  );
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const isGuest = !user || user.role !== "CUSTOMER";

  const [tab, setTab] = useState<CustomerTab>("browse");
  const [authPromptModal, setAuthPromptModal] = useState<{
    open: boolean;
    reason: string;
  }>({ open: false, reason: "" });
  const [search, setSearch] = useState("");
  const [menuSearch, setMenuSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [dietFilter, setDietFilter] = useState("ALL");
  const [maxPriceFilter, setMaxPriceFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [selectedCanteenId, setSelectedCanteenId] = useState<string | null>(
    null
  );
  const [detailDish, setDetailDish] = useState<MenuItemRecord | null>(null);
  const [receiptOrder, setReceiptOrder] = useState<CustomerOrderRecord | null>(
    null
  );
  const [showCampusMap, setShowCampusMap] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<"CASH" | "WALLET">("CASH");
  const [specialInstructions, setSpecialInstructions] = useState("");
  const [placingOrder, setPlacingOrder] = useState(false);
  const [checkoutIdemKey, setCheckoutIdemKey] = useState<string>(
    () => `v2-idem-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );

  // V1 Price Comparison & Voice-Assisted Ordering Modals
  const [compareModalOpen, setCompareModalOpen] = useState(false);
  const [compareKeyword, setCompareKeyword] = useState("Sandwich");
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [voiceTranscript, setVoiceTranscript] = useState("");

  // Review state
  const [reviewOrder, setReviewOrder] = useState<{
    reviewId?: string;
    orderId: string;
    canteenId: string;
    targetType: "MENU_ITEM" | "CANTEEN";
    menuItemId?: string | null;
    dishName: string;
  } | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [showOutletReviews, setShowOutletReviews] = useState(false);

  // Wallet Topup
  const [topupAmount, setTopupAmount] = useState("500");
  const [toppingUp, setToppingUp] = useState(false);
  const [topupIdemKey, setTopupIdemKey] = useState(
    () => `v2-topup-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );

  // Spending Analytics & Monthly Budget State (Section 7)
  const nowMonth = new Date().toISOString().slice(0, 7);
  const [selectedMonth, setSelectedMonth] = useState(nowMonth);
  const [customStartDate, setCustomStartDate] = useState("");
  const [customEndDate, setCustomEndDate] = useState("");
  const [budgetLimitInput, setBudgetLimitInput] = useState("3000");
  const [alertThresholdInput, setAlertThresholdInput] = useState<number>(75);
  const [restrictSpendingInput, setRestrictSpendingInput] = useState(false);
  const [budgetEnabledInput, setBudgetEnabledInput] = useState(true);
  const [savingBudget, setSavingBudget] = useState(false);

  // Profile & Dietary Preferences Form
  const [profileName, setProfileName] = useState(user?.fullName || "");
  const [profilePhone, setProfilePhone] = useState(user?.phone || "");
  const [prefDiet, setPrefDiet] = useState<"VEG" | "NON_VEG" | "VEGAN" | "EGG">(
    "VEG"
  );
  const [prefSpice, setPrefSpice] = useState("3");
  const [prefAllergies, setPrefAllergies] = useState("");

  useEffect(() => {
    const socket = getSocketV2();
    const refreshLive = () => {
      void queryClient.invalidateQueries({
        queryKey: ["v2-public-establishments"],
      });
      void queryClient.invalidateQueries({ queryKey: ["v2-public-menu"] });
      void queryClient.invalidateQueries({ queryKey: ["v2-customer-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["v2-customer-wallet"] });
      void queryClient.invalidateQueries({
        queryKey: ["v2-customer-spending"],
      });
    };
    socket.on("establishment:updated", refreshLive);
    socket.on("menu:updated", refreshLive);
    socket.on(
      "order:updated",
      (payload: { orderNumber?: string; status?: string }) => {
        if (payload?.orderNumber) {
          toast.success(
            `Order #${payload.orderNumber} is now ${payload.status}!`
          );
        }
        refreshLive();
      }
    );
    return () => {
      socket.off("establishment:updated", refreshLive);
      socket.off("menu:updated", refreshLive);
      socket.off("order:updated", refreshLive);
    };
  }, [queryClient]);

  const establishmentsQuery = useQuery<ActiveEstablishment[]>({
    queryKey: ["v2-public-establishments", search, typeFilter],
    queryFn: async () =>
      (
        await apiV2.get("/public/establishments", {
          params: {
            ...(search ? { search } : {}),
            ...(typeFilter !== "ALL" ? { type: typeFilter } : {}),
          },
        })
      ).data.data,
  });

  const activeCanteenId =
    selectedCanteenId || establishmentsQuery.data?.[0]?.id || null;

  const menuQuery = useQuery({
    queryKey: ["v2-public-menu", activeCanteenId],
    enabled: !!activeCanteenId,
    queryFn: async () =>
      (await apiV2.get(`/public/establishments/${activeCanteenId}/menu`)).data
        .data,
  });

  const compareMenuQuery = useQuery<MenuItemRecord[]>({
    queryKey: ["v2-compare-menu", compareKeyword],
    enabled: compareModalOpen,
    queryFn: async () =>
      (
        await apiV2.get("/public/menu/compare", {
          params: { q: compareKeyword },
        })
      ).data.data,
  });

  const ordersQuery = useQuery({
    queryKey: ["v2-customer-orders", user?.id],
    enabled: !isGuest,
    queryFn: async () => (await apiV2.get("/customer/orders")).data.data,
    refetchInterval: 8000,
  });

  const walletQuery = useQuery({
    queryKey: ["v2-customer-wallet", user?.id],
    enabled: !isGuest,
    queryFn: async () => (await apiV2.get("/customer/wallet")).data.data,
  });

  const spendingQuery = useQuery({
    queryKey: [
      "v2-customer-spending",
      user?.id,
      selectedMonth,
      customStartDate,
      customEndDate,
    ],
    enabled: !isGuest,
    queryFn: async () =>
      (
        await apiV2.get("/customer/spending-analytics", {
          params: {
            month: selectedMonth,
            ...(customStartDate && customEndDate
              ? { startDate: customStartDate, endDate: customEndDate }
              : {}),
          },
        })
      ).data.data,
  });

  const aiRecsQuery = useQuery<MenuItemRecord[]>({
    queryKey: ["v2-ai-recommendations", user?.id],
    enabled: !isGuest,
    queryFn: async () => (await apiV2.get("/ai/recommendations")).data.data,
  });

  const pushStatusQuery = useQuery<{
    enabled: boolean;
    activeSubscriptionsCount: number;
  }>({
    queryKey: ["v2-customer-push-status", user?.id],
    enabled: !isGuest,
    queryFn: async () => (await apiV2.get("/customer/push/status")).data.data,
  });

  const myReviewsQuery = useQuery<CustomerReviewRecord[]>({
    queryKey: ["v2-customer-reviews-mine", user?.id],
    enabled: !isGuest,
    queryFn: async () => (await apiV2.get("/customer/reviews/mine")).data.data,
  });

  const detailDishReviewsQuery = useQuery<{
    avgRating: number;
    totalReviews: number;
    reviews: Array<{
      id: string;
      rating: number;
      comment: string | null;
      customer_name: string;
      manager_reply: string | null;
      replied_at: string | null;
      created_at: string;
    }>;
  }>({
    queryKey: ["v2-public-dish-reviews", detailDish?.id],
    enabled: Boolean(detailDish?.id),
    queryFn: async () =>
      (await apiV2.get(`/public/menu/${detailDish!.id}/reviews`)).data.data,
  });

  const outletReviewsQuery = useQuery<{
    avgRating: number;
    totalReviews: number;
    reviews: Array<{
      id: string;
      target_type: "MENU_ITEM" | "CANTEEN";
      dish_name: string | null;
      rating: number;
      comment: string | null;
      customer_name: string;
      manager_reply: string | null;
      replied_at: string | null;
      created_at: string;
    }>;
  }>({
    queryKey: ["v2-public-canteen-reviews", activeCanteenId],
    enabled: Boolean(activeCanteenId && showOutletReviews),
    queryFn: async () =>
      (await apiV2.get(`/public/establishments/${activeCanteenId}/reviews`)).data
        .data,
  });

  const [pushBusy, setPushBusy] = useState(false);
  const handleEnablePush = async () => {
    setPushBusy(true);
    try {
      const res = await subscribeCustomerWebPush();
      if (res.ok) {
        toast.success("Browser push alerts enabled for order updates");
      } else {
        toast.error(res.reason || "Could not enable push alerts.");
      }
      await queryClient.invalidateQueries({
        queryKey: ["v2-customer-push-status"],
      });
    } catch {
      toast.error("Push registration failed. In-app updates remain active.");
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisablePush = async () => {
    setPushBusy(true);
    try {
      await unsubscribeCustomerWebPush();
      toast.success("Browser push alerts disabled");
      await queryClient.invalidateQueries({
        queryKey: ["v2-customer-push-status"],
      });
    } catch {
      toast.error("Could not update notification settings.");
    } finally {
      setPushBusy(false);
    }
  };

  useEffect(() => {
    const requestedTab = searchParams.get("tab") as CustomerTab | null;
    const requestedCanteen = searchParams.get("canteen");
    const requestedSearch = searchParams.get("search");
    let changed = false;
    const nextParams = new URLSearchParams(searchParams);

    if (requestedCanteen) {
      setSelectedCanteenId(requestedCanteen);
      setCategoryFilter("ALL");
      setTab("browse");
      nextParams.delete("canteen");
      changed = true;
    }

    if (requestedSearch) {
      setMenuSearch(requestedSearch);
      setTab("browse");
      nextParams.delete("search");
      changed = true;
    }

    if (
      requestedTab &&
      ["browse", "orders", "spending", "wallet", "ai", "profile"].includes(
        requestedTab
      )
    ) {
      if (!isGuest || requestedTab === "browse") {
        setTab(requestedTab);
      } else {
        setAuthPromptModal({
          open: true,
          reason:
            "Sign in with your campus email to open your live orders, spending analytics, and digital wallet ledger.",
        });
      }
      nextParams.delete("tab");
      changed = true;
    }

    if (changed) {
      setSearchParams(nextParams, { replace: true });
    }
  }, [searchParams, setSearchParams, isGuest]);

  useEffect(() => {
    if (user?.fullName) setProfileName(user.fullName);
    if (user?.phone !== undefined) setProfilePhone(user.phone || "");
  }, [user?.fullName, user?.phone]);

  useEffect(() => {
    if (searchParams.get("checkout") === "1") {
      setTab("browse");
      if (cart.length > 0) {
        setMobileCartOpen(true);
      }
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("checkout");
      setSearchParams(nextParams, { replace: true });
    }
  }, [searchParams, setSearchParams, cart.length]);

  // Sync budget & preferences form when spending analytics loads
  useEffect(() => {
    const b = spendingQuery.data?.budget;
    const p = spendingQuery.data?.preferences;
    if (b) {
      setBudgetLimitInput(String(b.monthlyLimit ?? 3000));
      setAlertThresholdInput(Number(b.alertThresholdPct ?? 75));
      setRestrictSpendingInput(Boolean(b.restrictSpending));
      setBudgetEnabledInput(Boolean(b.isEnabled));
    }
    if (p) {
      if (p.dietaryType) setPrefDiet(p.dietaryType);
      if (p.spiceLevel) setPrefSpice(String(p.spiceLevel));
      if (p.allergies !== undefined) setPrefAllergies(p.allergies || "");
    }
  }, [spendingQuery.data]);

  const cartSubtotal = cart.reduce((s, i) => s + i.price * i.quantity, 0);
  const cartDiscount = 0;
  const cartTotal = Number((cartSubtotal - cartDiscount).toFixed(2));
  const cartItemCount = cart.reduce((s, i) => s + i.quantity, 0);

  const invalidateCustomerOrderQueries = async () => {
    await queryClient.invalidateQueries({ queryKey: ["v2-customer-orders"] });
    await queryClient.invalidateQueries({ queryKey: ["v2-customer-wallet"] });
    await queryClient.invalidateQueries({ queryKey: ["v2-customer-spending"] });
    await queryClient.invalidateQueries({ queryKey: ["v2-public-menu"] });
  };

  const handleAddItemToTray = (item: {
    id: string;
    canteenId: string;
    canteenName: string;
    name: string;
    price: number;
    dietaryType: string;
    imageUrl?: string | null;
  }) => {
    const result = addToCart(item);
    setCheckoutIdemKey(
      `v2-idem-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    );
    if (result.status === "SWITCHED_OUTLET") {
      toast(
        `Switched tray from ${result.previousCanteenName} to ${item.canteenName} and added ${item.name}`,
        { duration: 3500 }
      );
    } else {
      toast.success(`Added ${item.name} to tray`);
    }
  };

  const handleCheckout = async () => {
    if (!cartCanteenId || cart.length === 0 || placingOrder) return;
    if (isGuest) {
      setMobileCartOpen(false);
      setAuthPromptModal({
        open: true,
        reason:
          "Please sign in or create a customer account to place your order. Your tray items and quantities are saved and will be ready for checkout immediately after authentication.",
      });
      return;
    }
    setPlacingOrder(true);
    try {
      const res = await apiV2.post("/customer/orders", {
        canteenId: cartCanteenId,
        items: cart.map((c) => ({ menuItemId: c.id, quantity: c.quantity })),
        paymentMethod,
        specialInstructions: specialInstructions.trim() || null,
        idempotencyKey: checkoutIdemKey,
      });

      clearCart({ skipServerSync: true });
      setSpecialInstructions("");
      setMobileCartOpen(false);
      setCheckoutIdemKey(
        `v2-idem-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      );
      toast.success(
        `${res.data.message} Show your pickup token at the outlet counter!`
      );
      setTab("orders");
      await invalidateCustomerOrderQueries();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Order checkout failed.";
      toast.error(msg);
    } finally {
      setPlacingOrder(false);
    }
  };

  const handleTopup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (toppingUp) return;
    setToppingUp(true);
    try {
      const res = await apiV2.post("/customer/wallet/topup", {
        amount: Number(topupAmount),
        idempotencyKey: topupIdemKey,
      });
      setTopupIdemKey(
        `v2-topup-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      );
      toast.success(res.data.message);
      await queryClient.invalidateQueries({ queryKey: ["v2-customer-wallet"] });
    } catch {
      toast.error("Wallet top-up failed.");
    } finally {
      setToppingUp(false);
    }
  };

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBudget(true);
    try {
      const res = await apiV2.put("/customer/budget", {
        monthYear: selectedMonth,
        monthlyLimit: Number(budgetLimitInput),
        alertThresholdPct: alertThresholdInput,
        restrictSpending: restrictSpendingInput,
        isEnabled: budgetEnabledInput,
        dietaryType: prefDiet,
        spiceLevel: Number(prefSpice),
        allergies: prefAllergies,
      });
      toast.success(res.data.message);
      await queryClient.invalidateQueries({
        queryKey: ["v2-customer-spending"],
      });
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Failed to save budget settings.";
      toast.error(msg);
    } finally {
      setSavingBudget(false);
    }
  };

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiV2.patch("/auth/customer/profile", {
        fullName: profileName,
        phone: profilePhone,
      });
      await apiV2.put("/customer/budget", {
        monthYear: selectedMonth,
        monthlyLimit: Number(budgetLimitInput),
        alertThresholdPct: alertThresholdInput,
        restrictSpending: restrictSpendingInput,
        isEnabled: budgetEnabledInput,
        dietaryType: prefDiet,
        spiceLevel: Number(prefSpice),
        allergies: prefAllergies,
      });
      toast.success("Customer profile & dietary preferences saved!");
      await queryClient.invalidateQueries({
        queryKey: ["v2-customer-spending"],
      });
    } catch {
      toast.error("Failed to update profile.");
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewOrder) return;
    try {
      if (reviewOrder.reviewId) {
        await apiV2.put(`/customer/reviews/${reviewOrder.reviewId}`, {
          rating: reviewRating,
          comment: reviewComment,
        });
        toast.success("Your review has been updated.");
      } else {
        await apiV2.post("/customer/reviews", {
          orderId: reviewOrder.orderId,
          canteenId: reviewOrder.canteenId,
          targetType: reviewOrder.targetType,
          menuItemId:
            reviewOrder.targetType === "MENU_ITEM"
              ? reviewOrder.menuItemId
              : null,
          rating: reviewRating,
          comment: reviewComment,
        });
        toast.success("Thank you! Your review is now live.");
      }
      setReviewOrder(null);
      setReviewComment("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["v2-customer-reviews-mine"] }),
        queryClient.invalidateQueries({ queryKey: ["v2-public-menu"] }),
        queryClient.invalidateQueries({ queryKey: ["v2-public-establishments"] }),
        queryClient.invalidateQueries({ queryKey: ["v2-public-dish-reviews"] }),
        queryClient.invalidateQueries({ queryKey: ["v2-public-canteen-reviews"] }),
      ]);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Could not submit review.";
      toast.error(msg);
    }
  };

  const handleDeleteReview = async (reviewId: string) => {
    try {
      await apiV2.delete(`/customer/reviews/${reviewId}`);
      toast.success("Review removed.");
      setReviewOrder(null);
      setReviewComment("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["v2-customer-reviews-mine"] }),
        queryClient.invalidateQueries({ queryKey: ["v2-public-menu"] }),
        queryClient.invalidateQueries({ queryKey: ["v2-public-establishments"] }),
        queryClient.invalidateQueries({ queryKey: ["v2-public-dish-reviews"] }),
        queryClient.invalidateQueries({ queryKey: ["v2-public-canteen-reviews"] }),
      ]);
    } catch {
      toast.error("Could not delete review.");
    }
  };

  // Voice-Assisted Search (V1 Feature Migration)
  const startVoiceSearch = () => {
    const SpeechRecognitionCtor =
      (
        window as unknown as {
          SpeechRecognition?: unknown;
          webkitSpeechRecognition?: unknown;
        }
      ).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: unknown })
        .webkitSpeechRecognition;

    if (!SpeechRecognitionCtor) {
      toast.error(
        "Browser speech recognition not supported — type your dish or budget below."
      );
      return;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const recognition = new (SpeechRecognitionCtor as any)();
    recognition.lang = "en-IN";
    recognition.interimResults = false;
    setIsListening(true);
    recognition.onresult = (event: {
      results: Array<Array<{ transcript: string }>>;
    }) => {
      const spoken = event.results[0]?.[0]?.transcript ?? "";
      setVoiceTranscript(spoken);
      setIsListening(false);
      setMenuSearch(spoken.replace(/under|rupees|order|show|me/gi, "").trim());
    };
    recognition.onerror = () => setIsListening(false);
    recognition.onend = () => setIsListening(false);
    recognition.start();
  };

  const handleExportSpendingCsv = () => {
    const daily = spendingQuery.data?.dailyBreakdown ?? [];
    const rows = [
      ["Date", "Orders", "Net Spent (INR)"],
      ...daily.map((d: { date: string; orders: number; amount: number }) => [
        d.date,
        String(d.orders),
        String(d.amount),
      ]),
    ];
    const csv = rows.map((r) => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `campteen-spending-${selectedMonth}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Downloaded spending report (CSV)");
  };

  const establishments = establishmentsQuery.data ?? [];
  const selectedEst = menuQuery.data?.establishment;
  const categories = menuQuery.data?.categories ?? [];
  const rawMenuItems: MenuItemRecord[] = menuQuery.data?.items ?? [];

  const filteredMenuItems = rawMenuItems.filter((item) => {
    if (dietFilter !== "ALL" && item.dietary_type !== dietFilter) return false;
    if (categoryFilter !== "ALL" && item.category_id !== categoryFilter)
      return false;
    if (maxPriceFilter && Number(item.price) > Number(maxPriceFilter))
      return false;
    if (
      menuSearch.trim() &&
      !item.name.toLowerCase().includes(menuSearch.trim().toLowerCase()) &&
      !(item.description || "")
        .toLowerCase()
        .includes(menuSearch.trim().toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  const orders = ordersQuery.data ?? [];
  const activeOrdersCount = orders.filter((o: { status: string }) =>
    ["PLACED", "ACCEPTED", "PREPARING", "READY"].includes(o.status)
  ).length;
  const walletBalance = Number(walletQuery.data?.walletBalance ?? 0);
  const spending = spendingQuery.data;
  const budget = spending?.budget;

  const navItems: Array<{
    id: CustomerTab;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
    badge?: number;
    requiresAuth?: boolean;
  }> = [
    { id: "browse", label: "Menu", shortLabel: "Menu", icon: Store },
    {
      id: "orders",
      label: "Orders",
      shortLabel: "Orders",
      icon: ShoppingBag,
      badge: activeOrdersCount,
      requiresAuth: true,
    },
    {
      id: "spending",
      label: "Budget",
      shortLabel: "Budget",
      icon: TrendingUp,
      requiresAuth: true,
    },
    {
      id: "wallet",
      label: "Wallet",
      shortLabel: "Wallet",
      icon: Wallet,
      requiresAuth: true,
    },
    {
      id: "ai",
      label: "Food guide",
      shortLabel: "Guide",
      icon: Compass,
      requiresAuth: true,
    },
    {
      id: "profile",
      label: "Account",
      shortLabel: "Account",
      icon: User,
      requiresAuth: true,
    },
  ];

  const visibleNavItems = isGuest
    ? navItems.filter((item) => !item.requiresAuth)
    : navItems;

  const studentPicks = rawMenuItems
    .filter((item) => item.is_available === 1 && item.stock_quantity > 0)
    .slice()
    .sort((a, b) => {
      const rDiff = Number(b.avg_rating || 0) - Number(a.avg_rating || 0);
      if (rDiff !== 0) return rDiff;
      const revDiff = Number(b.total_reviews || 0) - Number(a.total_reviews || 0);
      if (revDiff !== 0) return revDiff;
      return Number(a.preparation_time || 10) - Number(b.preparation_time || 10);
    })
    .slice(0, 3);

  const handleSelectTab = (targetTab: CustomerTab) => {
    if (isGuest && targetTab !== "browse") {
      setAuthPromptModal({
        open: true,
        reason:
          "Sign in with your college email to track live orders, manage your dining wallet, and view past receipts.",
      });
      return;
    }
    setTab(targetTab);
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-4 sm:gap-4 sm:px-6">
          <Link to="/" className="flex flex-col leading-none min-w-0 shrink-0">
            <span className="truncate font-display text-xl font-semibold uppercase tracking-[0.08em] text-foreground">
              Campteen
            </span>
            <span className="hidden sm:block text-[10px] uppercase tracking-[0.16em] text-muted-foreground mt-0.5">
              Campus Canteen Portal
            </span>
          </Link>

          {/* Desktop Navigation — progressive disclosure based on sign-in state */}
          <nav
            aria-label="Customer navigation"
            className="hidden lg:flex items-center gap-1"
          >
            <Link
              to="/"
              className="inline-flex h-9 shrink-0 items-center px-3 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
            >
              Overview
            </Link>
            {visibleNavItems.map(({ id, label, icon: Icon, badge }) => (
              <button
                key={id}
                type="button"
                onClick={() => handleSelectTab(id)}
                className={`inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-xs font-medium transition-colors duration-150 ease-unslop ${
                  tab === id
                    ? "border-b-2 border-primary text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                <span>{label}</span>
                {badge ? (
                  <span className="ml-0.5 rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-primary-foreground">
                    {badge}
                  </span>
                ) : null}
              </button>
            ))}
            <Link
              to="/pickup"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-xs font-medium text-muted-foreground transition-colors duration-150 ease-unslop hover:text-foreground"
            >
              <Ticket className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
              <span>Pickup board</span>
            </Link>
          </nav>

          {/* Right Actions */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setMobileCartOpen(true)}
              aria-label="Open order tray"
              className="relative flex h-9 shrink-0 items-center gap-2 border border-border bg-card px-3 sm:px-3.5 text-xs font-medium text-foreground transition-colors duration-150 ease-unslop hover:border-primary/40"
            >
              <ShoppingCart className="h-4 w-4 text-primary" strokeWidth={1.5} />
              <span className="hidden sm:inline tabular-nums">
                {formatINR(cartTotal)}
              </span>
              {cartItemCount > 0 && (
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-medium tabular-nums text-primary-foreground">
                  {cartItemCount}
                </span>
              )}
            </button>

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

            {isGuest ? (
              <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                <Link
                  to="/login/customer"
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap px-2.5 sm:px-3 text-xs font-medium text-foreground transition-colors duration-150 ease-unslop hover:text-primary"
                >
                  <LogIn className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                  <span>Sign in</span>
                </Link>
                <Link
                  to="/register/customer"
                  className="hidden sm:inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground transition-opacity duration-150 ease-unslop hover:opacity-90"
                >
                  <UserPlus className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                  <span>Register</span>
                </Link>
              </div>
            ) : (
              <button
                type="button"
                onClick={async () => {
                  await logout();
                  navigate("/");
                }}
                className="flex h-9 w-9 shrink-0 items-center justify-center border border-border bg-card text-muted-foreground transition-colors duration-150 ease-unslop hover:text-destructive"
                title="Sign out"
              >
                <LogOut className="h-4 w-4" strokeWidth={1.5} />
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 pb-24 sm:px-6 lg:pb-12">
        {/* Monthly Budget Alert Banner */}
        {budget?.isEnabled &&
          budget?.alertLevel &&
          budget.alertLevel !== "NORMAL" && (
            <div
              className={`mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 text-xs ${
                budget.alertLevel === "LIMIT_REACHED"
                  ? "border-destructive/30 bg-destructive/10 text-foreground"
                  : "border-primary/30 bg-primary/10 text-foreground"
              }`}
            >
              <div className="flex items-center gap-3">
                <AlertTriangle
                  className={`h-4 w-4 shrink-0 ${
                    budget.alertLevel === "LIMIT_REACHED"
                      ? "text-destructive"
                      : "text-primary"
                  }`}
                  strokeWidth={1.5}
                />
                <div>
                  <p className="font-medium text-foreground">
                    {budget.alertLevel === "LIMIT_REACHED"
                      ? `Monthly budget reached (${budget.consumedPct}% of ${formatINR(
                          budget.monthlyLimit
                        )})`
                      : `Monthly budget at ${budget.consumedPct}% of ${formatINR(
                          budget.monthlyLimit
                        )}`}
                  </p>
                  <p className="mt-0.5 text-muted-foreground tabular-nums">
                    Spent {formatINR(budget.spent)} • Remaining{" "}
                    {formatINR(budget.remaining)} •{" "}
                    {budget.restrictSpending
                      ? "Strict spending cap active"
                      : "Informational alert only"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTab("spending")}
                className="h-8 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors duration-150 ease-unslop hover:bg-muted"
              >
                Manage budget
              </button>
            </div>
          )}

        {/* ================================================================= */}
        {/* TAB 1: FOOD DISCOVERY, CAMPUS CANTEENS & ORDER TRAY               */}
        {/* ================================================================= */}
        {tab === "browse" && (
          <div className="space-y-8">
            {/* Editorial Campus Menus Hero Band */}
            <div className="border-b border-border pb-6 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
              <div className="space-y-2 max-w-xl">
                <p className="editorial-kicker">
                  01 · Campus Menus &amp; Counter Pickup
                </p>
                <h1 className="font-display text-3xl sm:text-4xl font-medium uppercase tracking-[0.02em] leading-tight text-foreground">
                  {user?.fullName
                    ? `Welcome Back, ${user.fullName.split(" ")[0]}`
                    : "Explore Campus Menus"}
                </h1>
                <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                  Select an active canteen below to browse today&apos;s fresh
                  dishes, customize kitchen notes, and pay seamlessly.
                </p>
              </div>

              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                <div className="relative flex-1 sm:w-64">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground"
                    strokeWidth={1.5}
                  />
                  <input
                    type="search"
                    value={menuSearch}
                    onChange={(e) => setMenuSearch(e.target.value)}
                    placeholder="Search dosa, chai, rice bowls..."
                    aria-label="Search dishes in menu"
                    className="h-10 w-full border border-input bg-card pl-9 pr-3 text-xs sm:text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                  />
                </div>
                <div className="flex flex-wrap border border-border bg-card">
                  {[
                    { id: "ALL", label: "All" },
                    { id: "CANTEEN", label: "Canteens" },
                    { id: "CAFE", label: "Cafes" },
                    { id: "FOOD_STALL", label: "Stalls" },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTypeFilter(t.id)}
                      className={`h-9 px-3 text-xs transition-colors duration-150 ease-unslop ${
                        typeFilter === t.id
                          ? "bg-primary font-medium text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Left 8 Columns: Around Your Campus + Something Students Love + Today's Menu */}
              <div className="space-y-6 lg:col-span-8">
                {establishments.length === 0 ? (
                  <div className="rounded-xl border border-border bg-card p-12 text-center">
                    <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground">
                      <Store className="h-5 w-5" strokeWidth={1.5} />
                    </div>
                    <h2 className="mt-4 text-base font-medium text-foreground">
                      No campus canteens open right now
                    </h2>
                    <p className="mt-1 text-xs text-muted-foreground max-w-md mx-auto">
                      Registered canteens and cafes will appear here as soon as they open for the day.
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Available Campus Canteens */}
                    <section className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                        <div className="flex items-baseline gap-2.5">
                          <h2 className="font-display text-2xl font-medium uppercase tracking-[0.02em] text-foreground">
                            02 · Campus Outlets
                          </h2>
                          <span className="text-xs text-muted-foreground">
                            {establishments.length}{" "}
                            {establishments.length === 1 ? "canteen" : "places"}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                          <button
                            type="button"
                            onClick={() => setShowCampusMap((v) => !v)}
                            className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
                          >
                            <MapPin className="h-3.5 w-3.5" strokeWidth={1.5} />
                            {showCampusMap ? "Hide map" : "Campus map"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setCompareModalOpen(true)}
                            className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
                          >
                            <Scale className="h-3.5 w-3.5" strokeWidth={1.5} />
                            Compare prices
                          </button>
                          <button
                            type="button"
                            onClick={() => setVoiceModalOpen(true)}
                            className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
                          >
                            <Mic className="h-3.5 w-3.5" strokeWidth={1.5} />
                            Voice search
                          </button>
                        </div>
                      </div>

                      <div>
                        {establishments.map((est) => (
                          <OutletRow
                            key={est.id}
                            outlet={est}
                            isActive={est.id === activeCanteenId}
                            onSelect={() => {
                              setSelectedCanteenId(est.id);
                              setCategoryFilter("ALL");
                            }}
                          />
                        ))}
                      </div>

                      {/* Collapsible Campus Map */}
                      {showCampusMap && (
                        <div className="rounded-xl border border-border bg-card p-4 space-y-3">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-foreground">
                              Campus map
                            </span>
                            <span className="text-muted-foreground">
                              Tap a canteen to view its menu
                            </span>
                          </div>
                          <div className="relative h-44 w-full overflow-hidden rounded-lg border border-border bg-muted/40">
                            {establishments.map((est, idx) => {
                              const active = est.id === activeCanteenId;
                              const leftPct = 18 + ((idx * 23) % 68);
                              const topPct = 24 + ((idx * 31) % 55);
                              const dotColor =
                                est.crowd_level === "HIGH"
                                  ? "bg-[#dc2626] dark:bg-[#e5484d]"
                                  : est.crowd_level === "MEDIUM"
                                    ? "bg-primary"
                                    : "bg-[#16a34a] dark:bg-[#4cc38a]";
                              return (
                                <button
                                  key={est.id}
                                  type="button"
                                  onClick={() => {
                                    setSelectedCanteenId(est.id);
                                    setCategoryFilter("ALL");
                                  }}
                                  style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                                  className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-lg border px-3 py-1.5 text-left transition-colors duration-150 ease-unslop ${
                                    active
                                      ? "border-primary bg-card text-foreground z-20"
                                      : "border-border bg-card/95 text-muted-foreground hover:text-foreground"
                                  }`}
                                >
                                  <div className="flex items-center gap-1.5">
                                    <span className={`h-2 w-2 rounded-full ${dotColor}`} />
                                    <span className="text-xs font-medium text-foreground">
                                      {est.name}
                                    </span>
                                  </div>
                                  <div className="font-mono text-[11px] tabular-nums text-muted-foreground">
                                    {est.available_items_count} items
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </section>

                    {/* Something Students Love — Popular Available Picks */}
                    {selectedEst &&
                      studentPicks.length > 0 &&
                      !menuSearch.trim() &&
                      categoryFilter === "ALL" &&
                      dietFilter === "ALL" &&
                      !maxPriceFilter && (
                        <section className="space-y-3 pt-2">
                          <div className="flex items-baseline justify-between gap-2 border-b border-border pb-2.5">
                            <h2 className="font-display text-xl font-medium uppercase tracking-[0.02em] text-foreground">
                              Quick Campus Picks
                            </h2>
                            <span className="text-xs text-muted-foreground">
                              Popular at {selectedEst.name}
                            </span>
                          </div>
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            {studentPicks.map((item) => {
                              const inCart = cart.find((c) => c.id === item.id);
                              return (
                                <div
                                  key={`pick-${item.id}`}
                                  className="flex items-center gap-3 border border-border bg-card p-3 transition-colors duration-150 hover:border-primary/40"
                                >
                                  <img
                                    src={resolveDishPhoto(
                                      item.image_url,
                                      item.name,
                                      item.category_name
                                    )}
                                    alt={item.name}
                                    onClick={() => setDetailDish(item)}
                                    className="h-14 w-14 shrink-0 cursor-pointer rounded-full object-cover border border-border"
                                  />
                                  <div className="flex-1 min-w-0">
                                    <div className="flex items-center justify-between gap-1 text-[10px] text-muted-foreground uppercase tracking-wider">
                                      <span>~{item.preparation_time} min</span>
                                      <span className="font-semibold text-foreground">
                                        {formatINR(item.price)}
                                      </span>
                                    </div>
                                    <h3
                                      onClick={() => setDetailDish(item)}
                                      className="mt-0.5 cursor-pointer font-display text-base font-semibold text-foreground hover:text-primary truncate"
                                    >
                                      {item.name}
                                    </h3>
                                    <div className="mt-1.5">
                                      {inCart ? (
                                        <span className="text-[11px] font-medium text-primary">
                                          {inCart.quantity} in tray
                                        </span>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleAddItemToTray({
                                              id: item.id,
                                              canteenId: selectedEst.id,
                                              canteenName: selectedEst.name,
                                              name: item.name,
                                              price: Number(item.price),
                                              dietaryType: item.dietary_type,
                                              imageUrl: item.image_url,
                                            })
                                          }
                                          className="inline-flex h-7 items-center gap-1 rounded-full bg-primary px-3 text-[11px] font-medium text-primary-foreground transition-opacity hover:opacity-90"
                                        >
                                          <Plus className="h-3 w-3" strokeWidth={1.75} />
                                          Add
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </section>
                      )}

                    {/* Selected Canteen — Today's Menu */}
                    {selectedEst && (
                      <section className="space-y-5 pt-3">
                        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
                          <div>
                            <div className="flex flex-wrap items-center gap-2.5">
                              <h2 className="font-display text-2xl sm:text-3xl font-medium uppercase tracking-[0.02em] text-foreground">
                                03 · {selectedEst.name} Menu
                              </h2>
                              <StatusPill tone="open" showDot>
                                Open
                              </StatusPill>
                              <button
                                type="button"
                                onClick={() => setShowOutletReviews(true)}
                                className="inline-flex items-center gap-1 border border-border bg-card px-2.5 py-0.5 text-xs text-foreground transition-colors duration-150 ease-unslop hover:border-primary/40"
                              >
                                <Star
                                  className="h-3 w-3 fill-[#d2a447] text-[#d2a447]"
                                  strokeWidth={1.5}
                                />
                                <span className="tabular-nums font-medium">
                                  {Number(selectedEst.avg_rating || 0) > 0
                                    ? Number(selectedEst.avg_rating).toFixed(1)
                                    : "Reviews"}
                                </span>
                                <span className="text-muted-foreground">
                                  ({selectedEst.total_reviews || 0})
                                </span>
                              </button>
                            </div>
                            <p className="mt-1.5 text-xs text-muted-foreground">
                              {selectedEst.location || "Campus dining"} ·{" "}
                              <span className="tabular-nums">
                                {selectedEst.opening_time}–{selectedEst.closing_time}
                              </span>
                              {" · "}
                              <Link
                                to={`/pickup/${selectedEst.id}`}
                                className="text-primary hover:underline font-medium"
                              >
                                Live pickup tokens
                              </Link>
                            </p>
                          </div>

                          {/* Simple Dietary & Budget Filters */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            {["ALL", "VEG", "NON_VEG", "VEGAN"].map((d) => {
                              const label =
                                d === "ALL"
                                  ? "All"
                                  : d === "NON_VEG"
                                    ? "Non-veg"
                                    : d === "VEGAN"
                                      ? "Vegan"
                                      : "Veg";
                              return (
                                <button
                                  key={d}
                                  type="button"
                                  onClick={() => setDietFilter(d)}
                                  className={`h-8 border px-3 text-xs transition-colors duration-150 ease-unslop ${
                                    dietFilter === d
                                      ? "border-foreground bg-foreground font-medium text-background"
                                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                                  }`}
                                >
                                  {label}
                                </button>
                              );
                            })}
                            {["", "60", "120"].map((bp) => (
                              <button
                                key={bp || "any"}
                                type="button"
                                onClick={() => setMaxPriceFilter(bp)}
                                className={`h-8 border px-3 text-xs tabular-nums transition-colors duration-150 ease-unslop ${
                                  maxPriceFilter === bp
                                    ? "border-primary bg-primary font-medium text-primary-foreground"
                                    : "border-border bg-card text-muted-foreground hover:text-foreground"
                                }`}
                              >
                                {bp ? `Under ₹${bp}` : "Any price"}
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* Category Filters */}
                        {categories.length > 0 && (
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setCategoryFilter("ALL")}
                              className={`h-8 border px-3.5 text-xs transition-colors duration-150 ease-unslop ${
                                categoryFilter === "ALL"
                                  ? "border-primary bg-primary font-medium text-primary-foreground"
                                  : "border-border bg-card text-muted-foreground hover:text-foreground"
                              }`}
                            >
                              All dishes ({rawMenuItems.length})
                            </button>
                            {categories.map(
                              (cat: { id: string; name: string }) => (
                                <button
                                  key={cat.id}
                                  type="button"
                                  onClick={() => setCategoryFilter(cat.id)}
                                  className={`h-8 border px-3.5 text-xs transition-colors duration-150 ease-unslop ${
                                    categoryFilter === cat.id
                                      ? "border-primary bg-primary font-medium text-primary-foreground"
                                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                                  }`}
                                >
                                  {cat.name}
                                </button>
                              )
                            )}
                          </div>
                        )}

                        {filteredMenuItems.length === 0 ? (
                          <div className="py-12 text-center space-y-2">
                            <UtensilsCrossed
                              className="mx-auto h-7 w-7 text-muted-foreground"
                              strokeWidth={1.5}
                            />
                            <p className="text-sm font-medium text-foreground">
                              No matching dishes found
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Try clearing a filter or searching across another campus canteen.
                            </p>
                            {menuSearch.trim() && (
                              <button
                                type="button"
                                onClick={() => {
                                  setCompareKeyword(menuSearch.trim());
                                  setCompareModalOpen(true);
                                }}
                                className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-muted/60 px-3 text-xs font-medium text-foreground hover:bg-muted"
                              >
                                <Search className="h-3.5 w-3.5" strokeWidth={1.5} />
                                Search &ldquo;{menuSearch.trim()}&rdquo; across campus
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            {filteredMenuItems.map((item) => {
                              const inCart = cart.find((c) => c.id === item.id);
                              return (
                                <FoodCard
                                  key={item.id}
                                  item={item}
                                  inCartQty={inCart?.quantity ?? 0}
                                  onInspect={() => setDetailDish(item)}
                                  onAdd={() =>
                                    handleAddItemToTray({
                                      id: item.id,
                                      canteenId: selectedEst.id,
                                      canteenName: selectedEst.name,
                                      name: item.name,
                                      price: Number(item.price),
                                      dietaryType: item.dietary_type,
                                      imageUrl: item.image_url,
                                    })
                                  }
                                  onUpdateQty={(qty) => updateQty(item.id, qty)}
                                />
                              );
                            })}
                          </div>
                        )}
                      </section>
                    )}
                  </>
                )}
              </div>

              {/* Right 4 Columns: Architectural Order Tray & Checkout Panel */}
              <div className="lg:col-span-4">
                <div className="sticky top-20 border border-border bg-card p-5 space-y-4 shadow-soft">
                  <div className="flex items-center justify-between border-b border-border pb-3.5">
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 items-center justify-center border border-border bg-surface-secondary text-primary">
                        <ShoppingCart className="h-4 w-4" strokeWidth={1.5} />
                      </div>
                      <div>
                        <h2 className="font-display text-xl font-semibold uppercase tracking-[0.02em] text-foreground">
                          Your Tray
                        </h2>
                        <span className="block text-xs tabular-nums text-muted-foreground">
                          {cartItemCount} {cartItemCount === 1 ? "item" : "items"}
                        </span>
                      </div>
                    </div>
                    {cart.length > 0 && (
                      <button
                        type="button"
                        onClick={() => clearCart()}
                        className="text-xs font-medium text-muted-foreground transition-colors duration-150 ease-unslop hover:text-destructive"
                      >
                        Clear
                      </button>
                    )}
                  </div>

                  {cart.length === 0 ? (
                    <div className="py-10 text-center space-y-2">
                      <ShoppingBag
                        className="mx-auto h-7 w-7 text-muted-foreground/80"
                        strokeWidth={1.5}
                      />
                      <p className="text-sm font-medium text-foreground">
                        Your tray is empty
                      </p>
                      <p className="text-xs text-muted-foreground max-w-[200px] mx-auto leading-relaxed">
                        Pick items from the menu to place your counter pickup order
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="border border-border bg-surface-secondary px-3 py-2 text-xs text-muted-foreground">
                        Outlet:{" "}
                        <span className="font-medium text-foreground">
                          {cartCanteenName}
                        </span>
                      </div>

                      <div className="divide-y divide-border max-h-60 overflow-y-auto pr-1">
                        {cart.map((c) => (
                          <div
                            key={c.id}
                            className="flex items-center justify-between py-2.5 text-xs gap-2"
                          >
                            <div className="min-w-0">
                              <p className="font-medium text-foreground truncate">
                                {c.name}
                              </p>
                              <p className="tabular-nums text-muted-foreground">
                                {formatINR(c.price)} × {c.quantity} ={" "}
                                <span className="text-foreground font-medium">
                                  {formatINR(c.price * c.quantity)}
                                </span>
                              </p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => updateQty(c.id, c.quantity - 1)}
                                className="flex h-7 w-7 items-center justify-center border border-border transition-colors duration-150 ease-unslop hover:bg-muted"
                              >
                                <Minus className="h-3 w-3" strokeWidth={1.5} />
                              </button>
                              <span className="w-5 text-center tabular-nums font-medium">
                                {c.quantity}
                              </span>
                              <button
                                type="button"
                                onClick={() => updateQty(c.id, c.quantity + 1)}
                                className="flex h-7 w-7 items-center justify-center border border-border transition-colors duration-150 ease-unslop hover:bg-muted"
                              >
                                <Plus className="h-3 w-3" strokeWidth={1.5} />
                              </button>
                              <button
                                type="button"
                                onClick={() => updateQty(c.id, 0)}
                                className="ml-1 text-muted-foreground transition-colors duration-150 ease-unslop hover:text-destructive"
                              >
                                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="space-y-3 border-t border-border pt-3 text-xs">
                        <div>
                          <label className="mb-1.5 block font-medium text-foreground">
                            Payment method
                          </label>
                          <select
                            value={paymentMethod}
                            onChange={(e) =>
                              setPaymentMethod(
                                e.target.value as "CASH" | "WALLET"
                              )
                            }
                            className="h-10 w-full border border-input bg-background px-3 font-medium text-foreground focus:border-primary focus:outline-none dark:bg-muted"
                          >
                            <option value="CASH">Pay cash at counter</option>
                            <option value="WALLET">
                              Campteen Wallet ({formatINR(walletBalance)})
                            </option>
                          </select>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {paymentMethod === "WALLET"
                              ? "Paid directly from your digital wallet · instant refunds if cancelled"
                              : "Pay in cash when collecting your order token at the counter"}
                          </p>
                        </div>

                        <div>
                          <label className="mb-1.5 block font-medium text-foreground">
                            Note for the kitchen
                          </label>
                          <input
                            type="text"
                            value={specialInstructions}
                            onChange={(e) =>
                              setSpecialInstructions(e.target.value)
                            }
                            placeholder="Less spicy, no onions..."
                            className="h-10 w-full border border-input bg-background px-3 text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none dark:bg-muted"
                          />
                        </div>

                        <div className="border border-border bg-surface-secondary p-3.5 space-y-1.5 text-muted-foreground tabular-nums">
                          <div className="flex justify-between">
                            <span>Subtotal</span>
                            <span className="text-foreground font-medium">
                              {formatINR(cartSubtotal)}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span>Discount</span>
                            <span className="text-[#16a34a] dark:text-[#4cc38a] font-medium">
                              -{formatINR(cartDiscount)}
                            </span>
                          </div>
                          <div className="flex justify-between text-sm font-semibold text-foreground pt-2 border-t border-border/70">
                            <span>Total payable</span>
                            <span className="text-primary font-semibold">
                              {formatINR(cartTotal)}
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={placingOrder}
                          onClick={handleCheckout}
                          className="h-10 w-full rounded-full bg-primary text-xs font-medium text-primary-foreground shadow-xs transition-[transform,opacity] duration-150 ease-unslop hover:opacity-90 active:scale-[0.98] disabled:opacity-50"
                        >
                          {placingOrder
                            ? "Placing order…"
                            : isGuest
                              ? `Sign in to checkout • ${formatINR(cartTotal)}`
                              : `Place order • ${formatINR(cartTotal)}`}
                        </button>
                        {isGuest && (
                          <p className="text-center text-xs text-muted-foreground">
                            Your tray stays saved while you sign in
                          </p>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 2: LIVE ORDERS & THERMAL PICKUP TICKETS                       */}
        {/* ================================================================= */}
        {tab === "orders" && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border/80 pb-4">
              <div>
                <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">
                  Orders
                </h1>
                <p className="mt-1 text-xs text-muted-foreground">
                  Listen for your counter ticket number when order status turns ready
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                {isWebPushSupported() && (
                  <button
                    type="button"
                    disabled={pushBusy}
                    onClick={
                      pushStatusQuery.data?.enabled &&
                      (pushStatusQuery.data?.activeSubscriptionsCount ?? 0) > 0
                        ? handleDisablePush
                        : handleEnablePush
                    }
                    className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors duration-150 ease-unslop ${
                      pushStatusQuery.data?.enabled &&
                      (pushStatusQuery.data?.activeSubscriptionsCount ?? 0) > 0
                        ? "border-secondary/40 bg-secondary/10 text-secondary"
                        : "border-border bg-card text-foreground hover:bg-muted"
                    } disabled:opacity-50`}
                  >
                    {pushStatusQuery.data?.enabled &&
                    (pushStatusQuery.data?.activeSubscriptionsCount ?? 0) > 0 ? (
                      <>
                        <Bell className="h-3.5 w-3.5" strokeWidth={1.5} />
                        Push alerts on
                      </>
                    ) : (
                      <>
                        <BellOff className="h-3.5 w-3.5" strokeWidth={1.5} />
                        Enable push alerts
                      </>
                    )}
                  </button>
                )}
                <span className="text-xs tabular-nums text-muted-foreground">
                  {orders.length} {orders.length === 1 ? "order" : "orders"}
                </span>
              </div>
            </div>

            {orders.length === 0 ? (
              <div className="border border-border bg-card p-12 text-center">
                <ShoppingBag
                  className="mx-auto h-7 w-7 text-muted-foreground"
                  strokeWidth={1.5}
                />
                <h3 className="mt-3 text-sm font-medium text-foreground">
                  No orders yet
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Active and past campus orders will appear here
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {orders.map((o: CustomerOrderRecord) => {
                  const stepIndex = ORDER_STEPS.indexOf(o.status);
                  const pickupToken =
                    o.pickup_token ||
                    (o.token_number ? String(o.token_number) : "") ||
                    o.order_number.split("-").pop() ||
                    o.order_number;

                  return (
                    <div
                      key={o.id}
                      className="rounded-xl border border-border bg-card p-5 space-y-4"
                    >
                      <div className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-center">
                        <div className="md:col-span-5">
                          <ThermalPickupTicket
                            compact
                            pickupToken={pickupToken}
                            orderNumber={o.order_number}
                            canteenName={o.canteen_name_snapshot}
                            status={o.status}
                          />
                        </div>

                        <div className="md:col-span-7 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                          <div className="space-y-1 text-xs">
                            <p className="text-sm font-medium text-foreground">
                              {o.canteen_name_snapshot}
                            </p>
                            <p className="tabular-nums text-muted-foreground">
                              {new Date(o.created_at).toLocaleString()}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 pt-0.5">
                              <span
                                className={`inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-xs ${
                                  o.payment_status === "PAID"
                                    ? "text-[#16a34a] dark:text-[#4cc38a]"
                                    : o.payment_status === "FAILED"
                                      ? "text-[#dc2626] dark:text-[#e5484d]"
                                      : "text-primary"
                                }`}
                              >
                                {o.payment_method === "WALLET"
                                  ? "Wallet"
                                  : o.payment_method === "CASH"
                                    ? "Cash"
                                    : "Online"}
                                {o.payment_channel &&
                                o.payment_channel !== o.payment_method
                                  ? ` · ${o.payment_channel.toLowerCase()}`
                                  : ""}{" "}
                                ({o.payment_status.toLowerCase()})
                              </span>
                              {o.gateway_payment_id && (
                                <span className="font-mono text-[11px] text-muted-foreground">
                                  {o.gateway_payment_id}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-base font-semibold tabular-nums text-foreground">
                              {formatINR(o.total_amount)}
                            </span>
                            <button
                              type="button"
                              onClick={() => setReceiptOrder(o)}
                              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors duration-150 ease-unslop hover:bg-muted"
                            >
                              <Receipt className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.5} />
                              Receipt
                            </button>
                            {o.status === "COMPLETED" && (() => {
                              const outletReview = (myReviewsQuery.data ?? []).find(
                                (r) =>
                                  r.order_id === o.id && r.target_type === "CANTEEN"
                              );
                              return (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReviewRating(outletReview?.rating ?? 5);
                                    setReviewComment(outletReview?.comment ?? "");
                                    setReviewOrder({
                                      reviewId: outletReview?.id,
                                      orderId: o.id,
                                      canteenId: o.canteen_id,
                                      targetType: "CANTEEN",
                                      menuItemId: null,
                                      dishName: o.canteen_name_snapshot,
                                    });
                                  }}
                                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors duration-150 ease-unslop hover:bg-muted"
                                >
                                  <Star
                                    className={`h-3.5 w-3.5 ${
                                      outletReview
                                        ? "fill-primary text-primary"
                                        : "text-muted-foreground"
                                    }`}
                                    strokeWidth={1.5}
                                  />
                                  {outletReview
                                    ? `Outlet ${outletReview.rating}★`
                                    : "Rate outlet"}
                                </button>
                              );
                            })()}
                          </div>
                        </div>
                      </div>

                      {o.status === "READY" && (
                        <div className="flex items-center gap-2 rounded-lg border border-[#16a34a]/30 bg-[#16a34a]/10 px-3.5 py-2.5 text-xs text-foreground">
                          <CheckCircle2
                            className="h-4 w-4 shrink-0 text-[#16a34a] dark:text-[#4cc38a]"
                            strokeWidth={1.75}
                          />
                          <span>
                            <strong className="font-semibold">Your order is ready</strong> — show ticket{" "}
                            <span className="font-mono font-semibold">#{pickupToken}</span> at{" "}
                            {o.canteen_name_snapshot}&apos;s counter.
                          </span>
                        </div>
                      )}

                      {/* Live Step Progress */}
                      {o.status !== "REJECTED" && o.status !== "CANCELLED" && (
                        <div className="grid grid-cols-5 gap-2">
                          {ORDER_STEPS.map((st, idx) => {
                            const done = stepIndex >= idx;
                            const label =
                              st === "PLACED"
                                ? "Placed"
                                : st === "ACCEPTED"
                                  ? "Confirmed"
                                  : st === "PREPARING"
                                    ? "Preparing"
                                    : st === "READY"
                                      ? "Ready"
                                      : "Completed";
                            return (
                              <div key={st} className="space-y-1">
                                <div
                                  className={`h-1.5 rounded-full ${
                                    done ? "bg-primary" : "bg-muted"
                                  }`}
                                />
                                <span
                                  className={`block text-[11px] ${
                                    done
                                      ? "text-foreground font-medium"
                                      : "text-muted-foreground"
                                  }`}
                                >
                                  {label}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {o.rejection_reason && (
                        <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-foreground">
                          <span className="font-medium">Decline reason:</span>{" "}
                          {o.rejection_reason}
                        </div>
                      )}

                      <div className="rounded-lg border border-border bg-muted/40 p-3 space-y-2 text-xs">
                        {(o.items ?? []).map((it) => (
                          <div
                            key={it.id}
                            className="flex flex-wrap items-center justify-between gap-2"
                          >
                            <span className="text-foreground">
                              <span className="font-mono tabular-nums">{it.quantity}×</span>{" "}
                              {it.item_name_snapshot}{" "}
                              <span className="font-mono tabular-nums text-muted-foreground">
                                ({formatINR(it.unit_price_snapshot)})
                              </span>
                            </span>
                            <div className="flex items-center gap-3">
                              <span className="font-mono font-medium tabular-nums text-foreground">
                                {formatINR(it.line_total)}
                              </span>
                              {o.status === "COMPLETED" && (() => {
                                const existingReview = (myReviewsQuery.data ?? []).find(
                                  (r) =>
                                    r.order_id === o.id &&
                                    r.target_type === "MENU_ITEM" &&
                                    r.menu_item_id === it.menu_item_id
                                );
                                return existingReview ? (
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setReviewRating(existingReview.rating);
                                        setReviewComment(existingReview.comment || "");
                                        setReviewOrder({
                                          reviewId: existingReview.id,
                                          orderId: o.id,
                                          canteenId: o.canteen_id,
                                          targetType: "MENU_ITEM",
                                          menuItemId: it.menu_item_id,
                                          dishName: it.item_name_snapshot,
                                        });
                                      }}
                                      className="inline-flex h-7 items-center gap-1 rounded-md border border-primary/40 bg-primary/10 px-2 text-xs text-primary transition-colors duration-150 ease-unslop hover:bg-primary/20"
                                    >
                                      <Pencil className="h-3 w-3" strokeWidth={1.5} />
                                      {existingReview.rating}★ Edit
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleDeleteReview(existingReview.id)
                                      }
                                      className="inline-flex h-7 items-center rounded-md border border-border bg-card px-1.5 text-muted-foreground transition-colors duration-150 ease-unslop hover:text-destructive"
                                      aria-label="Delete review"
                                    >
                                      <Trash2 className="h-3 w-3" strokeWidth={1.5} />
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setReviewRating(5);
                                      setReviewComment("");
                                      setReviewOrder({
                                        orderId: o.id,
                                        canteenId: o.canteen_id,
                                        targetType: "MENU_ITEM",
                                        menuItemId: it.menu_item_id,
                                        dishName: it.item_name_snapshot,
                                      });
                                    }}
                                    className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card px-2 text-xs text-foreground transition-colors duration-150 ease-unslop hover:bg-muted"
                                  >
                                    <Star
                                      className="h-3 w-3 fill-primary text-primary"
                                      strokeWidth={1.5}
                                    />
                                    Rate
                                  </button>
                                );
                              })()}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 3: CUSTOMER SPENDING ANALYTICS & MONTHLY BUDGET (SECTION 7)   */}
        {/* ================================================================= */}
        {tab === "spending" && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">
                  Spending analytics & budget
                </h1>
                <p className="text-xs text-muted-foreground">
                  Calculated directly from verified orders (excludes cancelled or refunded orders and wallet top-ups)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(e) => {
                    setSelectedMonth(e.target.value);
                    setCustomStartDate("");
                    setCustomEndDate("");
                  }}
                  className="h-9 rounded-full border border-input bg-card px-3.5 text-xs font-medium tabular-nums text-foreground focus:border-primary focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleExportSpendingCsv}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-medium text-foreground transition-colors duration-150 ease-unslop hover:bg-muted"
                >
                  <Download className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.5} />
                  Export CSV
                </button>
              </div>
            </div>

            {/* Custom Date Range Filter */}
            <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-border/80 bg-card p-3.5 text-xs shadow-soft">
              <span className="font-medium text-muted-foreground">Period</span>
              <button
                type="button"
                onClick={() => {
                  setSelectedMonth(
                    spending?.period?.currentMonth || nowMonth
                  );
                  setCustomStartDate("");
                  setCustomEndDate("");
                }}
                className={`h-8 rounded-full px-3.5 font-medium transition-colors duration-150 ease-unslop ${
                  selectedMonth ===
                    (spending?.period?.currentMonth || nowMonth) &&
                  !customStartDate
                    ? "bg-primary text-primary-foreground"
                    : "border border-border bg-muted/50 text-foreground hover:bg-muted"
                }`}
              >
                Current month
              </button>
              <button
                type="button"
                onClick={() => {
                  if (spending?.period?.previousMonth) {
                    setSelectedMonth(spending.period.previousMonth);
                    setCustomStartDate("");
                    setCustomEndDate("");
                  }
                }}
                className={`h-8 rounded-full px-3.5 font-medium transition-colors duration-150 ease-unslop ${
                  selectedMonth === spending?.period?.previousMonth &&
                  !customStartDate
                    ? "bg-primary text-primary-foreground"
                    : "border border-border bg-muted/50 text-foreground hover:bg-muted"
                }`}
              >
                Previous month
              </button>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground">Range</span>
                <input
                  type="date"
                  value={customStartDate}
                  onChange={(e) => setCustomStartDate(e.target.value)}
                  className="h-8 rounded-lg border border-input bg-background px-2.5 text-xs tabular-nums text-foreground"
                />
                <span className="text-muted-foreground">to</span>
                <input
                  type="date"
                  value={customEndDate}
                  onChange={(e) => setCustomEndDate(e.target.value)}
                  className="h-8 rounded-lg border border-input bg-background px-2.5 text-xs tabular-nums text-foreground"
                />
              </div>
            </div>

            {/* Spending Summary KPI Cards */}
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <div className="border border-border bg-card p-5 shadow-soft">
                <span className="text-xs text-muted-foreground">
                  Selected period spend
                </span>
                <p className="mt-1.5 text-2xl font-semibold tabular-nums text-primary">
                  {formatINR(spending?.summary?.selectedPeriodSpent ?? 0)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                  {spending?.summary?.selectedPeriodOrders ?? 0} orders
                </p>
              </div>

              <div className="border border-border bg-card p-5 shadow-soft">
                <span className="text-xs text-muted-foreground">
                  This month
                </span>
                <p className="mt-1.5 text-2xl font-semibold tabular-nums text-foreground">
                  {formatINR(spending?.summary?.currentMonthSpent ?? 0)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                  Previous: {formatINR(spending?.summary?.previousMonthSpent ?? 0)}
                </p>
              </div>

              <div className="border border-border bg-card p-5 shadow-soft">
                <span className="text-xs text-muted-foreground">
                  Average order
                </span>
                <p className="mt-1.5 text-2xl font-semibold tabular-nums text-foreground">
                  {formatINR(spending?.summary?.avgOrderValue ?? 0)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                  All-time: {formatINR(spending?.summary?.allTimeSpent ?? 0)}
                </p>
              </div>

              <div className="border border-border bg-card p-5 shadow-soft">
                <span className="text-xs text-muted-foreground">
                  Refunds & cancelled
                </span>
                <p className="mt-1.5 text-2xl font-semibold tabular-nums text-[#16a34a] dark:text-[#4cc38a]">
                  {formatINR(
                    spending?.summary?.refundedOrCancelledAmount ?? 0
                  )}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Excluded from net spend
                </p>
              </div>
            </div>

            {/* Monthly Budget Control & Progress Bar */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="rounded-xl border border-border bg-card p-5 lg:col-span-5 space-y-4">
                <div>
                  <h2 className="text-base font-semibold tracking-tight text-foreground">
                    Monthly dining limit ({selectedMonth})
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Set alert thresholds or enable strict checkout caps
                  </p>
                </div>

                {/* Progress Card */}
                <div className="rounded-xl border border-border bg-muted/50 p-4 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">
                      Limit{" "}
                      <span className="font-mono font-medium tabular-nums text-foreground">
                        {formatINR(budget?.monthlyLimit ?? 3000)}
                      </span>
                    </span>
                    <span className="font-mono font-medium tabular-nums text-primary">
                      {budget?.consumedPct ?? 0}% used
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-border">
                    <div
                      className={`h-full rounded-full transition-[width] duration-300 ease-unslop ${
                        (budget?.consumedPct ?? 0) >= 100
                          ? "bg-destructive"
                          : (budget?.consumedPct ?? 0) >=
                              (budget?.alertThresholdPct ?? 75)
                            ? "bg-amber-500"
                            : "bg-secondary"
                      }`}
                      style={{
                        width: `${Math.min(100, budget?.consumedPct ?? 0)}%`,
                      }}
                    />
                  </div>
                  <div className="flex justify-between font-mono text-xs tabular-nums">
                    <span className="text-foreground">
                      Spent {formatINR(budget?.spent ?? 0)}
                    </span>
                    <span className="text-muted-foreground">
                      Remaining {formatINR(budget?.remaining ?? 0)}
                    </span>
                  </div>
                </div>

                <form onSubmit={handleSaveBudget} className="space-y-3.5 text-xs">
                  <div>
                    <label className="mb-1.5 block font-medium text-foreground">
                      Monthly limit (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={budgetLimitInput}
                      onChange={(e) => setBudgetLimitInput(e.target.value)}
                      className="h-10 w-full rounded-lg border border-input bg-background px-3 font-mono text-sm font-medium tabular-nums text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block font-medium text-foreground">
                      Alert threshold
                    </label>
                    <div className="grid grid-cols-4 gap-2">
                      {[50, 75, 90, 100].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => setAlertThresholdInput(pct)}
                          className={`h-9 rounded-lg border font-mono font-medium tabular-nums transition-colors duration-150 ease-unslop ${
                            alertThresholdInput === pct
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-muted/50 text-foreground hover:bg-muted"
                          }`}
                        >
                          {pct}%
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="flex items-center gap-2.5 text-foreground">
                    <input
                      type="checkbox"
                      checked={budgetEnabledInput}
                      onChange={(e) => setBudgetEnabledInput(e.target.checked)}
                      className="h-4 w-4 rounded border-input accent-primary"
                    />
                    Enable monthly budget alerts
                  </label>

                  <label className="flex items-start gap-2.5 text-foreground">
                    <input
                      type="checkbox"
                      checked={restrictSpendingInput}
                      onChange={(e) =>
                        setRestrictSpendingInput(e.target.checked)
                      }
                      className="mt-0.5 h-4 w-4 rounded border-input accent-primary"
                    />
                    <span>
                      Strict spending restriction
                      <span className="mt-0.5 block text-[11px] text-muted-foreground">
                        When unchecked, limits are informational only and never block orders.
                      </span>
                    </span>
                  </label>

                  <button
                    type="submit"
                    disabled={savingBudget}
                    className="h-10 w-full rounded-lg bg-primary font-medium text-primary-foreground transition-opacity duration-150 ease-unslop hover:opacity-90 disabled:opacity-50"
                  >
                    {savingBudget ? "Saving…" : "Save budget settings"}
                  </button>
                </form>
              </div>

              {/* Charts: Daily Trend & Outlet/Category Breakdown */}
              <div className="space-y-6 lg:col-span-7">
                <div className="rounded-xl border border-border bg-card p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-semibold tracking-tight text-foreground">
                      Daily spending trend ({selectedMonth})
                    </h2>
                    <span className="font-mono text-xs tabular-nums text-muted-foreground">
                      {spending?.dailyBreakdown?.length ?? 0} active days
                    </span>
                  </div>
                  {(spending?.dailyBreakdown ?? []).length === 0 ? (
                    <p className="py-16 text-center text-xs text-muted-foreground">
                      No orders recorded in this period yet.
                    </p>
                  ) : (
                    <div className="h-72 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={spending?.dailyBreakdown}>
                          <CartesianGrid
                            stroke="var(--border)"
                            strokeDasharray="3 3"
                            vertical={false}
                          />
                          <XAxis
                            dataKey="date"
                            fontSize={11}
                            stroke="var(--muted-foreground)"
                            tickLine={false}
                            axisLine={false}
                          />
                          <YAxis
                            fontSize={11}
                            stroke="var(--muted-foreground)"
                            tickLine={false}
                            axisLine={false}
                          />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: "var(--card)",
                              borderColor: "var(--border)",
                              borderRadius: "8px",
                              fontSize: "12px",
                              color: "var(--foreground)",
                            }}
                          />
                          <Line
                            type="monotone"
                            dataKey="amount"
                            stroke="var(--primary)"
                            strokeWidth={2}
                            dot={{ r: 3, fill: "var(--primary)" }}
                            activeDot={{ r: 5 }}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                  <div className="rounded-xl border border-border bg-card p-5 space-y-3">
                    <h3 className="text-sm font-semibold text-foreground">
                      By outlet
                    </h3>
                    {(spending?.establishmentSpending ?? []).length === 0 ? (
                      <p className="py-8 text-center text-xs text-muted-foreground">
                        No outlet data yet.
                      </p>
                    ) : (
                      <div className="h-44 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={spending?.establishmentSpending}>
                            <CartesianGrid
                              stroke="var(--border)"
                              strokeDasharray="3 3"
                              vertical={false}
                            />
                            <XAxis
                              dataKey="name"
                              fontSize={10}
                              stroke="var(--muted-foreground)"
                              tickLine={false}
                              axisLine={false}
                            />
                            <YAxis
                              fontSize={10}
                              stroke="var(--muted-foreground)"
                              tickLine={false}
                              axisLine={false}
                            />
                            <Tooltip
                              contentStyle={{
                                backgroundColor: "var(--card)",
                                borderColor: "var(--border)",
                                borderRadius: "8px",
                                fontSize: "12px",
                                color: "var(--foreground)",
                              }}
                            />
                            <Bar
                              dataKey="amount"
                              fill="var(--secondary)"
                              radius={[4, 4, 0, 0]}
                            />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl border border-border bg-card p-5 space-y-3">
                    <h3 className="text-sm font-semibold text-foreground">
                      By category
                    </h3>
                    {(spending?.categorySpending ?? []).length === 0 ? (
                      <p className="py-8 text-center text-xs text-muted-foreground">
                        No category data yet.
                      </p>
                    ) : (
                      <div className="h-44 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={spending?.categorySpending}>
                            <CartesianGrid
                              stroke="var(--border)"
                              strokeDasharray="3 3"
                              vertical={false}
                            />
                            <XAxis
                              dataKey="name"
                              fontSize={10}
                              stroke="var(--muted-foreground)"
                              tickLine={false}
                              axisLine={false}
                            />
                            <YAxis
                              fontSize={10}
                              stroke="var(--muted-foreground)"
                              tickLine={false}
                              axisLine={false}
                            />
                            <Tooltip
                              contentStyle={{
                                backgroundColor: "var(--card)",
                                borderColor: "var(--border)",
                                borderRadius: "8px",
                                fontSize: "12px",
                                color: "var(--foreground)",
                              }}
                            />
                            <Bar
                              dataKey="amount"
                              fill="var(--primary)"
                              radius={[4, 4, 0, 0]}
                            />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Top Ordered Dishes, Payment Breakdown & Historical Budget Table */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <div className="rounded-xl border border-border bg-card p-5 space-y-3">
                <h3 className="text-sm font-semibold text-foreground">
                  Most ordered dishes
                </h3>
                {(spending?.topDishes ?? []).length === 0 ? (
                  <p className="py-6 text-xs text-muted-foreground">
                    No dish history in this period.
                  </p>
                ) : (
                  <div className="divide-y divide-border text-xs">
                    {spending.topDishes.map(
                      (d: {
                        menuItemId: string;
                        name: string;
                        totalQuantity: number;
                        totalSpent: number;
                      }) => (
                        <div
                          key={d.menuItemId}
                          className="flex items-center justify-between py-2.5"
                        >
                          <span className="font-medium text-foreground">
                            {d.name}
                          </span>
                          <span className="font-mono font-medium tabular-nums text-primary">
                            {d.totalQuantity}× · {formatINR(d.totalSpent)}
                          </span>
                        </div>
                      )
                    )}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-border bg-card p-5 space-y-3">
                <h3 className="text-sm font-semibold text-foreground">
                  Payment methods
                </h3>
                {(spending?.paymentMethodBreakdown ?? []).length === 0 ? (
                  <p className="py-6 text-xs text-muted-foreground">
                    No payments in this period.
                  </p>
                ) : (
                  <div className="divide-y divide-border text-xs">
                    {spending.paymentMethodBreakdown.map(
                      (pm: {
                        method: string;
                        orders: number;
                        amount: number;
                      }) => (
                        <div
                          key={pm.method}
                          className="flex items-center justify-between py-2.5"
                        >
                          <span className="font-medium text-foreground">
                            {pm.method}
                          </span>
                          <span className="font-mono tabular-nums text-muted-foreground">
                            {pm.orders} orders ·{" "}
                            <strong className="font-medium text-foreground">
                              {formatINR(pm.amount)}
                            </strong>
                          </span>
                        </div>
                      )
                    )}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-border bg-card p-5 space-y-3">
                <h3 className="text-sm font-semibold text-foreground">
                  Monthly budget history
                </h3>
                {(spending?.monthlyHistory ?? []).length === 0 ? (
                  <p className="py-6 text-xs text-muted-foreground">
                    No monthly history yet.
                  </p>
                ) : (
                  <div className="divide-y divide-border text-xs">
                    {spending.monthlyHistory.map(
                      (mh: {
                        monthYear: string;
                        spent: number;
                        budgetLimit: number;
                        consumedPct: number;
                      }) => (
                        <div
                          key={mh.monthYear}
                          className="flex items-center justify-between py-2.5"
                        >
                          <span className="font-mono font-medium text-foreground">
                            {mh.monthYear}
                          </span>
                          <span className="font-mono tabular-nums text-muted-foreground">
                            {formatINR(mh.spent)} / {formatINR(mh.budgetLimit)} (
                            {mh.consumedPct}%)
                          </span>
                        </div>
                      )
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 4: DIGITAL WALLET & DOUBLE-ENTRY FINANCIAL LEDGER             */}
        {/* ================================================================= */}
        {tab === "wallet" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-border bg-card p-5 space-y-5 lg:col-span-4">
              <div className="rounded-xl border border-border bg-muted/60 p-4 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">
                    Campteen wallet
                  </span>
                  <CreditCard className="h-4 w-4 text-muted-foreground" strokeWidth={1.5} />
                </div>
                <p className="text-3xl font-semibold tabular-nums text-foreground">
                  {formatINR(walletBalance)}
                </p>
                <p className="text-xs text-muted-foreground">
                  One-tap checkout and instant rejection refunds
                </p>
              </div>

              <form onSubmit={handleTopup} className="space-y-3 text-xs">
                <label className="block font-medium text-foreground">
                  Add balance (₹)
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {["200", "500", "1000"].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => {
                        setTopupAmount(amt);
                        setTopupIdemKey(
                          `v2-topup-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
                        );
                      }}
                      className={`h-9 rounded-full border font-medium tabular-nums transition-colors duration-150 ease-unslop ${
                        topupAmount === amt
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-muted/50 text-foreground hover:bg-muted"
                      }`}
                    >
                      +₹{amt}
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  min={1}
                  max={25000}
                  value={topupAmount}
                  onChange={(e) => {
                    setTopupAmount(e.target.value);
                    setTopupIdemKey(
                      `v2-topup-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
                    );
                  }}
                  className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm font-medium tabular-nums text-foreground focus:border-primary focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={toppingUp}
                  className="h-10 w-full rounded-full bg-primary font-medium text-primary-foreground transition-opacity duration-150 ease-unslop hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {toppingUp ? "Processing…" : "Add funds to wallet"}
                </button>
              </form>
            </div>

            <div className="border border-border bg-card p-5 shadow-soft space-y-4 lg:col-span-8">
              <h2 className="font-display text-lg font-semibold tracking-tight text-foreground">
                Wallet ledger
              </h2>
              {(walletQuery.data?.ledger ?? []).length === 0 ? (
                <p className="py-12 text-center text-xs text-muted-foreground">
                  No wallet transactions recorded yet.
                </p>
              ) : (
                <div className="divide-y divide-border text-xs">
                  {walletQuery.data.ledger.map(
                    (l: {
                      id: string;
                      entry_type: string;
                      amount: number;
                      balance_after: number;
                      description: string;
                      created_at: string;
                    }) => (
                      <div
                        key={l.id}
                        className="flex items-center justify-between gap-4 py-3"
                      >
                        <div>
                          <p className="font-medium text-foreground">
                            {l.description}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {new Date(l.created_at).toLocaleString()}
                          </p>
                        </div>
                        <div className="text-right">
                          <span
                            className={`text-sm font-semibold tabular-nums ${
                              l.entry_type === "DEBIT"
                                ? "text-[#dc2626] dark:text-[#e5484d]"
                                : "text-[#16a34a] dark:text-[#4cc38a]"
                            }`}
                          >
                            {l.entry_type === "DEBIT" ? "-" : "+"}
                            {formatINR(l.amount)}
                          </span>
                          <p className="text-[11px] tabular-nums text-muted-foreground">
                            Balance {formatINR(l.balance_after)}
                          </p>
                        </div>
                      </div>
                    )
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 5: MENU PICKS & KITCHEN GUIDE                                 */}
        {/* ================================================================= */}
        {tab === "ai" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left 7 Cols: Dish Picks */}
            <div className="space-y-4 lg:col-span-7">
              <div className="flex items-center gap-2.5">
                <Compass className="h-5 w-5 text-primary" strokeWidth={1.5} />
                <div>
                  <h1 className="font-display text-xl font-semibold tracking-tight text-foreground">
                    Recommended dishes
                  </h1>
                  <p className="text-xs text-muted-foreground">
                    Matched from live kitchen stock and order ratings
                  </p>
                </div>
              </div>

              {(aiRecsQuery.data ?? []).length === 0 ? (
                <div className="border border-border bg-card p-12 text-center shadow-soft">
                  <Compass
                    className="mx-auto h-7 w-7 text-muted-foreground"
                    strokeWidth={1.5}
                  />
                  <p className="mt-2 text-sm font-medium text-foreground">
                    No active dishes to recommend yet
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Recommendations appear here once outlets publish live dishes.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {(aiRecsQuery.data ?? []).map((rec) => (
                    <div
                      key={rec.id}
                      className="flex flex-col justify-between border border-border bg-card p-4 shadow-soft"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <DietaryBadge type={rec.dietary_type} />
                          <span className="text-base font-semibold tabular-nums text-primary">
                            {formatINR(rec.price)}
                          </span>
                        </div>
                        <h3 className="mt-2.5 text-sm font-semibold text-foreground">
                          {rec.name}
                        </h3>
                        <p className="text-xs text-muted-foreground">
                          {rec.canteen_name} · ~{rec.preparation_time} min
                        </p>
                      </div>
                      <div className="mt-4 flex items-center justify-between border-t border-border/60 pt-3">
                        <span className="inline-flex items-center gap-1 text-xs font-medium tabular-nums text-muted-foreground">
                          <Star
                            className="h-3.5 w-3.5 fill-primary text-primary"
                            strokeWidth={1.5}
                          />
                          {Number(rec.avg_rating || 5).toFixed(1)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            handleAddItemToTray({
                              id: rec.id,
                              canteenId: rec.canteen_id,
                              canteenName: rec.canteen_name || "Campus Outlet",
                              name: rec.name,
                              price: Number(rec.price),
                              dietaryType: rec.dietary_type,
                              imageUrl: rec.image_url,
                            })
                          }
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground transition-opacity duration-150 ease-unslop hover:opacity-90"
                        >
                          <Plus className="h-3.5 w-3.5" strokeWidth={1.5} />
                          Add
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Right 5 Cols: Intelligent Campteen Kitchen Guide */}
            <div className="lg:col-span-5">
              <AiKitchenGuide
                selectedCanteenId={activeCanteenId}
                onOpenCartTab={() => setTab("browse")}
              />
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 6: CUSTOMER ACCOUNT PROFILE & DIETARY PREFERENCES             */}
        {/* ================================================================= */}
        {tab === "profile" && (
          <div className="mx-auto max-w-3xl">
            <div className="border border-border bg-card p-6 shadow-soft space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-xl font-semibold tracking-tight text-foreground">
                    Account & dietary preferences
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Orders generate a counter pickup ticket number for collection at the outlet.
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#16a34a]/30 bg-[#16a34a]/10 px-2.5 py-0.5 text-xs font-medium text-[#16a34a] dark:text-[#4cc38a]">
                  <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Verified account
                </span>
              </div>

              <form onSubmit={handleUpdateProfile} className="space-y-4 text-xs">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block font-medium text-foreground">
                      Customer ID
                    </label>
                    <input
                      type="text"
                      disabled
                      value={user?.id || ""}
                      className="h-10 w-full rounded-lg border border-border bg-muted px-3 font-mono text-xs text-muted-foreground"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block font-medium text-foreground">
                      Full name
                    </label>
                    <input
                      type="text"
                      value={profileName}
                      onChange={(e) => setProfileName(e.target.value)}
                      className="h-10 w-full rounded-lg border border-input bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block font-medium text-foreground">
                      Registered email
                    </label>
                    <input
                      type="text"
                      disabled
                      value={user?.email || "Not linked"}
                      className="h-10 w-full rounded-lg border border-border bg-muted px-3 text-xs text-muted-foreground"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block font-medium text-foreground">
                      Mobile number (optional)
                    </label>
                    <input
                      type="text"
                      value={profilePhone}
                      onChange={(e) => setProfilePhone(e.target.value)}
                      placeholder="Optional (+919876543210)"
                      className="h-10 w-full rounded-lg border border-input bg-background px-3 font-mono text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 border-t border-border pt-4">
                  <div>
                    <label className="mb-1.5 block font-medium text-foreground">
                      Dietary preference
                    </label>
                    <select
                      value={prefDiet}
                      onChange={(e) =>
                        setPrefDiet(
                          e.target.value as "VEG" | "NON_VEG" | "VEGAN" | "EGG"
                        )
                      }
                      className="h-10 w-full rounded-lg border border-input bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none"
                    >
                      <option value="VEG">Vegetarian</option>
                      <option value="NON_VEG">Non-Vegetarian</option>
                      <option value="VEGAN">Vegan</option>
                      <option value="EGG">Eggetarian</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1.5 block font-medium text-foreground">
                      Spice level (1–5)
                    </label>
                    <select
                      value={prefSpice}
                      onChange={(e) => setPrefSpice(e.target.value)}
                      className="h-10 w-full rounded-lg border border-input bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none"
                    >
                      <option value="1">1 — Mild</option>
                      <option value="2">2 — Light Medium</option>
                      <option value="3">3 — Medium</option>
                      <option value="4">4 — Spicy</option>
                      <option value="5">5 — Extra Hot</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1.5 block font-medium text-foreground">
                      Allergies or notes
                    </label>
                    <input
                      type="text"
                      value={prefAllergies}
                      onChange={(e) => setPrefAllergies(e.target.value)}
                      placeholder="e.g., Peanuts, Lactose"
                      className="h-10 w-full rounded-lg border border-input bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  className="h-10 rounded-lg bg-primary px-5 text-xs font-medium text-primary-foreground transition-opacity duration-150 ease-unslop hover:opacity-90"
                >
                  Save preferences
                </button>
              </form>

              {/* Browser Push Notification Settings */}
              <div className="border-t border-border pt-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm font-medium text-foreground">
                    Order status push notifications
                  </h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Receive background browser alerts when an order is placed, accepted, preparing, ready for pickup, completed, or cancelled. Live in-app updates stay active regardless.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={pushBusy}
                  onClick={
                    pushStatusQuery.data?.enabled &&
                    (pushStatusQuery.data?.activeSubscriptionsCount ?? 0) > 0
                      ? handleDisablePush
                      : handleEnablePush
                  }
                  className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3.5 text-xs font-medium transition-colors duration-150 ease-unslop ${
                    pushStatusQuery.data?.enabled &&
                    (pushStatusQuery.data?.activeSubscriptionsCount ?? 0) > 0
                      ? "border-secondary/40 bg-secondary/10 text-secondary hover:bg-secondary/15"
                      : "border-border bg-background text-foreground hover:bg-muted"
                  } disabled:opacity-50`}
                >
                  {pushStatusQuery.data?.enabled &&
                  (pushStatusQuery.data?.activeSubscriptionsCount ?? 0) > 0 ? (
                    <>
                      <Bell className="h-3.5 w-3.5" strokeWidth={1.5} />
                      Disable push notifications
                    </>
                  ) : (
                    <>
                      <BellOff className="h-3.5 w-3.5" strokeWidth={1.5} />
                      Enable push notifications
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile bottom navigation"
        className="fixed bottom-0 inset-x-0 z-30 border-t border-border bg-card lg:hidden"
      >
        {isGuest ? (
          <div className="grid grid-cols-4 h-16">
            <button
              type="button"
              onClick={() => handleSelectTab("browse")}
              className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium ${
                tab === "browse" ? "text-primary" : "text-muted-foreground"
              }`}
            >
              <Store className="h-4 w-4" strokeWidth={1.5} />
              <span>Menu</span>
            </button>
            <Link
              to="/pickup"
              className="flex flex-col items-center justify-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
            >
              <Ticket className="h-4 w-4" strokeWidth={1.5} />
              <span>Pickup</span>
            </Link>
            <button
              type="button"
              onClick={() => setMobileCartOpen(true)}
              className="relative flex flex-col items-center justify-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
            >
              <ShoppingCart className="h-4 w-4" strokeWidth={1.5} />
              <span>Tray</span>
              {cartItemCount > 0 && (
                <span className="absolute right-4 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[9px] font-semibold tabular-nums text-primary-foreground">
                  {cartItemCount}
                </span>
              )}
            </button>
            <Link
              to="/login/customer"
              className="flex flex-col items-center justify-center gap-1 text-[11px] font-medium text-primary"
            >
              <LogIn className="h-4 w-4" strokeWidth={1.5} />
              <span>Sign in</span>
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-6 h-16">
            {navItems.map(({ id, shortLabel, icon: Icon, badge }) => (
              <button
                key={id}
                type="button"
                onClick={() => handleSelectTab(id)}
                className={`relative flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors duration-150 ease-unslop ${
                  tab === id
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Icon className="h-4 w-4" strokeWidth={1.5} />
                <span>{shortLabel}</span>
                {badge ? (
                  <span className="absolute right-2 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[9px] font-semibold tabular-nums text-primary-foreground">
                    {badge}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        )}
      </nav>

      {/* GUEST CHECKOUT / AUTHENTICATION PROMPT MODAL */}
      {authPromptModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="relative w-full max-w-md border border-border bg-card p-6 shadow-lift space-y-4">
            <button
              type="button"
              onClick={() => setAuthPromptModal({ open: false, reason: "" })}
              className="absolute right-4 top-4 rounded-lg p-1.5 text-muted-foreground transition-colors duration-150 ease-unslop hover:bg-muted hover:text-foreground"
              aria-label="Close sign in dialog"
            >
              <X className="h-4 w-4" strokeWidth={1.5} />
            </button>

            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Lock className="h-5 w-5" strokeWidth={1.5} />
              </div>
              <div>
                <span className="text-xs font-medium text-primary">
                  Sign in required to place order
                </span>
                <h3 className="text-base font-semibold tracking-tight text-foreground">
                  Sign in or register to continue
                </h3>
              </div>
            </div>

            <p className="text-xs leading-relaxed text-muted-foreground">
              {authPromptModal.reason}
            </p>

            {cart.length > 0 && (
              <div className="rounded-xl border border-[#16a34a]/30 bg-[#16a34a]/10 p-3 text-xs text-foreground">
                <p className="font-semibold tabular-nums">
                  Tray saved ({cartItemCount} item
                  {cartItemCount === 1 ? "" : "s"} · {formatINR(cartTotal)})
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  From <strong className="font-medium text-foreground">{cartCanteenName}</strong>. You will return directly to checkout after signing in.
                </p>
              </div>
            )}

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 pt-1">
              <Link
                to="/login/customer?redirect=checkout"
                onClick={() => setAuthPromptModal({ open: false, reason: "" })}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-border bg-muted/60 px-4 text-xs font-medium text-foreground transition-colors duration-150 ease-unslop hover:bg-muted"
              >
                <LogIn className="h-4 w-4" strokeWidth={1.5} />
                Sign in
              </Link>
              <Link
                to="/register/customer?redirect=checkout"
                onClick={() => setAuthPromptModal({ open: false, reason: "" })}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-xs font-medium text-primary-foreground transition-opacity duration-150 ease-unslop hover:opacity-90"
              >
                <UserPlus className="h-4 w-4" strokeWidth={1.5} />
                Create account
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* MOBILE / HEADER CART MODAL */}
      {mobileCartOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center bg-black/60 backdrop-blur-xs p-0 sm:p-4">
          <div className="w-full max-w-md rounded-t-2xl sm:border border-border bg-card p-6 shadow-lift space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold tracking-tight text-foreground">
                Your tray{" "}
                <span className="font-sans text-xs font-medium tabular-nums text-muted-foreground">
                  ({cartItemCount})
                </span>
              </h3>
              <button
                type="button"
                onClick={() => setMobileCartOpen(false)}
                className="rounded-lg p-1.5 text-muted-foreground transition-colors duration-150 ease-unslop hover:bg-muted hover:text-foreground"
                aria-label="Close tray"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>

            {cart.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                Your tray is empty. Select dishes from any open outlet.
              </p>
            ) : (
              <>
                <div className="divide-y divide-border max-h-64 overflow-y-auto text-xs">
                  {cart.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between py-2.5"
                    >
                      <div>
                        <p className="font-medium text-foreground">
                          {c.name}
                        </p>
                        <p className="tabular-nums text-muted-foreground">
                          {formatINR(c.price)} × {c.quantity}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => updateQty(c.id, c.quantity - 1)}
                          className="flex h-7 w-7 items-center justify-center rounded-full border border-border bg-background text-foreground transition-colors duration-150 ease-unslop hover:bg-muted"
                          aria-label={`Decrease quantity for ${c.name}`}
                        >
                          <Minus className="h-3 w-3" strokeWidth={1.5} />
                        </button>
                        <span className="w-5 text-center font-semibold tabular-nums text-foreground">
                          {c.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateQty(c.id, c.quantity + 1)}
                          className="flex h-7 w-7 items-center justify-center rounded-full border border-border bg-background text-foreground transition-colors duration-150 ease-unslop hover:bg-muted"
                          aria-label={`Increase quantity for ${c.name}`}
                        >
                          <Plus className="h-3 w-3" strokeWidth={1.5} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="space-y-3 border-t border-border pt-3 text-xs">
                  <div>
                    <label className="mb-1 block font-medium text-foreground">
                      Payment mode
                    </label>
                    <select
                      value={paymentMethod}
                      onChange={(e) =>
                        setPaymentMethod(
                          e.target.value as "CASH" | "WALLET"
                        )
                      }
                      className="h-10 w-full rounded-xl border border-input bg-background px-3 font-medium text-foreground focus:border-primary focus:outline-none"
                    >
                      <option value="CASH">Pay cash at counter</option>
                      <option value="WALLET">
                        Campteen wallet ({formatINR(walletBalance)})
                      </option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-foreground">
                      Kitchen notes (optional)
                    </label>
                    <input
                      type="text"
                      value={specialInstructions}
                      onChange={(e) => setSpecialInstructions(e.target.value)}
                      placeholder="e.g., Less spicy, extra chutney"
                      className="h-10 w-full rounded-xl border border-input bg-background px-3 text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                    />
                  </div>
                  <div className="rounded-xl bg-muted/65 p-3.5 space-y-1.5 tabular-nums">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Subtotal</span>
                      <span className="font-medium text-foreground">
                        {formatINR(cartSubtotal)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Discount</span>
                      <span className="font-medium text-[#16a34a] dark:text-[#4cc38a]">
                        -{formatINR(cartDiscount)}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-border pt-2 text-sm font-semibold text-foreground">
                      <span>Total payable</span>
                      <span className="text-primary">
                        {formatINR(cartTotal)}
                      </span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={placingOrder}
                  onClick={handleCheckout}
                  className="h-10 w-full rounded-full bg-primary text-xs font-medium text-primary-foreground transition-opacity duration-150 ease-unslop hover:opacity-90 disabled:opacity-50"
                >
                  {placingOrder
                    ? "Placing order…"
                    : isGuest
                      ? `Sign in to checkout · ${formatINR(cartTotal)}`
                      : `Place order · ${formatINR(cartTotal)}`}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* CROSS-OUTLET PRICE COMPARISON MODAL */}
      {compareModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-xl border border-border bg-card p-6 shadow-lift space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold tracking-tight text-foreground">
                Compare dish prices across outlets
              </h3>
              <button
                type="button"
                onClick={() => setCompareModalOpen(false)}
                className="rounded-lg p-1.5 text-muted-foreground transition-colors duration-150 ease-unslop hover:bg-muted hover:text-foreground"
                aria-label="Close price comparison"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {["Sandwich", "Bowl", "Rice", "Coffee", "Paneer", "Dosa"].map(
                (kw) => (
                  <button
                    key={kw}
                    type="button"
                    onClick={() => setCompareKeyword(kw)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors duration-150 ease-unslop ${
                      compareKeyword === kw
                        ? "bg-primary text-primary-foreground"
                        : "border border-border bg-muted/50 text-foreground hover:bg-muted"
                    }`}
                  >
                    {kw}
                  </button>
                )
              )}
            </div>

            <input
              type="search"
              value={compareKeyword}
              onChange={(e) => setCompareKeyword(e.target.value)}
              placeholder="Search dish keyword across outlets…"
              className="h-10 w-full rounded-lg border border-input bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
            />

            <div className="divide-y divide-border max-h-72 overflow-y-auto text-xs">
              {(compareMenuQuery.data ?? []).length === 0 ? (
                <p className="py-8 text-center text-muted-foreground">
                  No matching dishes found across active outlets.
                </p>
              ) : (
                (compareMenuQuery.data ?? []).map((item, idx) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between py-2.5"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-foreground">
                          {item.name}
                        </span>
                        {idx === 0 && (
                          <span className="rounded-md border border-[#16a34a]/30 bg-[#16a34a]/10 px-2 py-0.5 text-[11px] font-medium text-[#16a34a] dark:text-[#4cc38a]">
                            Lowest price
                          </span>
                        )}
                      </div>
                      <p className="text-muted-foreground">
                        {item.canteen_name} · ~{item.preparation_time} min
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-sm font-medium tabular-nums text-primary">
                        {formatINR(item.price)}
                      </span>
                      <button
                        type="button"
                        disabled={
                          item.is_available !== 1 || item.stock_quantity <= 0
                        }
                        onClick={() =>
                          handleAddItemToTray({
                            id: item.id,
                            canteenId: item.canteen_id,
                            canteenName: item.canteen_name || "Campus Outlet",
                            name: item.name,
                            price: Number(item.price),
                            dietaryType: item.dietary_type,
                            imageUrl: item.image_url,
                          })
                        }
                        className="h-8 rounded-lg bg-primary px-3 font-medium text-primary-foreground transition-opacity duration-150 ease-unslop hover:opacity-90 disabled:opacity-40"
                      >
                        Add
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* VOICE-ASSISTED DISH SEARCH MODAL */}
      {voiceModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md border border-border bg-card p-6 shadow-lift space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold tracking-tight text-foreground">
                Voice dish search
              </h3>
              <button
                type="button"
                onClick={() => setVoiceModalOpen(false)}
                className="rounded-lg p-1.5 text-muted-foreground transition-colors duration-150 ease-unslop hover:bg-muted hover:text-foreground"
                aria-label="Close voice search"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              Speak a dish name (such as “Paneer Bowl” or “Sandwich”) to filter the live menu.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={startVoiceSearch}
                className={`inline-flex h-10 items-center gap-1.5 rounded-lg px-4 text-xs font-medium text-white transition-opacity duration-150 ease-unslop hover:opacity-90 ${
                  isListening ? "bg-destructive" : "bg-primary"
                }`}
              >
                {isListening ? (
                  <>
                    <MicOff className="h-4 w-4" strokeWidth={1.5} /> Listening…
                  </>
                ) : (
                  <>
                    <Mic className="h-4 w-4" strokeWidth={1.5} /> Speak now
                  </>
                )}
              </button>
              <input
                type="text"
                value={voiceTranscript}
                onChange={(e) => {
                  setVoiceTranscript(e.target.value);
                  setMenuSearch(e.target.value);
                }}
                placeholder="Or type dish keyword here…"
                className="h-10 flex-1 rounded-lg border border-input bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setVoiceModalOpen(false)}
                className="h-9 rounded-lg bg-primary px-4 text-xs font-medium text-primary-foreground transition-opacity duration-150 ease-unslop hover:opacity-90"
              >
                Apply filter
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DISH DETAIL MODAL */}
      {detailDish && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
        >
          <div className="relative w-full max-w-md border border-border bg-card p-6 shadow-lift space-y-4">
            <button
              type="button"
              onClick={() => setDetailDish(null)}
              className="absolute right-4 top-4 rounded-lg bg-card/90 p-1.5 text-muted-foreground transition-colors duration-150 ease-unslop hover:bg-muted hover:text-foreground"
              aria-label="Close dish details"
            >
              <X className="h-4 w-4" strokeWidth={1.5} />
            </button>
            <img
              src={resolveDishPhoto(
                detailDish.image_url,
                detailDish.name,
                detailDish.category_name
              )}
              alt={detailDish.name}
              className="h-48 w-full object-cover border border-border"
            />
            <div className="flex items-center justify-between">
              <DietaryBadge type={detailDish.dietary_type} />
              <span className="text-lg font-semibold tabular-nums text-primary">
                {formatINR(detailDish.price)}
              </span>
            </div>
            <div>
              <h3 className="font-display text-xl font-semibold tracking-tight text-foreground">
                {detailDish.name}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {detailDish.description ||
                  "Prepared fresh to order by the outlet kitchen."}
              </p>
            </div>
            <div className="flex items-center justify-between border-t border-border/70 pt-3 text-xs tabular-nums text-muted-foreground">
              <span>Prep ~{detailDish.preparation_time} min</span>
              <span className="inline-flex items-center gap-1 text-foreground">
                <Star className="h-3.5 w-3.5 fill-primary text-primary" strokeWidth={1.5} />
                {Number(
                  detailDishReviewsQuery.data?.avgRating ??
                    detailDish.avg_rating ??
                    0
                ).toFixed(1)}{" "}
                ({detailDishReviewsQuery.data?.totalReviews ??
                  detailDish.total_reviews ??
                  0})
              </span>
              <span>{detailDish.stock_quantity} left</span>
            </div>

            <div className="max-h-48 overflow-y-auto rounded-xl border border-border bg-muted/30 p-3 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-medium text-foreground">
                  Verified customer reviews
                </span>
                <span className="text-[11px] tabular-nums text-muted-foreground">
                  {detailDishReviewsQuery.data?.totalReviews ?? 0} reviews
                </span>
              </div>
              {detailDishReviewsQuery.isLoading ? (
                <p className="text-muted-foreground py-2">Loading reviews…</p>
              ) : (detailDishReviewsQuery.data?.reviews ?? []).length === 0 ? (
                <p className="text-muted-foreground py-2">
                  No written reviews for this dish yet.
                </p>
              ) : (
                (detailDishReviewsQuery.data?.reviews ?? []).map((rev) => (
                  <div
                    key={rev.id}
                    className="rounded-lg border border-border bg-card p-2.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-foreground">
                        {rev.customer_name || "Customer"}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums text-primary">
                        <Star
                          className="h-3 w-3 fill-primary text-primary"
                          strokeWidth={1.5}
                        />
                        {rev.rating}
                      </span>
                    </div>
                    {rev.comment && (
                      <p className="text-muted-foreground leading-relaxed">
                        {rev.comment}
                      </p>
                    )}
                    {rev.manager_reply && (
                      <div className="rounded-md border border-border bg-muted/50 px-2.5 py-1.5 text-[11px]">
                        <span className="font-medium text-foreground">
                          Outlet reply:
                        </span>{" "}
                        <span className="text-muted-foreground">
                          {rev.manager_reply}
                        </span>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
            <button
              type="button"
              disabled={
                detailDish.is_available !== 1 || detailDish.stock_quantity <= 0
              }
              onClick={() => {
                if (selectedEst) {
                  handleAddItemToTray({
                    id: detailDish.id,
                    canteenId: selectedEst.id,
                    canteenName: selectedEst.name,
                    name: detailDish.name,
                    price: Number(detailDish.price),
                    dietaryType: detailDish.dietary_type,
                    imageUrl: detailDish.image_url,
                  });
                  setDetailDish(null);
                }
              }}
              className="h-10 w-full rounded-lg bg-primary text-xs font-medium text-primary-foreground transition-opacity duration-150 ease-unslop hover:opacity-90 disabled:opacity-40"
            >
              Add to tray · {formatINR(detailDish.price)}
            </button>
          </div>
        </div>
      )}

      {/* OUTLET REVIEWS MODAL */}
      {showOutletReviews && selectedEst && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="relative w-full max-w-lg border border-border bg-card p-6 shadow-lift space-y-4">
            <button
              type="button"
              onClick={() => setShowOutletReviews(false)}
              className="absolute right-4 top-4 rounded-lg p-1.5 text-muted-foreground transition-colors duration-150 ease-unslop hover:bg-muted hover:text-foreground"
              aria-label="Close outlet reviews"
            >
              <X className="h-4 w-4" strokeWidth={1.5} />
            </button>
            <div>
              <h3 className="text-base font-semibold tracking-tight text-foreground">
                {selectedEst.name} — Customer Reviews
              </h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Overall rating:{" "}
                <span className="font-mono tabular-nums text-foreground">
                  {Number(
                    outletReviewsQuery.data?.avgRating ??
                      selectedEst.avg_rating ??
                      0
                  ).toFixed(1)}
                  /5
                </span>{" "}
                ({outletReviewsQuery.data?.totalReviews ??
                  selectedEst.total_reviews ??
                  0}{" "}
                verified reviews)
              </p>
            </div>
            <div className="max-h-80 overflow-y-auto space-y-2.5 text-xs">
              {outletReviewsQuery.isLoading ? (
                <p className="py-6 text-center text-muted-foreground">
                  Loading reviews…
                </p>
              ) : (outletReviewsQuery.data?.reviews ?? []).length === 0 ? (
                <p className="py-6 text-center text-muted-foreground">
                  No reviews submitted for this outlet yet.
                </p>
              ) : (
                (outletReviewsQuery.data?.reviews ?? []).map((rev) => (
                  <div
                    key={rev.id}
                    className="rounded-xl border border-border bg-muted/30 p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-foreground">
                          {rev.customer_name || "Customer"}
                        </span>
                        <span className="rounded border border-border bg-card px-1.5 py-0.5 text-[10px] text-muted-foreground">
                          {rev.target_type === "CANTEEN"
                            ? "Outlet Experience"
                            : rev.dish_name || "Menu Item"}
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums text-primary">
                        <Star
                          className="h-3 w-3 fill-primary text-primary"
                          strokeWidth={1.5}
                        />
                        {rev.rating}
                      </span>
                    </div>
                    {rev.comment && (
                      <p className="text-muted-foreground leading-relaxed">
                        {rev.comment}
                      </p>
                    )}
                    {rev.manager_reply && (
                      <div className="rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11px]">
                        <span className="font-medium text-foreground">
                          Outlet reply:
                        </span>{" "}
                        <span className="text-muted-foreground">
                          {rev.manager_reply}
                        </span>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* REVIEW MODAL */}
      {reviewOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm border border-border bg-card p-6 shadow-lift space-y-4">
            <h3 className="text-base font-semibold tracking-tight text-foreground">
              {reviewOrder.reviewId ? "Update review for" : "Rate"}{" "}
              {reviewOrder.targetType === "CANTEEN"
                ? `${reviewOrder.dishName} (Outlet)`
                : `“${reviewOrder.dishName}”`}
            </h3>
            <form onSubmit={handleSubmitReview} className="space-y-3 text-xs">
              <div className="flex items-center gap-2">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setReviewRating(star)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-mono font-medium tabular-nums transition-colors duration-150 ease-unslop ${
                      reviewRating >= star
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    <Star
                      className={`h-3.5 w-3.5 ${
                        reviewRating >= star
                          ? "fill-primary text-primary"
                          : "text-muted-foreground"
                      }`}
                      strokeWidth={1.5}
                    />
                    {star}
                  </button>
                ))}
              </div>
              <textarea
                rows={3}
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                placeholder={
                  reviewOrder.targetType === "CANTEEN"
                    ? "Share your feedback on hygiene, speed, and counter service…"
                    : "Share your feedback on taste, portion, and speed…"
                }
                className="w-full rounded-lg border border-input bg-background p-3 text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              />
              <div className="flex items-center justify-between gap-2">
                {reviewOrder.reviewId ? (
                  <button
                    type="button"
                    onClick={() => handleDeleteReview(reviewOrder.reviewId!)}
                    className="h-9 rounded-lg border border-destructive/40 px-3 font-medium text-destructive transition-colors duration-150 ease-unslop hover:bg-destructive/10"
                  >
                    Delete
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setReviewOrder(null)}
                    className="h-9 rounded-lg border border-border bg-background px-4 font-medium text-foreground transition-colors duration-150 ease-unslop hover:bg-muted"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="h-9 rounded-lg bg-primary px-4 font-medium text-primary-foreground transition-opacity duration-150 ease-unslop hover:opacity-90"
                  >
                    {reviewOrder.reviewId ? "Save update" : "Submit review"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ORDER DETAILS & RECEIPT MODAL */}
      {receiptOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md border border-border bg-card p-6 shadow-lift space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-xs text-muted-foreground">
                  Counter receipt
                </span>
                <h3 className="text-base font-semibold tracking-tight text-foreground">
                  {receiptOrder.canteen_name_snapshot}
                </h3>
                <p className="font-mono text-xs tabular-nums text-muted-foreground">
                  {new Date(receiptOrder.created_at).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReceiptOrder(null)}
                className="rounded-lg p-1.5 text-muted-foreground transition-colors duration-150 ease-unslop hover:bg-muted hover:text-foreground"
                aria-label="Close receipt"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>

            <ThermalPickupTicket
              pickupToken={
                receiptOrder.pickup_token ||
                (receiptOrder.token_number
                  ? String(receiptOrder.token_number)
                  : "") ||
                receiptOrder.order_number.split("-").pop() ||
                receiptOrder.order_number
              }
              orderNumber={receiptOrder.order_number}
              canteenName={receiptOrder.canteen_name_snapshot}
              status={receiptOrder.status}
            />

            <div className="rounded-xl border border-border bg-muted/40 p-3.5 space-y-2 text-xs">
              {(receiptOrder.items ?? []).map((it) => (
                <div
                  key={it.id}
                  className="flex items-center justify-between gap-2"
                >
                  <span className="text-foreground">
                    <span className="font-mono tabular-nums">
                      {it.quantity}×
                    </span>{" "}
                    {it.item_name_snapshot}
                  </span>
                  <span className="font-mono font-medium tabular-nums text-foreground">
                    {formatINR(it.line_total)}
                  </span>
                </div>
              ))}
              <div className="border-t border-border pt-2 space-y-1">
                <div className="flex justify-between text-muted-foreground">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums">
                    {formatINR(receiptOrder.subtotal)}
                  </span>
                </div>
                {Number(receiptOrder.tax_amount) > 0 && (
                  <div className="flex justify-between text-muted-foreground">
                    <span>GST &amp; kitchen charges</span>
                    <span className="font-mono tabular-nums">
                      {formatINR(receiptOrder.tax_amount)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between pt-1 text-sm font-semibold text-foreground">
                  <span>Total paid</span>
                  <span className="font-mono tabular-nums text-primary">
                    {formatINR(receiptOrder.total_amount)}
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-muted/30 p-3.5 space-y-1.5 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Payment</span>
                <span className="font-medium text-foreground">
                  {receiptOrder.payment_method === "WALLET"
                    ? "Wallet"
                    : receiptOrder.payment_method === "CASH"
                      ? "Cash"
                      : "Online"}
                  {receiptOrder.payment_channel &&
                  receiptOrder.payment_channel !== receiptOrder.payment_method
                    ? ` · ${receiptOrder.payment_channel.toLowerCase()}`
                    : ""}{" "}
                  ({receiptOrder.payment_status.toLowerCase()})
                </span>
              </div>
              {receiptOrder.gateway_payment_id && (
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Payment ID</span>
                  <span className="font-mono text-[11px] text-foreground truncate">
                    {receiptOrder.gateway_payment_id}
                  </span>
                </div>
              )}
              {receiptOrder.transaction_ref && (
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Reference</span>
                  <span className="font-mono text-[11px] text-foreground truncate">
                    {receiptOrder.transaction_ref}
                  </span>
                </div>
              )}
              {receiptOrder.special_instructions && (
                <div className="pt-1 text-muted-foreground">
                  <span className="font-medium text-foreground">Note:</span>{" "}
                  {receiptOrder.special_instructions}
                </div>
              )}
              {receiptOrder.rejection_reason && (
                <div className="pt-1 text-[#dc2626] dark:text-[#e5484d]">
                  <span className="font-medium">Decline reason:</span>{" "}
                  {receiptOrder.rejection_reason}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setReceiptOrder(null)}
              className="h-10 w-full rounded-lg border border-border bg-background text-xs font-medium text-foreground transition-colors duration-150 ease-unslop hover:bg-muted"
            >
              Close receipt
            </button>
          </div>
        </div>
      )}

    </div>
  );
}
