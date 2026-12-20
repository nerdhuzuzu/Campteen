import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChefHat,
  ClipboardList,
  UtensilsCrossed,
  Boxes,
  BarChart3,
  Plus,
  Pencil,
  Trash2,
  Upload,
  Check,
  X,
  LogOut,
  Users,
  Search,
  AlertTriangle,
  Clock,
  ArrowUpRight,
  ArrowDownRight,
  Menu,
  Sun,
  Moon,
  Download,
  Settings,
  TrendingUp,
  CreditCard,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  ExternalLink,
  Star,
  MessageSquare,
  LayoutDashboard,
  History,
  Archive,
  Eye,
} from "lucide-react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import toast from "react-hot-toast";
import { apiV2, formatINR, getSocketV2, resolveMediaUrl } from "@/lib/api";
import { resolveDishPhoto } from "@/lib/dishImages";
import { exportRowsToCsv, exportRowsToExcel } from "@/lib/exportReport";
import { playKitchenAlertChime } from "@/lib/sound";
import { useShallow } from "zustand/react/shallow";
import { useV2Store } from "@/stores/v2Store";

type ManagerTab =
  | "overview"
  | "orders"
  | "history"
  | "menu"
  | "inventory"
  | "analytics"
  | "reviews"
  | "settings";

interface ManagerOrderItemRecord {
  id: string;
  item_name_snapshot: string;
  unit_price_snapshot?: number;
  quantity: number;
  line_total: number;
}

interface ManagerOrderRecord {
  id: string;
  order_number: string;
  token_number?: number | null;
  pickup_token?: string | null;
  elapsed_minutes?: number;
  expected_prep_minutes?: number;
  is_delayed?: boolean;
  customer_name: string;
  customer_email?: string | null;
  customer_phone?: string | null;
  status: string;
  subtotal?: number;
  tax_amount?: number;
  total_amount: number;
  payment_method: string;
  payment_status: string;
  payment_gateway_status?: string | null;
  transaction_ref?: string | null;
  gateway_order_id?: string | null;
  gateway_payment_id?: string | null;
  payment_channel?: string | null;
  failure_reason?: string | null;
  paid_at?: string | null;
  refund_id?: string | null;
  special_instructions: string | null;
  rejection_reason: string | null;
  queue_archived?: number | boolean;
  queue_archived_at?: string | null;
  completed_at?: string | null;
  cancelled_at?: string | null;
  created_at: string;
  items: ManagerOrderItemRecord[];
}

interface MenuItemRecord {
  id: string;
  canteen_id: string;
  category_id: string | null;
  category_name: string | null;
  name: string;
  description: string | null;
  price: number;
  dietary_type: "VEG" | "NON_VEG" | "VEGAN" | "EGG";
  preparation_time: number;
  stock_quantity: number;
  is_available: number;
  image_url: string | null;
  total_orders: number;
}

export function ManagerPortal() {
  const { user, logout, theme, toggleTheme } = useV2Store(
    useShallow((s) => ({
      user: s.user,
      logout: s.logout,
      theme: s.theme,
      toggleTheme: s.toggleTheme,
    }))
  );
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<ManagerTab>("overview");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [kdsMonitorMode, setKdsMonitorMode] = useState(false);
  const [kdsSoundEnabled, setKdsSoundEnabled] = useState(true);
  const [kdsPrioritySort, setKdsPrioritySort] = useState(true);
  const [orderFilter, setOrderFilter] = useState("ALL");
  const [paymentStatusFilter, setPaymentStatusFilter] = useState("ALL");
  const [paymentMethodFilter, setPaymentMethodFilter] = useState("ALL");
  const [txModalOrder, setTxModalOrder] = useState<{
    order_number: string;
    customer_name: string;
    total_amount: number;
    payment_method: string;
    payment_status: string;
    payment_gateway_status?: string | null;
    transaction_ref?: string | null;
    gateway_order_id?: string | null;
    gateway_payment_id?: string | null;
    payment_channel?: string | null;
    failure_reason?: string | null;
    paid_at?: string | null;
    refund_id?: string | null;
    created_at: string;
  } | null>(null);
  const [menuSearch, setMenuSearch] = useState("");
  const [analyticsPeriod, setAnalyticsPeriod] = useState<
    "all" | "daily" | "weekly" | "monthly" | "custom"
  >("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  // Menu Item Modal
  const [menuModalOpen, setMenuModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItemRecord | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [menuForm, setMenuForm] = useState({
    name: "",
    categoryId: "",
    description: "",
    price: "120",
    dietaryType: "VEG" as "VEG" | "NON_VEG" | "VEGAN" | "EGG",
    preparationTime: "10",
    stockQuantity: "50",
    isAvailable: true,
    imageUrl: "",
    imageId: "",
  });

  // Category Form
  const [catName, setCatName] = useState("");

  // Reject Order Modal
  const [rejectOrderId, setRejectOrderId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");

  // Live Order Queue Archive & Order History State
  const [archiveTargetOrder, setArchiveTargetOrder] =
    useState<ManagerOrderRecord | null>(null);
  const [archivingOrderId, setArchivingOrderId] = useState<string | null>(null);
  const [historySearch, setHistorySearch] = useState("");
  const [historyStatusFilter, setHistoryStatusFilter] = useState<
    "ALL" | "COMPLETED" | "CANCELLED" | "REJECTED" | "ARCHIVED"
  >("ALL");
  const [historyStartDate, setHistoryStartDate] = useState("");
  const [historyEndDate, setHistoryEndDate] = useState("");
  const [historyPage, setHistoryPage] = useState(1);
  const [selectedHistoryOrder, setSelectedHistoryOrder] =
    useState<ManagerOrderRecord | null>(null);

  // Inventory Form & Stock Movement Modal
  const [invForm, setInvForm] = useState({
    itemName: "",
    unit: "kg",
    quantity: "25",
    minThreshold: "5",
    unitCost: "50",
  });
  const [movementTarget, setMovementTarget] = useState<{
    id: string;
    name: string;
    unit: string;
  } | null>(null);
  const [movementType, setMovementType] = useState<
    "PURCHASE" | "RESTOCK" | "CONSUMPTION" | "WASTAGE" | "EXPIRY" | "ADJUSTMENT"
  >("PURCHASE");
  const [movementDirection, setMovementDirection] = useState<"ADD" | "DEDUCT">(
    "ADD"
  );
  const [movementQty, setMovementQty] = useState("10");
  const [movementReason, setMovementReason] = useState("");
  const [editingInv, setEditingInv] = useState<{
    id: string;
    itemName: string;
    unit: string;
    minThreshold: string;
    unitCost: string;
  } | null>(null);
  const [recipeTargetItem, setRecipeTargetItem] = useState<MenuItemRecord | null>(
    null
  );
  const [recipeRows, setRecipeRows] = useState<
    Array<{ inventoryId: string; quantityRequired: string }>
  >([]);

  // Crowd Count Input
  const [crowdInput, setCrowdInput] = useState("8");
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replySubmittingId, setReplySubmittingId] = useState<string | null>(
    null
  );

  // Outlet Settings Form
  const [settingsForm, setSettingsForm] = useState({
    openingTime: "08:00",
    closingTime: "20:00",
    description: "",
    contactPhone: "",
  });

  useEffect(() => {
    const socket = getSocketV2();
    if (user?.canteenId) {
      socket.emit("join:establishment", user.canteenId);
    }

    const onOrderCreated = (payload?: {
      order_number?: string;
      pickupToken?: string;
      payment_method?: string;
      payment_status?: string;
    }) => {
      if (
        kdsSoundEnabled &&
        (payload?.payment_method === "CASH" ||
          payload?.payment_method === "WALLET" ||
          payload?.payment_status === "PAID")
      ) {
        playKitchenAlertChime();
        toast.success(
          `New KDS Order #${payload?.pickupToken || payload?.order_number || ""}`
        );
      }
      void queryClient.invalidateQueries({ queryKey: ["v2-mgr-orders"] });
      void queryClient.invalidateQueries({
        queryKey: ["v2-mgr-orders-history"],
      });
      void queryClient.invalidateQueries({ queryKey: ["v2-mgr-analytics"] });
      void queryClient.invalidateQueries({ queryKey: ["v2-mgr-menu"] });
    };

    const onOrderEvent = (payload?: {
      paymentStatus?: string;
      orderNumber?: string;
      pickupToken?: string;
    }) => {
      if (kdsSoundEnabled && payload?.paymentStatus === "PAID") {
        playKitchenAlertChime();
        toast.success(
          `Confirmed Paid Order #${payload?.pickupToken || payload?.orderNumber || ""}`
        );
      }
      void queryClient.invalidateQueries({ queryKey: ["v2-mgr-orders"] });
      void queryClient.invalidateQueries({
        queryKey: ["v2-mgr-orders-history"],
      });
      void queryClient.invalidateQueries({ queryKey: ["v2-mgr-analytics"] });
      void queryClient.invalidateQueries({ queryKey: ["v2-mgr-menu"] });
    };

    const onEstUpdated = () => {
      void queryClient.invalidateQueries({ queryKey: ["v2-mgr-analytics"] });
    };

    const onMenuUpdated = () => {
      void queryClient.invalidateQueries({ queryKey: ["v2-mgr-menu"] });
      void queryClient.invalidateQueries({ queryKey: ["v2-mgr-recipes"] });
    };

    const onLowStockAlert = (payload?: {
      items?: Array<{ itemName: string }>;
    }) => {
      void queryClient.invalidateQueries({ queryKey: ["v2-mgr-inventory"] });
      if (payload?.items && payload.items.length > 0) {
        toast.error(
          `Low stock alert: ${payload.items.map((i) => i.itemName).join(", ")}`
        );
      }
    };

    socket.on("order:created", onOrderCreated);
    socket.on("order:updated", onOrderEvent);
    socket.on("payment:updated", onOrderEvent);
    socket.on("establishment:updated", onEstUpdated);
    socket.on("menu:updated", onMenuUpdated);
    socket.on("inventory:low_stock", onLowStockAlert);
    return () => {
      socket.off("order:created", onOrderCreated);
      socket.off("order:updated", onOrderEvent);
      socket.off("payment:updated", onOrderEvent);
      socket.off("establishment:updated", onEstUpdated);
      socket.off("menu:updated", onMenuUpdated);
      socket.off("inventory:low_stock", onLowStockAlert);
    };
  }, [user?.canteenId, queryClient, kdsSoundEnabled]);

  const analyticsQuery = useQuery({
    queryKey: ["v2-mgr-analytics", analyticsPeriod, startDate, endDate],
    queryFn: async () =>
      (
        await apiV2.get("/manager/analytics", {
          params: {
            ...(analyticsPeriod !== "all" && analyticsPeriod !== "custom"
              ? { period: analyticsPeriod }
              : {}),
            ...(startDate && endDate ? { startDate, endDate } : {}),
          },
        })
      ).data.data,
  });

  useEffect(() => {
    const est = analyticsQuery.data?.establishment;
    if (est) {
      setSettingsForm({
        openingTime: est.opening_time || "08:00",
        closingTime: est.closing_time || "20:00",
        description: est.description || "",
        contactPhone: est.contact_phone || "",
      });
    }
  }, [analyticsQuery.data?.establishment]);

  const ordersQuery = useQuery({
    queryKey: ["v2-mgr-orders"],
    queryFn: async () => (await apiV2.get("/manager/orders")).data.data,
    refetchInterval: 8000,
  });

  const historyQuery = useQuery<{
    orders: ManagerOrderRecord[];
    pagination: {
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    };
  }>({
    queryKey: [
      "v2-mgr-orders-history",
      historyStatusFilter,
      historySearch,
      historyStartDate,
      historyEndDate,
      historyPage,
    ],
    enabled: tab === "history",
    queryFn: async () => {
      const res = await apiV2.get("/manager/orders/history", {
        params: {
          status: historyStatusFilter,
          ...(historySearch.trim() ? { search: historySearch.trim() } : {}),
          ...(historyStartDate ? { startDate: historyStartDate } : {}),
          ...(historyEndDate ? { endDate: historyEndDate } : {}),
          page: historyPage,
          limit: 30,
        },
      });
      return {
        orders: res.data.data ?? [],
        pagination: res.data.pagination ?? {
          total: 0,
          page: 1,
          limit: 30,
          totalPages: 1,
        },
      };
    },
  });

  const categoriesQuery = useQuery({
    queryKey: ["v2-mgr-categories"],
    queryFn: async () => (await apiV2.get("/manager/categories")).data.data,
  });

  const menuQuery = useQuery<MenuItemRecord[]>({
    queryKey: ["v2-mgr-menu"],
    queryFn: async () => (await apiV2.get("/manager/menu")).data.data,
  });

  const inventoryQuery = useQuery({
    queryKey: ["v2-mgr-inventory"],
    queryFn: async () => (await apiV2.get("/manager/inventory")).data.data,
  });

  const recipesQuery = useQuery({
    queryKey: ["v2-mgr-recipes"],
    queryFn: async () => (await apiV2.get("/manager/recipes")).data.data,
  });

  const reviewsQuery = useQuery<{
    reviews: Array<{
      id: string;
      order_number: string | null;
      menu_item_name: string | null;
      target_type: "CANTEEN" | "MENU_ITEM";
      rating: number;
      comment: string | null;
      moderation_status: string;
      manager_reply: string | null;
      manager_replied_at: string | null;
      created_at: string;
      customer_name: string | null;
    }>;
    summary: {
      totalReviews: number;
      averageRating: number;
      pendingReplies: number;
    };
  }>({
    queryKey: ["v2-mgr-reviews"],
    queryFn: async () => {
      const res = await apiV2.get("/manager/reviews");
      return {
        reviews: res.data.data ?? [],
        summary: res.data.summary ?? {
          totalReviews: 0,
          averageRating: 0,
          pendingReplies: 0,
        },
      };
    },
  });

  const handleSubmitManagerReply = async (reviewId: string) => {
    const reply = (replyDrafts[reviewId] || "").trim();
    if (reply.length < 2) {
      toast.error("Please enter a short reply first.");
      return;
    }
    setReplySubmittingId(reviewId);
    try {
      await apiV2.post(`/manager/reviews/${reviewId}/reply`, { reply });
      toast.success("Official reply posted.");
      await queryClient.invalidateQueries({ queryKey: ["v2-mgr-reviews"] });
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Could not post reply.";
      toast.error(msg);
    } finally {
      setReplySubmittingId(null);
    }
  };

  const handleImageFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImage(true);
    try {
      const formData = new FormData();
      formData.append("image", file);
      const res = await apiV2.post("/manager/upload", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      setMenuForm((f) => ({
        ...f,
        imageUrl: res.data.data.imageUrl,
        imageId: res.data.data.imageId,
      }));
      toast.success("Dish image uploaded to persistent storage!");
    } catch {
      toast.error("Image upload failed (Max 5MB JPEG/PNG/WEBP).");
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSaveMenuItem = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        name: menuForm.name,
        categoryId: menuForm.categoryId || null,
        description: menuForm.description || null,
        price: Number(menuForm.price),
        dietaryType: menuForm.dietaryType,
        preparationTime: Number(menuForm.preparationTime),
        stockQuantity: Number(menuForm.stockQuantity),
        isAvailable: menuForm.isAvailable,
        imageUrl: menuForm.imageUrl || null,
        imageId: menuForm.imageId || null,
      };

      if (editingItem) {
        const res = await apiV2.put(`/manager/menu/${editingItem.id}`, payload);
        toast.success(res.data.message);
      } else {
        const res = await apiV2.post("/manager/menu", payload);
        toast.success(res.data.message);
      }
      setMenuModalOpen(false);
      setEditingItem(null);
      await queryClient.invalidateQueries({ queryKey: ["v2-mgr-menu"] });
      await queryClient.invalidateQueries({ queryKey: ["v2-mgr-analytics"] });
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Could not save food item.";
      toast.error(msg);
    }
  };

  const handleToggleItemAvailability = async (item: MenuItemRecord) => {
    try {
      const res = await apiV2.patch(`/manager/menu/${item.id}/availability`, {
        isAvailable: item.is_available !== 1,
      });
      toast.success(res.data.message);
      await queryClient.invalidateQueries({ queryKey: ["v2-mgr-menu"] });
    } catch {
      toast.error("Failed to toggle availability.");
    }
  };

  const handleDeleteMenuItem = async (id: string) => {
    try {
      const res = await apiV2.delete(`/manager/menu/${id}`);
      toast.success(res.data.message);
      await queryClient.invalidateQueries({ queryKey: ["v2-mgr-menu"] });
    } catch {
      toast.error("Failed to delete menu item.");
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    try {
      await apiV2.post("/manager/categories", { name: catName.trim() });
      setCatName("");
      toast.success("Menu category created!");
      await queryClient.invalidateQueries({ queryKey: ["v2-mgr-categories"] });
    } catch {
      toast.error("Could not create category.");
    }
  };

  const handleUpdateOrderStatus = async (
    orderId: string,
    status:
      | "ACCEPTED"
      | "PREPARING"
      | "READY"
      | "COMPLETED"
      | "CANCELLED"
      | "REJECTED",
    reason?: string
  ) => {
    try {
      const res = await apiV2.patch(`/manager/orders/${orderId}/status`, {
        status,
        rejectionReason: reason,
      });
      toast.success(res.data.message);
      setRejectOrderId(null);
      setRejectionReason("");
      await queryClient.invalidateQueries({ queryKey: ["v2-mgr-orders"] });
      await queryClient.invalidateQueries({
        queryKey: ["v2-mgr-orders-history"],
      });
      await queryClient.invalidateQueries({ queryKey: ["v2-mgr-analytics"] });
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Could not update order status.";
      toast.error(msg);
    }
  };

  const handleArchiveCompletedOrder = async (orderId: string) => {
    setArchivingOrderId(orderId);
    try {
      const res = await apiV2.patch(`/manager/orders/${orderId}/archive`);
      toast.success(
        res.data.message ||
          "Order removed from Live Order Queue and retained in Order History."
      );
      setArchiveTargetOrder(null);
      await queryClient.invalidateQueries({ queryKey: ["v2-mgr-orders"] });
      await queryClient.invalidateQueries({
        queryKey: ["v2-mgr-orders-history"],
      });
      await queryClient.invalidateQueries({ queryKey: ["v2-mgr-analytics"] });
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Could not remove order from Live Order Queue.";
      toast.error(msg);
    } finally {
      setArchivingOrderId(null);
    }
  };

  const handleCreateInventoryItem = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiV2.post("/manager/inventory", {
        itemName: invForm.itemName,
        unit: invForm.unit,
        quantity: Number(invForm.quantity),
        minThreshold: Number(invForm.minThreshold),
        unitCost: Number(invForm.unitCost),
      });
      setInvForm({
        itemName: "",
        unit: "kg",
        quantity: "25",
        minThreshold: "5",
        unitCost: "50",
      });
      toast.success("Inventory item saved!");
      await queryClient.invalidateQueries({ queryKey: ["v2-mgr-inventory"] });
      await queryClient.invalidateQueries({ queryKey: ["v2-mgr-analytics"] });
    } catch {
      toast.error("Could not create inventory item.");
    }
  };

  const handleRecordMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!movementTarget) return;
    try {
      await apiV2.post(`/manager/inventory/${movementTarget.id}/movement`, {
        movementType,
        quantity: Number(movementQty),
        direction: movementDirection,
        reason: movementReason || `${movementType} entry`,
      });
      toast.success("Inventory movement logged!");
      setMovementTarget(null);
      setMovementReason("");
      await queryClient.invalidateQueries({ queryKey: ["v2-mgr-inventory"] });
      await queryClient.invalidateQueries({ queryKey: ["v2-mgr-menu"] });
      await queryClient.invalidateQueries({ queryKey: ["v2-mgr-analytics"] });
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Could not record stock movement.";
      toast.error(msg);
    }
  };

  const handleUpdateInventoryItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingInv) return;
    try {
      await apiV2.put(`/manager/inventory/${editingInv.id}`, {
        itemName: editingInv.itemName,
        unit: editingInv.unit,
        minThreshold: Number(editingInv.minThreshold),
        unitCost: Number(editingInv.unitCost),
      });
      toast.success("Ingredient details updated!");
      setEditingInv(null);
      await queryClient.invalidateQueries({ queryKey: ["v2-mgr-inventory"] });
      await queryClient.invalidateQueries({ queryKey: ["v2-mgr-analytics"] });
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Could not update ingredient.";
      toast.error(msg);
    }
  };

  const handleDeleteInventoryItem = async (invId: string) => {
    try {
      await apiV2.delete(`/manager/inventory/${invId}`);
      toast.success("Ingredient removed from active inventory.");
      await queryClient.invalidateQueries({ queryKey: ["v2-mgr-inventory"] });
      await queryClient.invalidateQueries({ queryKey: ["v2-mgr-recipes"] });
      await queryClient.invalidateQueries({ queryKey: ["v2-mgr-menu"] });
      await queryClient.invalidateQueries({ queryKey: ["v2-mgr-analytics"] });
    } catch {
      toast.error("Could not delete ingredient.");
    }
  };

  const openRecipeEditor = (item: MenuItemRecord) => {
    const existing = (recipesQuery.data ?? [])
      .filter(
        (r: { menu_item_id: string }) => r.menu_item_id === item.id
      )
      .map(
        (r: { inventory_id: string; quantity_required: number }) => ({
          inventoryId: r.inventory_id,
          quantityRequired: String(r.quantity_required),
        })
      );
    setRecipeRows(
      existing.length > 0
        ? existing
        : [{ inventoryId: inventoryItems[0]?.id || "", quantityRequired: "0.2" }]
    );
    setRecipeTargetItem(item);
  };

  const handleSaveRecipe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recipeTargetItem) return;
    try {
      const payload = {
        ingredients: recipeRows
          .filter((r) => r.inventoryId && Number(r.quantityRequired) > 0)
          .map((r) => ({
            inventoryId: r.inventoryId,
            quantityRequired: Number(r.quantityRequired),
          })),
      };
      const res = await apiV2.put(
        `/manager/recipes/${recipeTargetItem.id}`,
        payload
      );
      toast.success(res.data.message || "Recipe updated!");
      setRecipeTargetItem(null);
      await queryClient.invalidateQueries({ queryKey: ["v2-mgr-recipes"] });
      await queryClient.invalidateQueries({ queryKey: ["v2-mgr-menu"] });
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Could not save dish recipe.";
      toast.error(msg);
    }
  };

  const handleUpdateCrowd = async () => {
    try {
      const res = await apiV2.post("/manager/crowd", {
        peopleCount: Number(crowdInput),
      });
      toast.success(res.data.message);
      await queryClient.invalidateQueries({ queryKey: ["v2-mgr-analytics"] });
    } catch {
      toast.error("Failed to update crowd count.");
    }
  };

  const handleSaveOutletSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiV2.patch("/manager/settings", settingsForm);
      toast.success(res.data.message || "Outlet operating settings updated!");
      await queryClient.invalidateQueries({ queryKey: ["v2-mgr-analytics"] });
    } catch {
      toast.error("Could not update outlet settings.");
    }
  };

  const buildManagerReportRows = () => {
    const data = analyticsQuery.data;
    if (!data) return null;
    const s = data.summary || {};
    return [
      ["Metric", "Value"],
      ["Establishment", data.establishment?.name || ""],
      ["Report Period", String(data.period || analyticsPeriod)],
      ["Today Orders", String(s.todayOrders ?? 0)],
      ["Today Revenue (INR)", String(s.todayRevenue ?? 0)],
      ["Weekly Revenue (INR)", String(s.weeklyRevenue ?? 0)],
      ["Monthly Revenue (INR)", String(s.monthlyRevenue ?? 0)],
      ["Annual Revenue (INR)", String(s.annualRevenue ?? 0)],
      ["Total Revenue (INR)", String(s.totalRevenue ?? 0)],
      ["Average Order Value (INR)", String(s.averageOrderValue ?? 0)],
      ["Completed Orders", String(s.completedOrders ?? 0)],
      ["Rejected Orders", String(s.rejectedOrders ?? 0)],
      ["Cancelled Orders", String(s.cancelledOrders ?? 0)],
      ["Total Inventory Value (INR)", String(s.totalInventoryValue ?? 0)],
      ["Ingredient Consumption Cost (INR)", String(s.consumptionCost ?? 0)],
      ["Wastage & Expiry Cost (INR)", String(s.wastageCost ?? 0)],
      [
        "Estimated Gross Profit (INR)",
        s.hasCostData && s.estimatedGrossProfit !== null
          ? String(s.estimatedGrossProfit)
          : "N/A (Set ingredient unit costs)",
      ],
      ["Outlet Rating", String(s.averageRating ?? 0)],
      ["Low Stock Count", String(s.lowStockCount ?? 0)],
      ["Out of Stock Count", String(s.outOfStockCount ?? 0)],
      [],
      ["Item Performance", "Units Sold", "Revenue (INR)"],
      ...(data.popularItems ?? []).map(
        (p: {
          name: string;
          total_sold?: number;
          total_orders?: number;
          total_revenue?: number;
        }) => [
          p.name,
          String(p.total_sold ?? p.total_orders ?? 0),
          String(p.total_revenue ?? 0),
        ]
      ),
      [],
      ["Wastage & Expiry Item", "Type", "Qty", "Cost (INR)"],
      ...(data.wastageBreakdown ?? []).map(
        (w: {
          item_name: string;
          movement_type: string;
          quantity: number;
          unit: string;
          cost: number;
        }) => [
          w.item_name,
          w.movement_type,
          `${w.quantity} ${w.unit}`,
          String(Number(w.cost || 0).toFixed(2)),
        ]
      ),
    ];
  };

  const handleExportManagerCsv = () => {
    const rows = buildManagerReportRows();
    if (!rows) return;
    exportRowsToCsv(
      rows,
      `campteen-manager-analytics-${new Date().toISOString().slice(0, 10)}.csv`
    );
    toast.success("Establishment analytics exported to CSV!");
  };

  const handleExportManagerExcel = () => {
    const rows = buildManagerReportRows();
    if (!rows) return;
    exportRowsToExcel(
      `${analyticsQuery.data?.establishment?.name || "Campteen"} Analytics`,
      rows,
      `campteen-manager-analytics-${new Date().toISOString().slice(0, 10)}.xls`
    );
    toast.success("Establishment analytics exported to Excel (.xls)!");
  };

  const establishment = analyticsQuery.data?.establishment;
  const summary = analyticsQuery.data?.summary;
  const orders = ordersQuery.data ?? [];
  const categories = categoriesQuery.data ?? [];
  const menuItems = menuQuery.data ?? [];
  const inventoryItems = inventoryQuery.data?.items ?? [];
  const inventoryMovements = inventoryQuery.data?.movements ?? [];

  const filteredOrders = orders
    .filter(
      (o: {
        status: string;
        payment_status: string;
        payment_method: string;
      }) => {
        const matchOrder = orderFilter === "ALL" || o.status === orderFilter;
        const matchPayStatus =
          paymentStatusFilter === "ALL" || o.payment_status === paymentStatusFilter;
        const matchPayMethod =
          paymentMethodFilter === "ALL" || o.payment_method === paymentMethodFilter;
        return matchOrder && matchPayStatus && matchPayMethod;
      }
    )
    .slice()
    .sort(
      (
        a: { status: string; is_delayed?: boolean; created_at: string },
        b: { status: string; is_delayed?: boolean; created_at: string }
      ) => {
        if (!kdsPrioritySort) {
          return (
            new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
          );
        }
        const rank: Record<string, number> = {
          PLACED: 1,
          ACCEPTED: 2,
          PREPARING: 3,
          READY: 4,
          COMPLETED: 5,
          CANCELLED: 6,
          REJECTED: 7,
        };
        const aActive = (rank[a.status] ?? 9) <= 4;
        const bActive = (rank[b.status] ?? 9) <= 4;
        if (aActive !== bActive) return aActive ? -1 : 1;
        if (Boolean(a.is_delayed) !== Boolean(b.is_delayed)) {
          return a.is_delayed ? -1 : 1;
        }
        const rDiff = (rank[a.status] ?? 9) - (rank[b.status] ?? 9);
        if (rDiff !== 0) return rDiff;
        return (
          new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
        );
      }
    );

  const filteredMenu = menuItems.filter((m) =>
    menuSearch.trim()
      ? m.name.toLowerCase().includes(menuSearch.trim().toLowerCase())
      : true
  );

  const navItems: Array<{
    id: ManagerTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: "overview", label: "Dashboard Overview", icon: LayoutDashboard },
    { id: "orders", label: "Live Order Queue", icon: ClipboardList },
    { id: "history", label: "Order History", icon: History },
    { id: "menu", label: "Menu", icon: UtensilsCrossed },
    { id: "inventory", label: "Smart Inventory", icon: Boxes },
    { id: "analytics", label: "Sales & Analytics", icon: BarChart3 },
    { id: "reviews", label: "Ratings & Reviews", icon: MessageSquare },
    { id: "settings", label: "Outlet Settings", icon: Settings },
  ];

  const SidebarContent = ({ onSelect }: { onSelect?: () => void }) => (
    <div className="flex h-full flex-col justify-between p-4">
      <div>
        <div className="flex items-center gap-3 border-b border-border px-2 pb-4 pt-1">
          <div className="flex h-9 w-9 items-center justify-center bg-[#173E32] text-[#F8F7F1]">
            <ChefHat className="h-4 w-4" strokeWidth={1.75} />
          </div>
          <div className="truncate">
            <span className="font-display text-lg font-semibold uppercase tracking-[0.06em] text-foreground">
              Campteen
            </span>
            <span className="block truncate text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
              {establishment?.name || user?.canteenName || "Canteen Ops"}
            </span>
          </div>
        </div>

        <nav className="mt-5 space-y-1">
          {navItems.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                onSelect?.();
              }}
              className={`flex w-full items-center gap-3 px-3 py-2.5 text-left text-xs font-medium transition-colors ${
                tab === id
                  ? "border-l-2 border-[#173E32] bg-card text-foreground font-semibold"
                  : "text-muted-foreground hover:bg-card/60 hover:text-foreground"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{label}</span>
            </button>
          ))}
        </nav>
      </div>

      <div className="border-t border-border pt-4">
        <div className="flex items-center justify-between px-2 py-2">
          <div className="truncate">
            <p className="truncate text-xs font-semibold text-foreground">
              {user?.fullName}
            </p>
            <p className="truncate text-[11px] text-muted-foreground">
              {user?.email}
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              await logout();
              navigate("/login/manager");
            }}
            className="border border-border bg-card p-2 text-muted-foreground hover:text-destructive transition-colors"
            title="Sign Out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Desktop Sidebar (Hidden in distraction-free KDS Monitor Mode) */}
      {!kdsMonitorMode && (
        <aside className="hidden w-64 shrink-0 border-r border-border bg-surface-secondary lg:block">
          <SidebarContent />
        </aside>
      )}

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-64 border-r border-border bg-surface-secondary">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-3 p-1.5 text-muted-foreground hover:text-foreground"
            >
              <X className="h-5 w-5" />
            </button>
            <SidebarContent onSelect={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex flex-1 flex-col min-w-0">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-border bg-background/95 backdrop-blur-xs px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="border border-border bg-card p-2 text-muted-foreground hover:text-foreground lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="inline-flex items-center gap-2 border border-border bg-card px-3 py-1 text-[11px] uppercase tracking-wider font-medium text-foreground">
              <span className="h-1.5 w-1.5 rounded-full bg-[#173E32] dark:bg-[#8ec9ad]" />
              Kitchen Live
            </span>
            <span className="hidden sm:inline-block text-xs text-muted-foreground">
              {establishment?.name || user?.canteenName} · Hours:{" "}
              {establishment?.opening_time || "08:00"}–
              {establishment?.closing_time || "20:00"} · Crowd:{" "}
              <strong className="text-foreground">
                {establishment?.crowd_level || "LOW"}
              </strong>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setEditingItem(null);
                setMenuForm({
                  name: "",
                  categoryId: categories[0]?.id || "",
                  description: "",
                  price: "120",
                  dietaryType: "VEG",
                  preparationTime: "10",
                  stockQuantity: "50",
                  isAvailable: true,
                  imageUrl: "",
                  imageId: "",
                });
                setMenuModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#173E32] px-4 py-2 text-xs font-medium text-[#F8F7F1] hover:opacity-90 transition-opacity"
            >
              <Plus className="h-4 w-4" />{" "}
              <span className="hidden sm:inline">Add Dish to Menu</span>
              <span className="sm:hidden">Add Dish</span>
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              className="border border-border bg-card p-2 text-muted-foreground hover:text-foreground transition-colors"
              aria-label="Toggle theme"
            >
              {theme === "dark" ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8 space-y-6">
          {/* ================================================================= */}
          {/* TAB 0: MANAGER OVERVIEW DASHBOARD                                 */}
          {/* ================================================================= */}
          {tab === "overview" && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="font-display text-xl sm:text-2xl font-semibold text-foreground">
                    Dashboard Overview
                  </h1>
                  <p className="text-xs text-muted-foreground">
                    Daily performance snapshot for{" "}
                    <span className="font-semibold text-foreground">
                      {establishment?.name || user?.canteenName || "your outlet"}
                    </span>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setTab("orders")}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#173E32] px-4 text-xs font-medium text-[#F8F7F1] hover:opacity-90 transition-opacity"
                  >
                    <ClipboardList className="h-3.5 w-3.5" />
                    Open Live Queue
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab("menu")}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-xs font-medium text-foreground hover:bg-muted transition-colors"
                  >
                    <UtensilsCrossed className="h-3.5 w-3.5" />
                    Manage Menu
                  </button>
                </div>
              </div>

              {/* Primary Overview KPI Strip (Overview Only) */}
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <div className="rounded-sm border border-border bg-card p-4 sm:p-5 shadow-soft">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Today’s Orders
                  </span>
                  <p className="mt-1.5 font-display text-2xl sm:text-3xl font-semibold text-foreground">
                    {summary?.todayOrders ?? 0}
                  </p>
                  <span className="text-[11px] text-muted-foreground">
                    AOV: {formatINR(summary?.averageOrderValue ?? 0)}
                  </span>
                </div>
                <div className="rounded-sm border border-border bg-card p-4 sm:p-5 shadow-soft">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Today’s Revenue
                  </span>
                  <p className="mt-1.5 font-display text-2xl sm:text-3xl font-semibold text-ops-600 dark:text-emerald-400">
                    {formatINR(summary?.todayRevenue ?? 0)}
                  </p>
                  <span className="text-[11px] text-muted-foreground">
                    Month: {formatINR(summary?.monthlyRevenue ?? 0)}
                  </span>
                </div>
                <div className="rounded-sm border border-border bg-card p-4 sm:p-5 shadow-soft">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Active / Completed
                  </span>
                  <p className="mt-1.5 font-display text-2xl sm:text-3xl font-semibold text-foreground">
                    {summary?.pendingOrders ?? 0}{" "}
                    <span className="text-base font-medium text-muted-foreground">
                      / {summary?.completedOrders ?? 0}
                    </span>
                  </p>
                  <span className="text-[11px] text-muted-foreground">
                    Avg Prep: ~{summary?.avgPrepTimeMinutes ?? 10}m
                  </span>
                </div>
                <div className="rounded-sm border border-border bg-card p-4 sm:p-5 shadow-soft">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Inventory Alerts
                  </span>
                  <p className="mt-1.5 font-display text-2xl sm:text-3xl font-semibold text-amber-600">
                    {summary?.lowStockCount ?? 0}
                  </p>
                  <span className="text-[11px] text-muted-foreground">
                    Stock Value: {formatINR(summary?.totalInventoryValue ?? 0)}
                  </span>
                </div>
              </div>

              {/* Operational Snapshot Cards */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <div className="rounded-sm border border-border bg-card p-5 shadow-soft space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Kitchen Status
                    </span>
                    <Clock className="h-4 w-4 text-muted-foreground" />
                  </div>
                  <p className="text-sm text-foreground">
                    <span className="font-semibold">{summary?.pendingOrders ?? 0}</span> active orders waiting or in preparation,{" "}
                    <span className="font-semibold">{summary?.completedOrders ?? 0}</span> completed overall.
                  </p>
                  <button
                    type="button"
                    onClick={() => setTab("orders")}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#173E32] dark:text-emerald-400 hover:underline"
                  >
                    Go to Live Order Queue <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="rounded-sm border border-border bg-card p-5 shadow-soft space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Menu & Stock Readiness
                    </span>
                    <UtensilsCrossed className="h-4 w-4 text-muted-foreground" />
                  </div>
                  <p className="text-sm text-foreground">
                    <span className="font-semibold">
                      {menuItems.filter((m) => m.is_available === 1).length}
                    </span>{" "}
                    of {menuItems.length} menu dishes currently available ·{" "}
                    <span className="font-semibold text-amber-600">
                      {summary?.lowStockCount ?? 0}
                    </span>{" "}
                    low-stock alerts.
                  </p>
                  <div className="flex items-center gap-4">
                    <button
                      type="button"
                      onClick={() => setTab("menu")}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#173E32] dark:text-emerald-400 hover:underline"
                    >
                      Open Menu <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab("inventory")}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#173E32] dark:text-emerald-400 hover:underline"
                    >
                      Check Stock <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="rounded-sm border border-border bg-card p-5 shadow-soft space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Reviews & Counter Board
                    </span>
                    <Star className="h-4 w-4 text-amber-500" />
                  </div>
                  <p className="text-sm text-foreground">
                    Rating:{" "}
                    <span className="font-semibold">
                      {Number(reviewsQuery.data?.summary?.averageRating ?? 0).toFixed(1)}★
                    </span>{" "}
                    ({reviewsQuery.data?.summary?.totalReviews ?? 0} reviews ·{" "}
                    {reviewsQuery.data?.summary?.pendingReplies ?? 0} awaiting reply)
                  </p>
                  <div className="flex items-center gap-4">
                    <button
                      type="button"
                      onClick={() => setTab("reviews")}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#173E32] dark:text-emerald-400 hover:underline"
                    >
                      View Reviews <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                    {user?.canteenId && (
                      <a
                        href={`/pickup/${user.canteenId}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#173E32] dark:text-emerald-400 hover:underline"
                      >
                        Pickup Display <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ================================================================= */}
          {/* TAB 1: LIVE ORDER QUEUE (KDS)                                     */}
          {/* ================================================================= */}
          {tab === "orders" && (
            <div className="space-y-4">
              {/* Order Management Sub-Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
                <div className="inline-flex rounded-xl border border-border bg-muted/40 p-1">
                  <button
                    type="button"
                    onClick={() => setTab("orders")}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-card px-3.5 py-1.5 text-xs font-bold text-foreground shadow-soft"
                  >
                    <ClipboardList className="h-3.5 w-3.5 text-ops-600 dark:text-emerald-400" />
                    Live Order Queue ({orders.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHistoryPage(1);
                      setTab("history");
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <History className="h-3.5 w-3.5" />
                    Order History
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-semibold text-foreground">
                    Live Order Queue ({filteredOrders.length})
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Active tickets stay prioritized by urgency · Completed orders remain here until manually removed
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setKdsSoundEnabled((v) => !v)}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-bold transition ${
                      kdsSoundEnabled
                        ? "border-ops-600 bg-ops-600/10 text-ops-600 dark:text-emerald-300"
                        : "border-border bg-card text-muted-foreground"
                    }`}
                    title="Toggle kitchen chime on new incoming orders"
                  >
                    {kdsSoundEnabled ? (
                      <Volume2 className="h-3.5 w-3.5" />
                    ) : (
                      <VolumeX className="h-3.5 w-3.5" />
                    )}
                    {kdsSoundEnabled ? "Sound On" : "Muted"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setKdsPrioritySort((v) => !v)}
                    className={`inline-flex h-8 items-center gap-1 rounded-xl border px-2.5 text-xs font-bold transition ${
                      kdsPrioritySort
                        ? "border-ops-600 bg-ops-600 text-white"
                        : "border-border bg-card text-foreground"
                    }`}
                  >
                    {kdsPrioritySort ? "Priority Sort" : "Newest First"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setKdsMonitorMode((v) => !v)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-border bg-card px-2.5 text-xs font-bold text-foreground hover:bg-muted"
                  >
                    {kdsMonitorMode ? (
                      <>
                        <Minimize2 className="h-3.5 w-3.5" /> Exit Monitor
                      </>
                    ) : (
                      <>
                        <Maximize2 className="h-3.5 w-3.5" /> KDS Monitor
                      </>
                    )}
                  </button>
                  {user?.canteenId && (
                    <a
                      href={`/pickup/${user.canteenId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-border bg-card px-2.5 text-xs font-bold text-ops-600 hover:bg-muted dark:text-emerald-400"
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> Pickup Board
                    </a>
                  )}
                  <select
                    value={paymentStatusFilter}
                    onChange={(e) => setPaymentStatusFilter(e.target.value)}
                    aria-label="Filter orders by payment status"
                    className="h-8 rounded-xl border border-border bg-card px-2.5 text-xs font-bold text-foreground"
                  >
                    <option value="ALL">All Payments</option>
                    <option value="PAID">Paid</option>
                    <option value="PENDING">Payment Pending</option>
                    <option value="FAILED">Payment Failed</option>
                    <option value="REFUNDED">Refunded</option>
                  </select>
                  <select
                    value={paymentMethodFilter}
                    onChange={(e) => setPaymentMethodFilter(e.target.value)}
                    aria-label="Filter orders by payment method"
                    className="h-8 rounded-xl border border-border bg-card px-2.5 text-xs font-bold text-foreground"
                  >
                    <option value="ALL">All Methods</option>
                    <option value="CASH">Cash</option>
                    <option value="WALLET">Wallet</option>
                  </select>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { key: "ALL", label: "ALL" },
                  { key: "PLACED", label: "NEW" },
                  { key: "ACCEPTED", label: "ACCEPTED" },
                  { key: "PREPARING", label: "PREPARING" },
                  { key: "READY", label: "READY" },
                  { key: "COMPLETED", label: "COMPLETED" },
                  { key: "CANCELLED", label: "CANCELLED" },
                  { key: "REJECTED", label: "REJECTED" },
                ].map((st) => (
                  <button
                    key={st.key}
                    type="button"
                    onClick={() => setOrderFilter(st.key)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                      orderFilter === st.key
                        ? "bg-ops-600 text-white"
                        : "bg-card border border-border text-slate-600 dark:text-slate-300 hover:bg-slate-100"
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>

              {ordersQuery.isLoading ? (
                <div className="rounded-sm border border-border bg-card p-12 text-center text-xs font-semibold text-muted-foreground">
                  Loading live order queue…
                </div>
              ) : ordersQuery.isError ? (
                <div className="rounded-sm border border-red-300 bg-red-50/60 dark:bg-red-950/20 p-8 text-center space-y-2">
                  <p className="text-xs font-bold text-red-700 dark:text-red-300">
                    Could not load Live Order Queue.
                  </p>
                  <button
                    type="button"
                    onClick={() => void ordersQuery.refetch()}
                    className="rounded-xl border border-red-300 bg-card px-3 py-1.5 text-xs font-bold text-foreground hover:bg-muted"
                  >
                    Retry
                  </button>
                </div>
              ) : filteredOrders.length === 0 ? (
                <div className="rounded-sm border border-border bg-card p-14 text-center">
                  <ClipboardList className="mx-auto h-9 w-9 text-slate-300" />
                  <h3 className="mt-3 font-display text-sm font-bold text-foreground">
                    No orders in this queue
                  </h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Incoming customer orders stream here automatically via Socket.IO.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {filteredOrders.map(
                    (o: {
                      id: string;
                      order_number: string;
                      token_number?: number | null;
                      pickup_token?: string | null;
                      elapsed_minutes?: number;
                      expected_prep_minutes?: number;
                      is_delayed?: boolean;
                      customer_name: string;
                      status: string;
                      total_amount: number;
                      payment_method: string;
                      payment_status: string;
                      payment_gateway_status?: string | null;
                      transaction_ref?: string | null;
                      gateway_order_id?: string | null;
                      gateway_payment_id?: string | null;
                      payment_channel?: string | null;
                      failure_reason?: string | null;
                      paid_at?: string | null;
                      refund_id?: string | null;
                      special_instructions: string | null;
                      rejection_reason: string | null;
                      created_at: string;
                      items: Array<{
                        id: string;
                        item_name_snapshot: string;
                        quantity: number;
                        line_total: number;
                      }>;
                    }) => {
                      const isOnlineUnpaid =
                        o.payment_method !== "CASH" &&
                        o.payment_status !== "PAID";
                      const displayToken =
                        o.pickup_token ||
                        (o.token_number ? String(o.token_number) : "") ||
                        o.order_number.split("-").pop() ||
                        o.order_number;
                      const isDelayed = Boolean(o.is_delayed);
                      const isCompleted = o.status === "COMPLETED";
                      const isInactiveTerminal =
                        o.status === "CANCELLED" || o.status === "REJECTED";
                      return (
                      <div
                        key={o.id}
                        className={`flex flex-col justify-between rounded-2xl border p-5 shadow-soft space-y-4 ${
                          isDelayed
                            ? "border-amber-500/80 bg-card ring-1 ring-amber-500/30"
                            : isCompleted
                              ? "border-emerald-500/45 bg-emerald-50/25 dark:bg-emerald-950/15"
                              : isInactiveTerminal
                                ? "border-border bg-muted/25"
                                : "border-border bg-card"
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="rounded-lg bg-ops-500/10 border border-ops-500/30 px-2.5 py-1 font-mono text-sm font-semibold tabular-nums text-ops-600 dark:text-emerald-400">
                                Token #{displayToken}
                              </span>
                              <span className="truncate font-mono text-xs text-muted-foreground">
                                ({o.order_number})
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {isDelayed && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                                  <AlertTriangle className="h-3 w-3" />
                                  Delayed · {o.elapsed_minutes}m
                                </span>
                              )}
                              <span
                                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                  o.status === "PLACED"
                                    ? "bg-amber-100 text-amber-800"
                                    : o.status === "COMPLETED"
                                      ? "bg-emerald-100 text-emerald-800"
                                      : o.status === "REJECTED" ||
                                          o.status === "CANCELLED"
                                        ? "bg-red-100 text-red-700"
                                        : "bg-ops-600 text-white"
                                }`}
                              >
                                {o.status === "PLACED" ? "NEW" : o.status}
                              </span>
                            </div>
                          </div>
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-slate-600 dark:text-slate-300">
                              {o.customer_name} •{" "}
                              <strong className="text-foreground">
                                {formatINR(o.total_amount)}
                              </strong>
                            </span>
                            <button
                              type="button"
                              onClick={() => setTxModalOrder(o)}
                              className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold transition ${
                                o.payment_status === "PAID"
                                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300"
                                  : o.payment_status === "FAILED"
                                    ? "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300"
                                    : o.payment_status === "REFUNDED"
                                      ? "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200"
                                      : "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300"
                              }`}
                            >
                              <CreditCard className="h-3 w-3" />
                              {o.payment_method === "CASH"
                                ? "Cash"
                                : o.payment_method === "WALLET"
                                  ? "Wallet"
                                  : "Online"}
                              {o.payment_channel &&
                              o.payment_channel !== o.payment_method
                                ? ` · ${o.payment_channel}`
                                : ""}{" "}
                              ({o.payment_status})
                            </button>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                            <span>
                              <Clock className="inline h-3 w-3 mr-1" />
                              {new Date(o.created_at).toLocaleTimeString()}
                            </span>
                            {(o.gateway_payment_id || o.transaction_ref) && (
                              <button
                                type="button"
                                onClick={() => setTxModalOrder(o)}
                                className="font-mono text-[10px] underline hover:text-foreground"
                              >
                                {o.gateway_payment_id || o.transaction_ref}
                              </button>
                            )}
                          </div>

                          <div className="mt-3 divide-y divide-slate-200/60 dark:divide-slate-800 rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 text-xs">
                            {(o.items ?? []).map((it) => (
                              <div
                                key={it.id}
                                className="flex justify-between py-1 font-bold text-slate-800 dark:text-slate-200"
                              >
                                <span>
                                  {it.quantity} × {it.item_name_snapshot}
                                </span>
                                <span>{formatINR(it.line_total)}</span>
                              </div>
                            ))}
                          </div>

                          {o.special_instructions && (
                            <p className="mt-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-2.5 text-xs text-amber-900 dark:text-amber-200">
                              <strong>Chef Note:</strong> {o.special_instructions}
                            </p>
                          )}
                          {o.rejection_reason && (
                            <p className="mt-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 p-2.5 text-xs text-red-700 dark:text-red-300">
                              <strong>Rejected:</strong> {o.rejection_reason}
                            </p>
                          )}
                          {isOnlineUnpaid && o.status !== "REJECTED" && (
                            <p className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50/80 p-2.5 text-[11px] font-semibold text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                              Payment status is pending verification. Unpaid non-cash orders cannot be accepted manually.
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap gap-2 pt-3 border-t border-border">
                          {o.status === "PLACED" && (
                            <>
                              <button
                                type="button"
                                disabled={isOnlineUnpaid}
                                onClick={() =>
                                  handleUpdateOrderStatus(o.id, "ACCEPTED")
                                }
                                className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl bg-ops-600 px-3 py-2 text-xs font-bold text-white hover:bg-ops-700 disabled:opacity-40"
                              >
                                <Check className="h-3.5 w-3.5" />{" "}
                                {isOnlineUnpaid ? "Payment Pending" : "Accept Order"}
                              </button>
                              <button
                                type="button"
                                onClick={() => setRejectOrderId(o.id)}
                                className="inline-flex items-center justify-center gap-1 rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-100"
                              >
                                <X className="h-3.5 w-3.5" /> Reject
                              </button>
                            </>
                          )}
                          {o.status === "ACCEPTED" && (
                            <div className="flex w-full gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateOrderStatus(o.id, "PREPARING")
                                }
                                className="flex-1 rounded-xl bg-accent-500 px-3 py-2 text-xs font-bold text-white hover:bg-accent-600"
                              >
                                Start Preparing →
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateOrderStatus(
                                    o.id,
                                    "CANCELLED",
                                    "Cancelled by kitchen"
                                  )
                                }
                                className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-100"
                              >
                                Cancel
                              </button>
                            </div>
                          )}
                          {o.status === "PREPARING" && (
                            <div className="flex w-full gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateOrderStatus(o.id, "READY")
                                }
                                className="flex-1 rounded-xl bg-ops-600 px-3 py-2 text-xs font-bold text-white hover:bg-ops-700"
                              >
                                Mark Ready →
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateOrderStatus(
                                    o.id,
                                    "CANCELLED",
                                    "Cancelled by kitchen"
                                  )
                                }
                                className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-100"
                              >
                                Cancel
                              </button>
                            </div>
                          )}
                          {o.status === "READY" && (
                            <button
                              type="button"
                              disabled={isOnlineUnpaid}
                              onClick={() =>
                                handleUpdateOrderStatus(o.id, "COMPLETED")
                              }
                              className="w-full rounded-xl bg-brand-700 px-3 py-2 text-xs font-bold text-white hover:bg-brand-800 disabled:opacity-40"
                            >
                              Complete Counter Pickup ✓
                            </button>
                          )}
                          {o.status === "COMPLETED" && (
                            <div className="flex w-full items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                                Pickup completed
                              </span>
                              <button
                                type="button"
                                onClick={() => setArchiveTargetOrder(o as ManagerOrderRecord)}
                                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-xs font-bold text-foreground hover:bg-muted transition"
                              >
                                <Archive className="h-3.5 w-3.5" />
                                Remove from Queue
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                      );
                    }
                  )}
                </div>
              )}
            </div>
          )}

          {/* ================================================================= */}
          {/* TAB 1B: ORDER HISTORY                                             */}
          {/* ================================================================= */}
          {tab === "history" && (
            <div className="space-y-4">
              {/* Order Management Sub-Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
                <div className="inline-flex rounded-xl border border-border bg-muted/40 p-1">
                  <button
                    type="button"
                    onClick={() => setTab("orders")}
                    className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <ClipboardList className="h-3.5 w-3.5" />
                    Live Order Queue ({orders.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab("history")}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-card px-3.5 py-1.5 text-xs font-bold text-foreground shadow-soft"
                  >
                    <History className="h-3.5 w-3.5 text-ops-600 dark:text-emerald-400" />
                    Order History ({historyQuery.data?.pagination.total ?? 0})
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-semibold text-foreground">
                    Order History ({historyQuery.data?.pagination.total ?? 0})
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Permanent outlet record of completed, cancelled, rejected, and queue-removed orders
                  </p>
                </div>
              </div>

              {/* Search & Filter Controls */}
              <div className="rounded-sm border border-border bg-card p-4 shadow-soft flex flex-wrap items-end gap-3 text-xs">
                <div className="flex-1 min-w-[200px]">
                  <label className="mb-1 block font-bold text-muted-foreground">
                    Search Order ID / Token #
                  </label>
                  <div className="relative">
                    <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                    <input
                      type="search"
                      value={historySearch}
                      onChange={(e) => {
                        setHistorySearch(e.target.value);
                        setHistoryPage(1);
                      }}
                      placeholder="Search CB2-... or #101 or customer..."
                      className="h-9 w-full rounded-xl border border-input bg-transparent pl-8 pr-3 text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block font-bold text-muted-foreground">
                    Order Status
                  </label>
                  <select
                    value={historyStatusFilter}
                    onChange={(e) => {
                      setHistoryStatusFilter(
                        e.target.value as
                          | "ALL"
                          | "COMPLETED"
                          | "CANCELLED"
                          | "REJECTED"
                          | "ARCHIVED"
                      );
                      setHistoryPage(1);
                    }}
                    aria-label="Filter historical orders by status"
                    className="h-9 rounded-xl border border-input bg-card px-2.5 text-xs font-bold text-foreground"
                  >
                    <option value="ALL">All Historical</option>
                    <option value="COMPLETED">Completed</option>
                    <option value="ARCHIVED">Removed from Queue</option>
                    <option value="CANCELLED">Cancelled</option>
                    <option value="REJECTED">Rejected</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-bold text-muted-foreground">
                    From Date
                  </label>
                  <input
                    type="date"
                    value={historyStartDate}
                    onChange={(e) => {
                      setHistoryStartDate(e.target.value);
                      setHistoryPage(1);
                    }}
                    aria-label="Filter history start date"
                    className="h-9 rounded-xl border border-input bg-card px-2.5 text-xs"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-bold text-muted-foreground">
                    To Date
                  </label>
                  <input
                    type="date"
                    value={historyEndDate}
                    onChange={(e) => {
                      setHistoryEndDate(e.target.value);
                      setHistoryPage(1);
                    }}
                    aria-label="Filter history end date"
                    className="h-9 rounded-xl border border-input bg-card px-2.5 text-xs"
                  />
                </div>

                {(historySearch ||
                  historyStatusFilter !== "ALL" ||
                  historyStartDate ||
                  historyEndDate) && (
                  <button
                    type="button"
                    onClick={() => {
                      setHistorySearch("");
                      setHistoryStatusFilter("ALL");
                      setHistoryStartDate("");
                      setHistoryEndDate("");
                      setHistoryPage(1);
                    }}
                    className="h-9 rounded-xl border border-border px-3 font-bold text-muted-foreground hover:text-foreground"
                  >
                    Clear Filters
                  </button>
                )}
              </div>

              {historyQuery.isLoading ? (
                <div className="rounded-sm border border-border bg-card p-12 text-center text-xs font-semibold text-muted-foreground">
                  Loading canteen order history…
                </div>
              ) : historyQuery.isError ? (
                <div className="rounded-sm border border-red-300 bg-red-50/60 dark:bg-red-950/20 p-8 text-center space-y-2">
                  <p className="text-xs font-bold text-red-700 dark:text-red-300">
                    Failed to load Order History.
                  </p>
                  <button
                    type="button"
                    onClick={() => void historyQuery.refetch()}
                    className="rounded-xl border border-red-300 bg-card px-3 py-1.5 text-xs font-bold text-foreground hover:bg-muted"
                  >
                    Retry
                  </button>
                </div>
              ) : (historyQuery.data?.orders.length ?? 0) === 0 ? (
                <div className="rounded-sm border border-border bg-card p-14 text-center">
                  <History className="mx-auto h-9 w-9 text-slate-300" />
                  <h3 className="mt-3 font-display text-sm font-bold text-foreground">
                    No historical orders found
                  </h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Completed, cancelled, rejected, and queue-removed orders for your outlet will appear here.
                  </p>
                </div>
              ) : (
                <>
                  {/* Desktop Table */}
                  <div className="hidden md:block rounded-sm border border-border bg-card overflow-x-auto shadow-soft">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-border bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
                        <tr>
                          <th className="px-4 py-3 font-bold">Order / Token</th>
                          <th className="px-4 py-3 font-bold">Customer</th>
                          <th className="px-4 py-3 font-bold">Items</th>
                          <th className="px-4 py-3 font-bold">Total</th>
                          <th className="px-4 py-3 font-bold">Date &amp; Time</th>
                          <th className="px-4 py-3 font-bold">Status</th>
                          <th className="px-4 py-3 font-bold">Payment</th>
                          <th className="px-4 py-3 text-right font-bold">Details</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {historyQuery.data!.orders.map((ho) => {
                          const tokenLabel =
                            ho.pickup_token ||
                            (ho.token_number ? String(ho.token_number) : "") ||
                            ho.order_number.split("-").pop() ||
                            ho.order_number;
                          const itemSummary = (ho.items ?? [])
                            .map((it) => `${it.quantity}× ${it.item_name_snapshot}`)
                            .join(", ");
                          return (
                            <tr
                              key={ho.id}
                              className="hover:bg-muted/30 transition-colors"
                            >
                              <td className="px-4 py-3">
                                <div className="font-mono font-bold text-foreground">
                                  #{tokenLabel}
                                </div>
                                <div className="font-mono text-[11px] text-muted-foreground">
                                  {ho.order_number}
                                </div>
                              </td>
                              <td className="px-4 py-3">
                                <div className="font-semibold text-foreground">
                                  {ho.customer_name}
                                </div>
                                {ho.customer_email && (
                                  <div className="text-[11px] text-muted-foreground">
                                    {ho.customer_email}
                                  </div>
                                )}
                              </td>
                              <td className="px-4 py-3 max-w-[240px]">
                                <p className="truncate text-foreground" title={itemSummary}>
                                  {itemSummary || "—"}
                                </p>
                              </td>
                              <td className="px-4 py-3 font-mono font-bold text-foreground tabular-nums">
                                {formatINR(ho.total_amount)}
                              </td>
                              <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">
                                <div>
                                  {new Date(ho.created_at).toLocaleDateString()}
                                </div>
                                <div className="text-[11px]">
                                  {new Date(ho.created_at).toLocaleTimeString()}
                                </div>
                              </td>
                              <td className="px-4 py-3">
                                <div className="flex flex-col items-start gap-1">
                                  <span
                                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                      ho.status === "COMPLETED"
                                        ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300"
                                        : "bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300"
                                    }`}
                                  >
                                    {ho.status}
                                  </span>
                                  {Boolean(ho.queue_archived) && (
                                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                                      Removed from Queue
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="px-4 py-3">
                                <span className="font-semibold text-foreground">
                                  {ho.payment_method}
                                </span>{" "}
                                <span className="text-muted-foreground">
                                  ({ho.payment_status})
                                </span>
                              </td>
                              <td className="px-4 py-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => setSelectedHistoryOrder(ho)}
                                  className="inline-flex items-center gap-1 rounded-xl border border-border bg-background px-2.5 py-1.5 text-xs font-bold text-foreground hover:bg-muted"
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                  View
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Cards */}
                  <div className="grid grid-cols-1 gap-3 md:hidden">
                    {historyQuery.data!.orders.map((ho) => {
                      const tokenLabel =
                        ho.pickup_token ||
                        (ho.token_number ? String(ho.token_number) : "") ||
                        ho.order_number.split("-").pop() ||
                        ho.order_number;
                      return (
                        <div
                          key={ho.id}
                          className="rounded-xl border border-border bg-card p-4 space-y-2.5 text-xs shadow-soft"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <span className="font-mono font-bold text-foreground">
                                Token #{tokenLabel}
                              </span>{" "}
                              <span className="font-mono text-[11px] text-muted-foreground">
                                ({ho.order_number})
                              </span>
                            </div>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                ho.status === "COMPLETED"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-red-100 text-red-700"
                              }`}
                            >
                              {ho.status}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="font-semibold text-foreground">
                              {ho.customer_name}
                            </span>
                            <span className="font-mono font-bold text-foreground">
                              {formatINR(ho.total_amount)}
                            </span>
                          </div>
                          <p className="text-muted-foreground">
                            {(ho.items ?? [])
                              .map((it) => `${it.quantity}× ${it.item_name_snapshot}`)
                              .join(", ")}
                          </p>
                          <div className="flex items-center justify-between pt-2 border-t border-border">
                            <span className="text-[11px] text-muted-foreground">
                              {new Date(ho.created_at).toLocaleString()} ·{" "}
                              {ho.payment_method} ({ho.payment_status})
                            </span>
                            <button
                              type="button"
                              onClick={() => setSelectedHistoryOrder(ho)}
                              className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 font-bold text-foreground"
                            >
                              <Eye className="h-3.5 w-3.5" /> View
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Pagination */}
                  {(historyQuery.data?.pagination.totalPages ?? 1) > 1 && (
                    <div className="flex items-center justify-between text-xs pt-2">
                      <span className="text-muted-foreground">
                        Page {historyQuery.data!.pagination.page} of{" "}
                        {historyQuery.data!.pagination.totalPages}
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={historyPage <= 1}
                          onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                          className="rounded-xl border border-border bg-card px-3 py-1.5 font-bold disabled:opacity-40"
                        >
                          Previous
                        </button>
                        <button
                          type="button"
                          disabled={
                            historyPage >=
                            (historyQuery.data?.pagination.totalPages ?? 1)
                          }
                          onClick={() => setHistoryPage((p) => p + 1)}
                          className="rounded-xl border border-border bg-card px-3 py-1.5 font-bold disabled:opacity-40"
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* ================================================================= */}
          {/* TAB 2: MENU MANAGEMENT                                            */}
          {/* ================================================================= */}
          {tab === "menu" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-semibold text-foreground">
                    Menu ({filteredMenu.length})
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Manage categories, dishes, pricing, stock availability, and item images.
                  </p>
                </div>
              </div>
              <div className="rounded-sm border border-border bg-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-bold text-foreground">
                    Categories:
                  </span>
                  {categories.length === 0 ? (
                    <span className="text-muted-foreground">No categories yet</span>
                  ) : (
                    categories.map((c: { id: string; name: string }) => (
                      <span
                        key={c.id}
                        className="rounded-lg bg-muted px-3 py-1 font-bold text-slate-800 dark:text-slate-200"
                      >
                        {c.name}
                      </span>
                    ))
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                    <input
                      type="search"
                      value={menuSearch}
                      onChange={(e) => setMenuSearch(e.target.value)}
                      placeholder="Filter dishes…"
                      className="h-9 rounded-xl border border-input bg-transparent pl-8 pr-3 text-xs"
                    />
                  </div>
                  <form onSubmit={handleCreateCategory} className="flex gap-2">
                    <input
                      type="text"
                      value={catName}
                      onChange={(e) => setCatName(e.target.value)}
                      placeholder="New category name…"
                      className="h-9 rounded-xl border border-input bg-transparent px-3 text-xs"
                    />
                    <button
                      type="submit"
                      className="rounded-xl bg-ops-600 px-3.5 text-xs font-bold text-white hover:bg-ops-700"
                    >
                      + Category
                    </button>
                  </form>
                </div>
              </div>

              {filteredMenu.length === 0 ? (
                <div className="rounded-sm border border-border bg-card p-14 text-center">
                  <UtensilsCrossed className="mx-auto h-9 w-9 text-slate-300" />
                  <h3 className="mt-3 font-display text-sm font-bold text-foreground">
                    No dishes in menu catalogue
                  </h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Click “Add Dish to Menu” above to add and publish a dish.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredMenu.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-col justify-between rounded-sm border border-border bg-card overflow-hidden shadow-soft"
                    >
                      <div>
                        <img
                          src={resolveDishPhoto(
                            item.image_url,
                            item.name,
                            item.category_name
                          )}
                          alt={item.name}
                          className="h-40 w-full object-cover border-b border-border"
                        />
                        <div className="p-4">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <span className="text-[10px] font-semibold uppercase tracking-wider text-primary">
                                {item.dietary_type}{" "}
                                {item.category_name
                                  ? `• ${item.category_name}`
                                  : ""}
                              </span>
                              <h3 className="mt-0.5 font-display text-lg font-semibold text-foreground">
                                {item.name}
                              </h3>
                            </div>
                            <span className="font-display text-sm font-semibold text-foreground">
                              {formatINR(item.price)}
                            </span>
                          </div>
                          {item.description && (
                            <p className="mt-1 text-xs text-muted-foreground line-clamp-2">
                              {item.description}
                            </p>
                          )}
                          <div className="mt-3 flex items-center justify-between text-[11px] text-muted-foreground">
                            <span>
                              Stock: <strong>{item.stock_quantity}</strong>
                            </span>
                            <span>Prep: ~{item.preparation_time}m</span>
                            <span>Orders: {item.total_orders}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between border-t border-border px-4 py-3 bg-slate-50/70 dark:bg-slate-800/40">
                        <button
                          type="button"
                          onClick={() => handleToggleItemAvailability(item)}
                          className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                            item.is_available === 1
                              ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
                              : "bg-red-100 text-red-700 hover:bg-red-200"
                          }`}
                        >
                          {item.is_available === 1
                            ? "In Stock (Mark Sold Out)"
                            : "Sold Out (Mark Available)"}
                        </button>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openRecipeEditor(item)}
                            className="rounded-lg border border-border bg-card px-2 py-1 text-[11px] font-bold text-ops-600 hover:bg-muted dark:text-emerald-400"
                            title="Configure Ingredient Recipe"
                          >
                            Recipe
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingItem(item);
                              setMenuForm({
                                name: item.name,
                                categoryId: item.category_id || "",
                                description: item.description || "",
                                price: String(item.price),
                                dietaryType: item.dietary_type,
                                preparationTime: String(item.preparation_time),
                                stockQuantity: String(item.stock_quantity),
                                isAvailable: item.is_available === 1,
                                imageUrl: item.image_url || "",
                                imageId: "",
                              });
                              setMenuModalOpen(true);
                            }}
                            className="rounded-lg p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                            title="Edit Dish"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteMenuItem(item.id)}
                            className="rounded-lg p-1.5 text-red-600 hover:bg-red-50"
                            title="Delete Dish"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ================================================================= */}
          {/* TAB 3: SMART INVENTORY & STOCK MOVEMENT LEDGER                    */}
          {/* ================================================================= */}
          {tab === "inventory" && (
            <div className="space-y-6">
              {/* Smart Inventory KPI Strip */}
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <div className="rounded-sm border border-border bg-card p-4 shadow-soft">
                  <span className="text-[11px] font-bold uppercase text-muted-foreground">
                    Total Ingredients
                  </span>
                  <p className="mt-1 font-display text-2xl font-semibold text-foreground">
                    {inventoryQuery.data?.summary?.totalItems ??
                      inventoryItems.length}
                  </p>
                </div>
                <div className="rounded-sm border border-border bg-card p-4 shadow-soft">
                  <span className="text-[11px] font-bold uppercase text-muted-foreground">
                    Low-Stock Alerts
                  </span>
                  <p className="mt-1 font-display text-2xl font-semibold text-amber-600">
                    {inventoryQuery.data?.summary?.lowStockCount ??
                      summary?.lowStockCount ??
                      0}
                  </p>
                </div>
                <div className="rounded-sm border border-border bg-card p-4 shadow-soft">
                  <span className="text-[11px] font-bold uppercase text-muted-foreground">
                    Out-of-Stock
                  </span>
                  <p className="mt-1 font-display text-2xl font-semibold text-red-600">
                    {inventoryQuery.data?.summary?.outOfStockCount ??
                      summary?.outOfStockCount ??
                      0}
                  </p>
                </div>
                <div className="rounded-sm border border-border bg-card p-4 shadow-soft">
                  <span className="text-[11px] font-bold uppercase text-muted-foreground">
                    Estimated Value
                  </span>
                  <p className="mt-1 font-display text-2xl font-semibold text-ops-600 dark:text-emerald-400">
                    {formatINR(
                      inventoryQuery.data?.summary?.totalInventoryValue ??
                        summary?.totalInventoryValue ??
                        0
                    )}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <div className="rounded-sm border border-border bg-card p-5 shadow-soft lg:col-span-4 space-y-4">
                  <h2 className="font-display text-sm font-semibold text-foreground">
                    Register Kitchen Ingredient
                  </h2>
                  <form
                    onSubmit={handleCreateInventoryItem}
                    className="space-y-3 text-xs"
                  >
                    <div>
                      <label className="mb-1 block font-bold text-slate-700 dark:text-slate-300">
                        Ingredient Name
                      </label>
                      <input
                        type="text"
                        required
                        value={invForm.itemName}
                        onChange={(e) =>
                          setInvForm({ ...invForm, itemName: e.target.value })
                        }
                        placeholder="e.g. Fresh Malabar Paneer"
                        className="h-10 w-full rounded-xl border border-input bg-transparent px-3"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="mb-1 block font-bold text-slate-700 dark:text-slate-300">
                          Initial Quantity
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          required
                          value={invForm.quantity}
                          onChange={(e) =>
                            setInvForm({ ...invForm, quantity: e.target.value })
                          }
                          className="h-10 w-full rounded-xl border border-input bg-transparent px-3"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block font-bold text-slate-700 dark:text-slate-300">
                          Unit (kg, L, pcs)
                        </label>
                        <input
                          type="text"
                          required
                          value={invForm.unit}
                          onChange={(e) =>
                            setInvForm({ ...invForm, unit: e.target.value })
                          }
                          className="h-10 w-full rounded-xl border border-input bg-transparent px-3"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="mb-1 block font-bold text-slate-700 dark:text-slate-300">
                          Low-Stock Alert Threshold
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          required
                          value={invForm.minThreshold}
                          onChange={(e) =>
                            setInvForm({
                              ...invForm,
                              minThreshold: e.target.value,
                            })
                          }
                          className="h-10 w-full rounded-xl border border-input bg-transparent px-3"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block font-bold text-slate-700 dark:text-slate-300">
                          Unit Cost (₹)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          required
                          value={invForm.unitCost}
                          onChange={(e) =>
                            setInvForm({ ...invForm, unitCost: e.target.value })
                          }
                          className="h-10 w-full rounded-xl border border-input bg-transparent px-3"
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      className="h-10 w-full rounded-xl bg-ops-600 font-bold text-white hover:bg-ops-700"
                    >
                      Save Ingredient to Inventory
                    </button>
                  </form>

                  {/* Quick Dish Recipe Assignment */}
                  {menuItems.length > 0 && inventoryItems.length > 0 && (
                    <div className="border-t border-border pt-4 space-y-2.5">
                      <h3 className="font-display text-xs font-semibold text-foreground">
                        Dish Recipe Auto-Deduction
                      </h3>
                      <p className="text-[11px] text-muted-foreground">
                        Link ingredients to dishes so accepted orders deduct exact recipe stock automatically.
                      </p>
                      <div className="max-h-48 overflow-y-auto divide-y divide-border text-xs">
                        {menuItems.map((m) => {
                          const linkedCount = (recipesQuery.data ?? []).filter(
                            (r: { menu_item_id: string }) =>
                              r.menu_item_id === m.id
                          ).length;
                          return (
                            <div
                              key={m.id}
                              className="flex items-center justify-between py-2"
                            >
                              <span className="truncate font-semibold text-foreground pr-2">
                                {m.name}
                              </span>
                              <button
                                type="button"
                                onClick={() => openRecipeEditor(m)}
                                className="shrink-0 rounded-lg border border-border bg-muted/50 px-2.5 py-1 text-[11px] font-bold text-ops-600 hover:bg-muted dark:text-emerald-400"
                              >
                                {linkedCount > 0
                                  ? `${linkedCount} Ingredients`
                                  : "+ Recipe"}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-6 lg:col-span-8">
                  <div className="rounded-sm border border-border bg-card p-5 shadow-soft">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="font-display text-sm font-semibold text-foreground">
                        Live Ingredient Stock ({inventoryItems.length})
                      </h2>
                      <span className="text-xs text-muted-foreground">
                        Purchased: {summary?.purchasedQty ?? 0} • Consumed:{" "}
                        {summary?.consumedQty ?? 0} • Wastage & Expiry:{" "}
                        {summary?.wastageQty ?? 0}
                      </span>
                    </div>
                    {inventoryItems.length === 0 ? (
                      <p className="py-10 text-center text-xs text-muted-foreground">
                        No inventory items registered yet.
                      </p>
                    ) : (
                      <div className="mt-3 divide-y divide-border text-xs">
                        {inventoryItems.map(
                          (inv: {
                            id: string;
                            item_name: string;
                            quantity: number;
                            unit: string;
                            min_threshold: number;
                            unit_cost: number;
                            isLowStock: boolean;
                            isOutOfStock?: boolean;
                          }) => (
                            <div
                              key={inv.id}
                              className="flex flex-wrap items-center justify-between gap-2 py-3"
                            >
                              <div>
                                <span className="font-bold text-foreground">
                                  {inv.item_name}
                                </span>
                                <span className="ml-2 text-muted-foreground">
                                  (Min {inv.min_threshold} {inv.unit} •{" "}
                                  {formatINR(inv.unit_cost)}/{inv.unit})
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-sm font-semibold text-foreground">
                                  {inv.quantity} {inv.unit}
                                </span>
                                {Number(inv.quantity) <= 0 ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-[10px] font-semibold text-red-700">
                                    Out of Stock
                                  </span>
                                ) : inv.isLowStock ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                    <AlertTriangle className="h-3 w-3" /> Low Stock
                                  </span>
                                ) : null}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMovementType("PURCHASE");
                                    setMovementDirection("ADD");
                                    setMovementTarget({
                                      id: inv.id,
                                      name: inv.item_name,
                                      unit: inv.unit,
                                    });
                                  }}
                                  className="rounded-lg border border-input bg-slate-50 dark:bg-slate-800 px-2.5 py-1 font-bold text-slate-800 dark:text-slate-200 hover:bg-slate-100"
                                >
                                  Stock / Waste
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditingInv({
                                      id: inv.id,
                                      itemName: inv.item_name,
                                      unit: inv.unit,
                                      minThreshold: String(inv.min_threshold),
                                      unitCost: String(inv.unit_cost || 0),
                                    })
                                  }
                                  className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted"
                                  title="Edit Ingredient"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteInventoryItem(inv.id)}
                                  className="rounded-lg p-1.5 text-red-600 hover:bg-red-50"
                                  title="Delete Ingredient"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          )
                        )}
                      </div>
                    )}
                  </div>

                  {inventoryMovements.length > 0 && (
                    <div className="rounded-sm border border-border bg-card p-5 shadow-soft">
                      <h3 className="font-display text-sm font-semibold text-foreground">
                        Recent Stock Movement Audit Trail
                      </h3>
                      <div className="mt-3 divide-y divide-border text-xs">
                        {inventoryMovements.map(
                          (m: {
                            id: string;
                            item_name: string;
                            unit: string;
                            movement_type: string;
                            quantity: number;
                            reason: string;
                            created_at: string;
                          }) => (
                            <div
                              key={m.id}
                              className="flex items-center justify-between py-2.5"
                            >
                              <div className="flex items-center gap-2">
                                {m.movement_type === "PURCHASE" ||
                                m.movement_type === "RESTOCK" ? (
                                  <ArrowUpRight className="h-4 w-4 text-emerald-600" />
                                ) : (
                                  <ArrowDownRight className="h-4 w-4 text-red-600" />
                                )}
                                <div>
                                  <span className="font-bold text-foreground">
                                    {m.item_name}
                                  </span>{" "}
                                  <span className="text-muted-foreground">
                                    ({m.movement_type} • {m.reason})
                                  </span>
                                </div>
                              </div>
                              <span className="font-mono font-bold">
                                {m.quantity} {m.unit}
                              </span>
                            </div>
                          )
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ================================================================= */}
          {/* TAB 4: COMPREHENSIVE SALES, OPERATIONAL & INVENTORY ANALYTICS     */}
          {/* ================================================================= */}
          {tab === "analytics" && (
            <div className="space-y-6">
              {/* Filter & CSV Export Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-border bg-card p-4 shadow-soft">
                <div className="flex items-center gap-2">
                  <TrendingUp className="h-5 w-5 text-ops-600" />
                  <div>
                    <h2 className="font-display text-sm font-semibold text-foreground">
                      Establishment Sales, Operational & Inventory Intelligence
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Scoped strictly to {establishment?.name || "your assigned outlet"}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {(["all", "daily", "weekly", "monthly", "custom"] as const).map(
                    (p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => {
                          setAnalyticsPeriod(p);
                          if (p !== "custom") {
                            setStartDate("");
                            setEndDate("");
                          }
                        }}
                        className={`h-8 rounded-lg px-2.5 font-bold capitalize ${
                          analyticsPeriod === p
                            ? "bg-ops-600 text-white"
                            : "border border-input text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        {p === "all" ? "All Time" : p}
                      </button>
                    )
                  )}
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => {
                      setAnalyticsPeriod("custom");
                      setStartDate(e.target.value);
                    }}
                    className="h-9 rounded-xl border border-input bg-transparent px-3"
                  />
                  <span className="text-muted-foreground">to</span>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => {
                      setAnalyticsPeriod("custom");
                      setEndDate(e.target.value);
                    }}
                    className="h-9 rounded-xl border border-input bg-transparent px-3"
                  />
                  {(startDate || endDate || analyticsPeriod !== "all") && (
                    <button
                      type="button"
                      onClick={() => {
                        setAnalyticsPeriod("all");
                        setStartDate("");
                        setEndDate("");
                      }}
                      className="rounded-xl border border-input px-2.5 py-1.5 font-bold"
                    >
                      Reset
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleExportManagerCsv}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-ops-600 px-3 py-2 font-bold text-white hover:bg-ops-700"
                  >
                    <Download className="h-3.5 w-3.5" /> CSV
                  </button>
                  <button
                    type="button"
                    onClick={handleExportManagerExcel}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-ops-600/40 bg-ops-500/10 px-3 py-2 font-bold text-ops-600 hover:bg-ops-500/20"
                  >
                    <Download className="h-3.5 w-3.5" /> Excel (.xls)
                  </button>
                </div>
              </div>

              {/* Period Revenue Summary Cards */}
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
                <div className="rounded-sm border border-border bg-card p-4 shadow-soft">
                  <span className="text-[10px] font-bold uppercase text-muted-foreground">
                    Today’s Sales
                  </span>
                  <p className="mt-1 font-display text-lg font-semibold text-foreground">
                    {formatINR(summary?.todayRevenue ?? 0)}
                  </p>
                </div>
                <div className="rounded-sm border border-border bg-card p-4 shadow-soft">
                  <span className="text-[10px] font-bold uppercase text-muted-foreground">
                    7-Day Sales
                  </span>
                  <p className="mt-1 font-display text-lg font-semibold text-foreground">
                    {formatINR(summary?.weeklyRevenue ?? 0)}
                  </p>
                </div>
                <div className="rounded-sm border border-border bg-card p-4 shadow-soft">
                  <span className="text-[10px] font-bold uppercase text-muted-foreground">
                    Monthly Sales
                  </span>
                  <p className="mt-1 font-display text-lg font-semibold text-ops-600">
                    {formatINR(summary?.monthlyRevenue ?? 0)}
                  </p>
                </div>
                <div className="rounded-sm border border-border bg-card p-4 shadow-soft">
                  <span className="text-[10px] font-bold uppercase text-muted-foreground">
                    Est. Expenses (Stock + Waste)
                  </span>
                  <p className="mt-1 font-display text-lg font-semibold text-amber-600">
                    {summary?.hasCostData
                      ? formatINR(summary?.estimatedExpenses ?? 0)
                      : "No cost data"}
                  </p>
                  <span className="text-[10px] text-muted-foreground">
                    {summary?.hasCostData
                      ? `Est. Profit: ${formatINR(summary?.estimatedGrossProfit ?? 0)}`
                      : "Add ingredient unit costs"}
                  </span>
                </div>
                <div className="rounded-sm border border-border bg-card p-4 shadow-soft">
                  <span className="text-[10px] font-bold uppercase text-muted-foreground">
                    Ratings / Cancelled
                  </span>
                  <p className="mt-1 flex items-center gap-1.5 font-display text-lg font-semibold text-foreground">
                    <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                    {Number(summary?.averageRating ?? 0).toFixed(1)}
                    <span className="text-xs font-normal text-muted-foreground">
                      ({summary?.totalReviews ?? 0})
                    </span>
                  </p>
                  <span className="text-[10px] text-red-500">
                    Cancelled/Rejected:{" "}
                    {(summary?.rejectedOrders ?? 0) +
                      (summary?.cancelledOrders ?? 0)}{" "}
                    ({formatINR(summary?.refundTotal ?? 0)})
                  </span>
                </div>
              </div>

              {/* Peak Ordering Hours & Wastage Cost Breakdown */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div className="rounded-sm border border-border bg-card p-5 shadow-soft">
                  <h3 className="font-display text-sm font-semibold text-foreground">
                    Peak Ordering Hours
                  </h3>
                  <div className="mt-4 h-56">
                    {(analyticsQuery.data?.peakHours ?? []).length === 0 ? (
                      <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                        No hourly order activity in selected window
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={analyticsQuery.data.peakHours}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                          <XAxis dataKey="hour" tick={{ fontSize: 11 }} />
                          <YAxis tick={{ fontSize: 11 }} />
                          <Tooltip />
                          <Bar dataKey="orders" fill="#5f8787" radius={[6, 6, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </div>

                <div className="rounded-sm border border-border bg-card p-5 shadow-soft space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-semibold text-foreground">
                      Inventory Consumption & Wastage Report
                    </h3>
                    <span className="font-mono text-xs font-bold text-red-600">
                      Waste Loss: {formatINR(summary?.wastageCost ?? 0)}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div className="rounded-xl border border-border bg-slate-50/70 dark:bg-slate-800/40 p-2.5">
                      <span className="text-[10px] text-muted-foreground uppercase font-bold">
                        Consumed
                      </span>
                      <p className="font-mono font-bold text-foreground">
                        {Number(summary?.consumedQty ?? 0).toFixed(1)} units
                      </p>
                    </div>
                    <div className="rounded-xl border border-border bg-slate-50/70 dark:bg-slate-800/40 p-2.5">
                      <span className="text-[10px] text-muted-foreground uppercase font-bold">
                        Spoilage Waste
                      </span>
                      <p className="font-mono font-bold text-amber-600">
                        {Number(summary?.spoilageQty ?? 0).toFixed(1)} units
                      </p>
                    </div>
                    <div className="rounded-xl border border-border bg-slate-50/70 dark:bg-slate-800/40 p-2.5">
                      <span className="text-[10px] text-muted-foreground uppercase font-bold">
                        Expired Stock
                      </span>
                      <p className="font-mono font-bold text-red-600">
                        {Number(summary?.expiryQty ?? 0).toFixed(1)} units
                      </p>
                    </div>
                  </div>
                  {(analyticsQuery.data?.wastageBreakdown ?? []).length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      No wastage or expiry movements recorded in this period.
                    </p>
                  ) : (
                    <div className="divide-y divide-border text-xs max-h-36 overflow-y-auto">
                      {analyticsQuery.data.wastageBreakdown.map(
                        (w: {
                          id: string;
                          item_name: string;
                          unit: string;
                          movement_type: string;
                          quantity: number;
                          cost: number;
                        }) => (
                          <div
                            key={`${w.id}-${w.movement_type}`}
                            className="flex items-center justify-between py-2"
                          >
                            <span>
                              <strong className="text-foreground">
                                {w.item_name}
                              </strong>{" "}
                              <span className="text-muted-foreground">
                                ({w.movement_type})
                              </span>
                            </span>
                            <span className="font-mono font-bold text-red-600">
                              {Number(w.quantity).toFixed(2)} {w.unit} •{" "}
                              {formatINR(w.cost)}
                            </span>
                          </div>
                        )
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Revenue Trend & Category Revenue Charts */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div className="rounded-sm border border-border bg-card p-5 shadow-soft">
                  <h3 className="font-display text-sm font-semibold text-foreground">
                    Daily Sales Revenue Trend
                  </h3>
                  <div className="mt-4 h-64">
                    {(analyticsQuery.data?.revenueTrend ?? []).length === 0 ? (
                      <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                        No revenue data in selected window
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={analyticsQuery.data.revenueTrend}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                          <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                          <YAxis tick={{ fontSize: 11 }} />
                          <Tooltip />
                          <Line
                            type="monotone"
                            dataKey="revenue"
                            stroke="#5f8787"
                            strokeWidth={2.5}
                            dot={{ r: 3 }}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </div>

                <div className="rounded-sm border border-border bg-card p-5 shadow-soft">
                  <h3 className="font-display text-sm font-semibold text-foreground">
                    Category-Wise Revenue & Peak Ordering Hours
                  </h3>
                  <div className="mt-4 h-64">
                    {(analyticsQuery.data?.categoryRevenue ?? []).length === 0 ? (
                      <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                        No category sales recorded yet
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={analyticsQuery.data.categoryRevenue}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                          <XAxis dataKey="category_name" tick={{ fontSize: 11 }} />
                          <YAxis tick={{ fontSize: 11 }} />
                          <Tooltip />
                          <Bar
                            dataKey="revenue"
                            fill="#e78a53"
                            radius={[8, 8, 0, 0]}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </div>
              </div>

              {/* Best & Lowest Selling Dishes + Inventory Reorder Recommendations */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                <div className="rounded-sm border border-border bg-card p-5 shadow-soft space-y-3">
                  <h3 className="font-display text-sm font-semibold text-foreground">
                    Best-Selling Dishes
                  </h3>
                  {(analyticsQuery.data?.popularItems ?? []).length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      No dish sales recorded yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-border text-xs">
                      {analyticsQuery.data.popularItems.map(
                        (p: {
                          id: string;
                          name: string;
                          total_sold?: number;
                          total_orders?: number;
                          total_revenue?: number;
                        }) => (
                          <div
                            key={p.id}
                            className="flex items-center justify-between py-2.5"
                          >
                            <span className="font-bold text-foreground">
                              {p.name}
                            </span>
                            <span className="font-mono font-bold text-ops-600">
                              {p.total_sold ?? p.total_orders ?? 0} sold •{" "}
                              {formatINR(p.total_revenue ?? 0)}
                            </span>
                          </div>
                        )
                      )}
                    </div>
                  )}
                </div>

                <div className="rounded-sm border border-border bg-card p-5 shadow-soft space-y-3">
                  <h3 className="font-display text-sm font-semibold text-foreground">
                    Lowest-Selling Dishes
                  </h3>
                  {(analyticsQuery.data?.lowestSellingItems ?? []).length ===
                  0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      No menu items available.
                    </p>
                  ) : (
                    <div className="divide-y divide-border text-xs">
                      {analyticsQuery.data.lowestSellingItems.map(
                        (p: {
                          id: string;
                          name: string;
                          total_sold: number;
                          total_revenue: number;
                        }) => (
                          <div
                            key={p.id}
                            className="flex items-center justify-between py-2.5"
                          >
                            <span className="font-bold text-foreground">
                              {p.name}
                            </span>
                            <span className="font-mono text-muted-foreground">
                              {p.total_sold} sold • {formatINR(p.total_revenue)}
                            </span>
                          </div>
                        )
                      )}
                    </div>
                  )}
                </div>

                <div className="rounded-sm border border-border bg-card p-5 shadow-soft space-y-3">
                  <h3 className="font-display text-sm font-semibold text-foreground">
                    Reorder Recommendations & Crowd
                  </h3>
                  {(analyticsQuery.data?.reorderRecommendations ?? [])
                    .length === 0 ? (
                    <p className="text-xs text-emerald-600 font-semibold">
                      All ingredients are stocked above threshold.
                    </p>
                  ) : (
                    <div className="divide-y divide-border text-xs">
                      {analyticsQuery.data.reorderRecommendations.map(
                        (r: {
                          id: string;
                          itemName: string;
                          currentQuantity: number;
                          unit: string;
                          recommendedOrderQty: number;
                          estimatedCost: number;
                        }) => (
                          <div
                            key={r.id}
                            className="flex items-center justify-between py-2"
                          >
                            <div>
                              <p className="font-bold text-foreground">
                                {r.itemName}
                              </p>
                              <p className="text-[11px] text-muted-foreground">
                                Have {r.currentQuantity} {r.unit} • Order +
                                {r.recommendedOrderQty} {r.unit}
                              </p>
                            </div>
                            <span className="font-mono font-bold text-amber-600">
                              {formatINR(r.estimatedCost)}
                            </span>
                          </div>
                        )
                      )}
                    </div>
                  )}

                  <div className="border-t border-border pt-3">
                    <div className="flex items-center gap-2">
                      <Users className="h-4 w-4 text-ops-600" />
                      <span className="text-xs font-bold">
                        Live Crowd Telemetry ({establishment?.crowd_count ?? 0}{" "}
                        guests • {establishment?.crowd_level ?? "LOW"})
                      </span>
                    </div>
                    <div className="mt-2 flex gap-2">
                      <input
                        type="number"
                        min={0}
                        value={crowdInput}
                        onChange={(e) => setCrowdInput(e.target.value)}
                        className="h-9 w-24 rounded-xl border border-input bg-transparent px-3 text-xs font-bold"
                      />
                      <button
                        type="button"
                        onClick={handleUpdateCrowd}
                        className="rounded-xl bg-ops-600 px-3 text-xs font-bold text-white hover:bg-ops-700"
                      >
                        Broadcast Crowd
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ================================================================= */}
          {/* TAB 4B: CUSTOMER RATINGS & REVIEWS + MANAGER REPLIES              */}
          {/* ================================================================= */}
          {tab === "reviews" && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="rounded-sm border border-border bg-card p-4 shadow-soft">
                  <span className="text-[11px] font-bold uppercase text-muted-foreground">
                    Outlet Rating
                  </span>
                  <p className="mt-1 flex items-center gap-1.5 font-mono text-2xl font-semibold text-foreground">
                    <Star className="h-5 w-5 fill-amber-400 text-amber-400" />
                    {(reviewsQuery.data?.summary.averageRating ?? 0).toFixed(1)}
                    <span className="text-xs font-normal text-muted-foreground">/ 5</span>
                  </p>
                </div>
                <div className="rounded-sm border border-border bg-card p-4 shadow-soft">
                  <span className="text-[11px] font-bold uppercase text-muted-foreground">
                    Visible Reviews
                  </span>
                  <p className="mt-1 font-mono text-2xl font-semibold text-foreground">
                    {reviewsQuery.data?.summary.totalReviews ?? 0}
                  </p>
                </div>
                <div className="rounded-sm border border-border bg-card p-4 shadow-soft">
                  <span className="text-[11px] font-bold uppercase text-muted-foreground">
                    Awaiting Reply
                  </span>
                  <p className="mt-1 font-mono text-2xl font-semibold text-ops-600">
                    {reviewsQuery.data?.summary.pendingReplies ?? 0}
                  </p>
                </div>
              </div>

              <div className="rounded-sm border border-border bg-card p-5 shadow-soft space-y-4">
                <h2 className="font-display text-base font-semibold text-foreground">
                  Customer Feedback & Official Responses
                </h2>
                {(reviewsQuery.data?.reviews ?? []).length === 0 ? (
                  <p className="py-8 text-center text-xs text-muted-foreground">
                    No customer reviews received for this outlet yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {(reviewsQuery.data?.reviews ?? []).map((rev) => (
                      <div
                        key={rev.id}
                        className="rounded-xl border border-border bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-2.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-foreground">
                              {rev.customer_name || "Customer"}
                            </span>
                            <span className="rounded-full bg-ops-500/15 px-2.5 py-0.5 text-[11px] font-bold text-ops-600">
                              {rev.target_type === "CANTEEN"
                                ? "Outlet Experience"
                                : rev.menu_item_name || "Menu Item"}
                            </span>
                            {rev.order_number && (
                              <span className="font-mono text-[11px] text-muted-foreground">
                                {rev.order_number}
                              </span>
                            )}
                            {rev.moderation_status === "HIDDEN" && (
                              <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-600">
                                Hidden by Admin
                              </span>
                            )}
                          </div>
                          <span className="inline-flex items-center gap-1 font-mono font-bold text-amber-500">
                            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                            {rev.rating}/5
                          </span>
                        </div>
                        {rev.comment && (
                          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                            {rev.comment}
                          </p>
                        )}
                        {rev.manager_reply && (
                          <div className="rounded-lg border border-ops-500/25 bg-ops-500/10 p-2.5">
                            <p className="font-bold text-ops-600">Your official reply:</p>
                            <p className="mt-0.5 text-foreground">{rev.manager_reply}</p>
                          </div>
                        )}
                        <div className="flex flex-wrap gap-2 pt-1">
                          <input
                            type="text"
                            value={replyDrafts[rev.id] ?? rev.manager_reply ?? ""}
                            onChange={(e) =>
                              setReplyDrafts((prev) => ({
                                ...prev,
                                [rev.id]: e.target.value,
                              }))
                            }
                            placeholder="Write an official manager response…"
                            className="h-9 flex-1 min-w-[200px] rounded-xl border border-input bg-card px-3 text-xs"
                          />
                          <button
                            type="button"
                            disabled={replySubmittingId === rev.id}
                            onClick={() => handleSubmitManagerReply(rev.id)}
                            className="h-9 rounded-xl bg-ops-600 px-3.5 text-xs font-bold text-white hover:bg-ops-700 disabled:opacity-50"
                          >
                            {rev.manager_reply ? "Update Reply" : "Post Reply"}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ================================================================= */}
          {/* TAB 5: OUTLET OPERATING SETTINGS                                  */}
          {/* ================================================================= */}
          {tab === "settings" && (
            <div className="max-w-xl rounded-sm border border-border bg-card p-6 shadow-soft space-y-4">
              <h2 className="font-display text-base font-semibold text-foreground">
                Outlet Operating Hours & Profile
              </h2>
              <form
                onSubmit={handleSaveOutletSettings}
                className="space-y-3 text-xs"
              >
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block font-bold">
                      Opening Time
                    </label>
                    <input
                      type="text"
                      value={settingsForm.openingTime}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          openingTime: e.target.value,
                        })
                      }
                      className="h-10 w-full rounded-xl border border-input bg-transparent px-3"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-bold">
                      Closing Time
                    </label>
                    <input
                      type="text"
                      value={settingsForm.closingTime}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          closingTime: e.target.value,
                        })
                      }
                      className="h-10 w-full rounded-xl border border-input bg-transparent px-3"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block font-bold">
                    Outlet Description
                  </label>
                  <input
                    type="text"
                    value={settingsForm.description}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        description: e.target.value,
                      })
                    }
                    className="h-10 w-full rounded-xl border border-input bg-transparent px-3"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-bold">Contact Phone</label>
                  <input
                    type="text"
                    value={settingsForm.contactPhone}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        contactPhone: e.target.value,
                      })
                    }
                    className="h-10 w-full rounded-xl border border-input bg-transparent px-3"
                  />
                </div>
                <button
                  type="submit"
                  className="rounded-xl bg-ops-600 px-4 py-2.5 font-bold text-white hover:bg-ops-700"
                >
                  Save Outlet Settings
                </button>
              </form>
            </div>
          )}
        </main>
      </div>

      {/* MODAL: ADD / EDIT FOOD ITEM */}
      {menuModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl bg-card p-6 shadow-2xl">
            <h2 className="font-display text-base font-semibold text-foreground">
              {editingItem ? `Edit Dish — ${editingItem.name}` : "Add New Dish"}
            </h2>
            <form
              onSubmit={handleSaveMenuItem}
              className="mt-4 space-y-3 text-xs"
            >
              <div>
                <label className="mb-1 block font-bold">Dish Name *</label>
                <input
                  type="text"
                  required
                  value={menuForm.name}
                  onChange={(e) =>
                    setMenuForm({ ...menuForm, name: e.target.value })
                  }
                  placeholder="Paneer Tikka Sourdough Panini"
                  className="h-10 w-full rounded-xl border border-input bg-transparent px-3"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="mb-1 block font-bold">Price (₹) *</label>
                  <input
                    type="number"
                    required
                    value={menuForm.price}
                    onChange={(e) =>
                      setMenuForm({ ...menuForm, price: e.target.value })
                    }
                    className="h-10 w-full rounded-xl border border-input bg-transparent px-3"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-bold">Stock *</label>
                  <input
                    type="number"
                    required
                    value={menuForm.stockQuantity}
                    onChange={(e) =>
                      setMenuForm({
                        ...menuForm,
                        stockQuantity: e.target.value,
                      })
                    }
                    className="h-10 w-full rounded-xl border border-input bg-transparent px-3"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-bold">Prep (min) *</label>
                  <input
                    type="number"
                    required
                    value={menuForm.preparationTime}
                    onChange={(e) =>
                      setMenuForm({
                        ...menuForm,
                        preparationTime: e.target.value,
                      })
                    }
                    className="h-10 w-full rounded-xl border border-input bg-transparent px-3"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-bold">Category</label>
                  <select
                    value={menuForm.categoryId}
                    onChange={(e) =>
                      setMenuForm({ ...menuForm, categoryId: e.target.value })
                    }
                    className="h-10 w-full rounded-xl border border-input bg-card px-2.5"
                  >
                    <option value="">General</option>
                    {categories.map((c: { id: string; name: string }) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-bold">Dietary Label</label>
                  <select
                    value={menuForm.dietaryType}
                    onChange={(e) =>
                      setMenuForm({
                        ...menuForm,
                        dietaryType: e.target
                          .value as MenuItemRecord["dietary_type"],
                      })
                    }
                    className="h-10 w-full rounded-xl border border-input bg-card px-2.5"
                  >
                    <option value="VEG">VEG</option>
                    <option value="NON_VEG">NON_VEG</option>
                    <option value="VEGAN">VEGAN</option>
                    <option value="EGG">EGG</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-bold">Description</label>
                <input
                  type="text"
                  value={menuForm.description}
                  onChange={(e) =>
                    setMenuForm({ ...menuForm, description: e.target.value })
                  }
                  placeholder="Char-grilled cottage cheese with mint chutney"
                  className="h-10 w-full rounded-xl border border-input bg-transparent px-3"
                />
              </div>

              <div>
                <label className="mb-1 block font-bold">
                  Dish Image (Upload or URL)
                </label>
                <div className="flex items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-input bg-slate-50 dark:bg-slate-800 px-3 py-2.5 font-bold hover:bg-slate-100">
                    <Upload className="h-3.5 w-3.5 text-ops-600" />
                    {uploadingImage ? "Uploading…" : "Upload Image"}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleImageFileChange}
                      className="hidden"
                    />
                  </label>
                  <input
                    type="text"
                    value={menuForm.imageUrl}
                    onChange={(e) =>
                      setMenuForm({ ...menuForm, imageUrl: e.target.value })
                    }
                    placeholder="Or paste image URL…"
                    className="h-10 flex-1 rounded-xl border border-input bg-transparent px-3"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setMenuModalOpen(false)}
                  className="rounded-xl border border-input px-4 py-2 font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-ops-600 px-4 py-2 font-bold text-white hover:bg-ops-700"
                >
                  {editingItem ? "Save Changes" : "Publish Dish"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: STOCK MOVEMENT */}
      {movementTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm rounded-2xl bg-card p-6 shadow-2xl space-y-4">
            <h3 className="font-display text-base font-semibold text-foreground">
              Update Stock — {movementTarget.name}
            </h3>
            <form onSubmit={handleRecordMovement} className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-bold">Movement Type</label>
                <select
                  value={movementType}
                  onChange={(e) =>
                    setMovementType(
                      e.target.value as
                        | "PURCHASE"
                        | "RESTOCK"
                        | "CONSUMPTION"
                        | "WASTAGE"
                        | "EXPIRY"
                        | "ADJUSTMENT"
                    )
                  }
                  className="h-10 w-full rounded-xl border border-input bg-card px-3"
                >
                  <option value="PURCHASE">PURCHASE (New Supply +)</option>
                  <option value="RESTOCK">RESTOCK (Replenish +)</option>
                  <option value="CONSUMPTION">CONSUMPTION (Kitchen Use -)</option>
                  <option value="WASTAGE">WASTAGE (Spoilage / Spill -)</option>
                  <option value="EXPIRY">EXPIRY (Expired Discard -)</option>
                  <option value="ADJUSTMENT">ADJUSTMENT (Manual Audit)</option>
                </select>
              </div>
              {movementType === "ADJUSTMENT" && (
                <div>
                  <label className="mb-1 block font-bold">Adjustment Direction</label>
                  <select
                    value={movementDirection}
                    onChange={(e) =>
                      setMovementDirection(e.target.value as "ADD" | "DEDUCT")
                    }
                    className="h-10 w-full rounded-xl border border-input bg-card px-3"
                  >
                    <option value="ADD">Add Stock (+)</option>
                    <option value="DEDUCT">Deduct Stock (-)</option>
                  </select>
                </div>
              )}
              <div>
                <label className="mb-1 block font-bold">
                  Quantity ({movementTarget.unit})
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  min={0.01}
                  value={movementQty}
                  onChange={(e) => setMovementQty(e.target.value)}
                  className="h-10 w-full rounded-xl border border-input bg-transparent px-3"
                />
              </div>
              <div>
                <label className="mb-1 block font-bold">Reason / Batch Note</label>
                <input
                  type="text"
                  required={
                    movementType === "ADJUSTMENT" ||
                    movementType === "WASTAGE" ||
                    movementType === "EXPIRY"
                  }
                  value={movementReason}
                  onChange={(e) => setMovementReason(e.target.value)}
                  placeholder="Morning supplier delivery / Audit reason"
                  className="h-10 w-full rounded-xl border border-input bg-transparent px-3"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setMovementTarget(null)}
                  className="rounded-xl border border-input px-4 py-2 font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-ops-600 px-4 py-2 font-bold text-white"
                >
                  Record Movement
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT INGREDIENT DETAILS */}
      {editingInv && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm rounded-2xl bg-card p-6 shadow-2xl space-y-4">
            <h3 className="font-display text-base font-semibold text-foreground">
              Edit Ingredient
            </h3>
            <form
              onSubmit={handleUpdateInventoryItem}
              className="space-y-3 text-xs"
            >
              <div>
                <label className="mb-1 block font-bold">Ingredient Name</label>
                <input
                  type="text"
                  required
                  value={editingInv.itemName}
                  onChange={(e) =>
                    setEditingInv({ ...editingInv, itemName: e.target.value })
                  }
                  className="h-10 w-full rounded-xl border border-input bg-transparent px-3"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="mb-1 block font-bold">Unit</label>
                  <input
                    type="text"
                    required
                    value={editingInv.unit}
                    onChange={(e) =>
                      setEditingInv({ ...editingInv, unit: e.target.value })
                    }
                    className="h-10 w-full rounded-xl border border-input bg-transparent px-3"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-bold">Alert ≤</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={editingInv.minThreshold}
                    onChange={(e) =>
                      setEditingInv({
                        ...editingInv,
                        minThreshold: e.target.value,
                      })
                    }
                    className="h-10 w-full rounded-xl border border-input bg-transparent px-3"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-bold">Unit Cost</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={editingInv.unitCost}
                    onChange={(e) =>
                      setEditingInv({ ...editingInv, unitCost: e.target.value })
                    }
                    className="h-10 w-full rounded-xl border border-input bg-transparent px-3"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingInv(null)}
                  className="rounded-xl border border-input px-4 py-2 font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-ops-600 px-4 py-2 font-bold text-white"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: DISH RECIPE BUILDER */}
      {recipeTargetItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl bg-card p-6 shadow-2xl space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-semibold text-foreground">
                  Recipe — {recipeTargetItem.name}
                </h3>
                <p className="text-muted-foreground">
                  Quantities required per 1 unit ordered
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRecipeTargetItem(null)}
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveRecipe} className="space-y-3">
              {recipeRows.map((row, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <select
                    value={row.inventoryId}
                    onChange={(e) =>
                      setRecipeRows((prev) =>
                        prev.map((r, i) =>
                          i === idx ? { ...r, inventoryId: e.target.value } : r
                        )
                      )
                    }
                    className="h-10 flex-1 rounded-xl border border-input bg-card px-2.5"
                  >
                    <option value="">Select ingredient…</option>
                    {inventoryItems.map(
                      (inv: { id: string; item_name: string; unit: string }) => (
                        <option key={inv.id} value={inv.id}>
                          {inv.item_name} ({inv.unit})
                        </option>
                      )
                    )}
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={row.quantityRequired}
                    onChange={(e) =>
                      setRecipeRows((prev) =>
                        prev.map((r, i) =>
                          i === idx
                            ? { ...r, quantityRequired: e.target.value }
                            : r
                        )
                      )
                    }
                    className="h-10 w-24 rounded-xl border border-input bg-transparent px-2.5 font-mono"
                    placeholder="Qty"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setRecipeRows((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="rounded-lg p-2 text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  setRecipeRows((prev) => [
                    ...prev,
                    {
                      inventoryId: inventoryItems[0]?.id || "",
                      quantityRequired: "0.1",
                    },
                  ])
                }
                className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 font-bold text-foreground hover:bg-muted"
              >
                <Plus className="h-3.5 w-3.5" /> Add Ingredient
              </button>
              <div className="flex justify-end gap-2 border-t border-border pt-3">
                <button
                  type="button"
                  onClick={() => setRecipeTargetItem(null)}
                  className="rounded-xl border border-input px-4 py-2 font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-ops-600 px-4 py-2 font-bold text-white"
                >
                  Save Recipe
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: REJECT ORDER WITH REASON */}
      {rejectOrderId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm rounded-2xl bg-card p-6 shadow-2xl space-y-3 text-xs">
            <h2 className="font-display text-base font-semibold text-red-600">
              Reject Order — Specify Reason
            </h2>
            <p className="text-muted-foreground">
              If paid via Wallet, the customer will be automatically refunded.
            </p>
            <input
              type="text"
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              placeholder="e.g., Ingredient out of stock / Kitchen closing"
              className="h-10 w-full rounded-xl border border-input bg-transparent px-3"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRejectOrderId(null)}
                className="rounded-xl border border-input px-4 py-2 font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() =>
                  handleUpdateOrderStatus(
                    rejectOrderId,
                    "REJECTED",
                    rejectionReason || "Declined by kitchen"
                  )
                }
                className="rounded-xl bg-red-600 px-4 py-2 font-bold text-white"
              >
                Confirm Rejection
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: TRANSACTION DETAILS */}
      {txModalOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-sm border border-border bg-card p-6 shadow-2xl space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-foreground">
                Payment Transaction Details
              </h2>
              <button
                type="button"
                onClick={() => setTxModalOrder(null)}
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="rounded-xl border border-border bg-muted/50 p-4 space-y-2">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Order #</span>
                <span className="font-mono font-bold text-foreground">
                  {txModalOrder.order_number}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Customer</span>
                <span className="font-bold text-foreground">
                  {txModalOrder.customer_name}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Amount</span>
                <span className="font-semibold text-foreground">
                  {formatINR(txModalOrder.total_amount)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Method / Channel</span>
                <span className="font-bold text-foreground">
                  {txModalOrder.payment_method}
                  {txModalOrder.payment_channel
                    ? ` · ${txModalOrder.payment_channel}`
                    : ""}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Payment Status</span>
                <span className="font-bold text-foreground">
                  {txModalOrder.payment_status}
                  {txModalOrder.payment_gateway_status
                    ? ` (${txModalOrder.payment_gateway_status})`
                    : ""}
                </span>
              </div>
              {txModalOrder.transaction_ref && (
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Internal Ref</span>
                  <span className="font-mono font-bold text-foreground truncate">
                    {txModalOrder.transaction_ref}
                  </span>
                </div>
              )}
              {txModalOrder.gateway_order_id && (
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Gateway Order ID</span>
                  <span className="font-mono font-bold text-foreground truncate">
                    {txModalOrder.gateway_order_id}
                  </span>
                </div>
              )}
              {txModalOrder.gateway_payment_id && (
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Gateway Payment ID</span>
                  <span className="font-mono font-bold text-foreground truncate">
                    {txModalOrder.gateway_payment_id}
                  </span>
                </div>
              )}
              {txModalOrder.refund_id && (
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Refund ID</span>
                  <span className="font-mono font-bold text-foreground truncate">
                    {txModalOrder.refund_id}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-muted-foreground">Paid At</span>
                <span className="text-foreground">
                  {txModalOrder.paid_at
                    ? new Date(txModalOrder.paid_at).toLocaleString()
                    : "Not settled yet"}
                </span>
              </div>
              {txModalOrder.failure_reason && (
                <p className="rounded-lg bg-red-50 p-2 text-red-700 dark:bg-red-500/10 dark:text-red-300">
                  {txModalOrder.failure_reason}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setTxModalOrder(null)}
              className="h-10 w-full rounded-xl border border-border font-bold text-foreground hover:bg-muted"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* MODAL: CONFIRM REMOVE COMPLETED ORDER FROM LIVE QUEUE */}
      {archiveTargetOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-foreground">
                Remove from Live Order Queue?
              </h2>
              <button
                type="button"
                onClick={() => setArchiveTargetOrder(null)}
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-muted-foreground leading-relaxed">
              Remove completed order{" "}
              <strong className="font-mono text-foreground">
                #{archiveTargetOrder.pickup_token || archiveTargetOrder.order_number}
              </strong>{" "}
              ({archiveTargetOrder.order_number}) from the Live Order Queue?
              This order will stay saved permanently in{" "}
              <strong className="text-foreground">Order History</strong>,
              customer order tracking, and sales analytics.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={Boolean(archivingOrderId)}
                onClick={() => setArchiveTargetOrder(null)}
                className="rounded-xl border border-input px-4 py-2 font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(archivingOrderId)}
                onClick={() => handleArchiveCompletedOrder(archiveTargetOrder.id)}
                className="rounded-xl bg-[#173E32] px-4 py-2 font-bold text-[#F8F7F1] hover:opacity-90 disabled:opacity-50"
              >
                {archivingOrderId === archiveTargetOrder.id
                  ? "Removing…"
                  : "Confirm Remove"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: HISTORICAL ORDER FULL DETAILS */}
      {selectedHistoryOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-sm border border-border bg-card p-6 shadow-2xl space-y-4 text-xs">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-foreground">
                  Order #{selectedHistoryOrder.pickup_token || selectedHistoryOrder.order_number}
                </h2>
                <p className="font-mono text-[11px] text-muted-foreground">
                  {selectedHistoryOrder.order_number}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedHistoryOrder(null)}
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted"
                aria-label="Close order details"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-muted/35 p-4">
              <div>
                <span className="text-[11px] text-muted-foreground">Customer</span>
                <p className="font-bold text-foreground">
                  {selectedHistoryOrder.customer_name}
                </p>
                {selectedHistoryOrder.customer_email && (
                  <p className="text-[11px] text-muted-foreground break-all">
                    {selectedHistoryOrder.customer_email}
                  </p>
                )}
                {selectedHistoryOrder.customer_phone && (
                  <p className="text-[11px] text-muted-foreground">
                    {selectedHistoryOrder.customer_phone}
                  </p>
                )}
              </div>
              <div className="text-right space-y-1">
                <div>
                  <span className="text-[11px] text-muted-foreground">Final Status</span>
                  <div>
                    <span
                      className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        selectedHistoryOrder.status === "COMPLETED"
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-red-100 text-red-700"
                      }`}
                    >
                      {selectedHistoryOrder.status}
                    </span>
                  </div>
                </div>
                {Boolean(selectedHistoryOrder.queue_archived) && (
                  <span className="inline-block rounded bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                    Removed from Live Queue
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="font-bold uppercase tracking-wider text-[11px] text-muted-foreground">
                Ordered Items
              </h3>
              <div className="divide-y divide-border rounded-xl border border-border bg-background p-3">
                {(selectedHistoryOrder.items ?? []).map((it) => (
                  <div key={it.id} className="flex justify-between py-1.5">
                    <span className="font-medium text-foreground">
                      {it.quantity} × {it.item_name_snapshot}
                    </span>
                    <span className="font-mono font-bold text-foreground">
                      {formatINR(it.line_total)}
                    </span>
                  </div>
                ))}
                <div className="flex justify-between pt-2 font-bold text-sm text-foreground">
                  <span>Total Amount</span>
                  <span className="font-mono">
                    {formatINR(selectedHistoryOrder.total_amount)}
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-muted/35 p-4 space-y-1.5">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Ordered At</span>
                <span className="text-foreground">
                  {new Date(selectedHistoryOrder.created_at).toLocaleString()}
                </span>
              </div>
              {selectedHistoryOrder.completed_at && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Completed At</span>
                  <span className="text-foreground">
                    {new Date(selectedHistoryOrder.completed_at).toLocaleString()}
                  </span>
                </div>
              )}
              {selectedHistoryOrder.cancelled_at && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Cancelled / Rejected At</span>
                  <span className="text-foreground">
                    {new Date(selectedHistoryOrder.cancelled_at).toLocaleString()}
                  </span>
                </div>
              )}
              {selectedHistoryOrder.queue_archived_at && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Removed from Queue At</span>
                  <span className="text-foreground">
                    {new Date(selectedHistoryOrder.queue_archived_at).toLocaleString()}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-muted-foreground">Payment</span>
                <span className="font-bold text-foreground">
                  {selectedHistoryOrder.payment_method} ({selectedHistoryOrder.payment_status})
                </span>
              </div>
              {selectedHistoryOrder.transaction_ref && (
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Transaction Ref</span>
                  <span className="font-mono font-bold text-foreground truncate">
                    {selectedHistoryOrder.transaction_ref}
                  </span>
                </div>
              )}
            </div>

            {selectedHistoryOrder.special_instructions && (
              <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                <strong>Special Instructions:</strong>{" "}
                {selectedHistoryOrder.special_instructions}
              </p>
            )}
            {selectedHistoryOrder.rejection_reason && (
              <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300">
                <strong>Cancellation / Rejection Reason:</strong>{" "}
                {selectedHistoryOrder.rejection_reason}
              </p>
            )}

            <button
              type="button"
              onClick={() => setSelectedHistoryOrder(null)}
              className="h-10 w-full rounded-xl border border-border font-bold text-foreground hover:bg-muted"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
