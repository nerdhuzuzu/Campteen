import { create } from "zustand";
import { persist } from "zustand/middleware";
import toast from "react-hot-toast";
import { apiV2, syncSocketAuthToken } from "@/lib/api";

export type V2Role = "CUSTOMER" | "MANAGER" | "ADMIN";
export type ThemeMode = "light" | "dark";

export interface V2User {
  id: string;
  role: V2Role;
  fullName: string;
  email: string | null;
  phone: string | null;
  avatarUrl?: string | null;
  authProvider?: "EMAIL" | "GOOGLE" | "HYBRID";
  walletBalance?: number;
  canteenId?: string | null;
  canteenName?: string | null;
  canteenStatus?: string | null;
}

export interface V2CartItem {
  id: string;
  canteenId: string;
  canteenName: string;
  name: string;
  price: number;
  dietaryType: string;
  imageUrl?: string | null;
  quantity: number;
}

export interface ServerCartPayload {
  canteenId: string | null;
  canteenName: string | null;
  items: Array<{
    id: string;
    canteenId: string;
    canteenName: string;
    name: string;
    price: number;
    dietaryType: string;
    imageUrl?: string | null;
    quantity: number;
  }>;
  itemCount?: number;
  subtotal?: number;
  taxAmount?: number;
  totalAmount?: number;
}

function applyDocumentTheme(theme: ThemeMode) {
  if (typeof document !== "undefined") {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }
}

function makeCartIdemKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

interface V2State {
  user: V2User | null;
  isLoadingAuth: boolean;
  theme: ThemeMode;
  cart: V2CartItem[];
  cartCanteenId: string | null;
  cartCanteenName: string | null;
  toggleTheme: () => void;
  setTheme: (theme: ThemeMode) => void;
  setSession: (user: V2User, token?: string) => void;
  fetchMe: () => Promise<void>;
  logout: () => Promise<void>;
  setServerCart: (payload: ServerCartPayload) => void;
  syncCartWithServer: () => Promise<void>;
  addToCart: (
    item: Omit<V2CartItem, "quantity">
  ) => { status: "ADDED" | "SWITCHED_OUTLET"; previousCanteenName?: string };
  updateQty: (id: string, qty: number) => void;
  clearCart: (options?: { skipServerSync?: boolean }) => void;
}

export const useV2Store = create<V2State>()(
  persist(
    (set, get) => ({
      user: null,
      isLoadingAuth: true,
      theme: "light",
      cart: [],
      cartCanteenId: null,
      cartCanteenName: null,

      toggleTheme: () => {
        const next: ThemeMode = get().theme === "light" ? "dark" : "light";
        applyDocumentTheme(next);
        set({ theme: next });
      },

      setTheme: (theme) => {
        applyDocumentTheme(theme);
        set({ theme });
      },

      setServerCart: (payload) => {
        set({
          cart: (payload.items || []).map((i) => ({
            id: i.id,
            canteenId: i.canteenId,
            canteenName: i.canteenName,
            name: i.name,
            price: Number(i.price),
            dietaryType: i.dietaryType,
            imageUrl: i.imageUrl ?? null,
            quantity: Number(i.quantity),
          })),
          cartCanteenId: payload.canteenId ?? null,
          cartCanteenName: payload.canteenName ?? null,
        });
      },

      syncCartWithServer: async () => {
        const { user, cart } = get();
        if (!user || user.role !== "CUSTOMER") return;
        try {
          if (cart.length > 0) {
            const res = await apiV2.post("/customer/cart/batch", {
              operations: cart.map((c) => ({
                action: "SET_QTY",
                menuItemId: c.id,
                quantity: c.quantity,
              })),
              replaceOnCanteenSwitch: true,
              idempotencyKey: makeCartIdemKey("v2-sync-guest"),
            });
            if (res.data?.data?.cart) {
              get().setServerCart(res.data.data.cart);
              return;
            }
          }
          const getRes = await apiV2.get("/customer/cart");
          if (getRes.data?.data) {
            get().setServerCart(getRes.data.data);
          }
        } catch {
          // Preserve resilience by pulling authoritative server cart on sync mismatch
          try {
            const fallbackRes = await apiV2.get("/customer/cart");
            if (fallbackRes.data?.data) {
              get().setServerCart(fallbackRes.data.data);
            }
          } catch {
            // ignore transient offline error
          }
        }
      },

      setSession: (user, token) => {
        if (token) {
          localStorage.setItem("campteen_token", token);
          localStorage.removeItem("campusbite_v2_token");
          syncSocketAuthToken(token);
        }
        set({ user, isLoadingAuth: false });
        if (user.role === "CUSTOMER") {
          void get().syncCartWithServer();
        }
      },

      fetchMe: async () => {
        const hasSessionToken =
          typeof window !== "undefined" &&
          Boolean(
            localStorage.getItem("campteen_token") ||
              localStorage.getItem("campusbite_v2_token") ||
              get().user
          );
        if (!hasSessionToken) {
          set({ user: null, isLoadingAuth: false });
          return;
        }
        try {
          const res = await apiV2.get("/auth/me");
          const fetchedUser = res.data.data.user as V2User;
          set({ user: fetchedUser, isLoadingAuth: false });
          if (fetchedUser.role === "CUSTOMER") {
            void get().syncCartWithServer();
          }
        } catch {
          localStorage.removeItem("campteen_token");
          localStorage.removeItem("campusbite_v2_token");
          syncSocketAuthToken(null);
          set({ user: null, isLoadingAuth: false });
        }
      },

      logout: async () => {
        try {
          await apiV2.post("/auth/logout");
        } catch {
          // ignore
        }
        localStorage.removeItem("campteen_token");
        localStorage.removeItem("campusbite_v2_token");
        syncSocketAuthToken(null);
        set({ user: null });
      },

      addToCart: (item) => {
        const { user, cart, cartCanteenId, cartCanteenName } = get();
        const snapshot = { cart, cartCanteenId, cartCanteenName };
        let statusResult: {
          status: "ADDED" | "SWITCHED_OUTLET";
          previousCanteenName?: string;
        } = { status: "ADDED" };

        if (cartCanteenId && cartCanteenId !== item.canteenId) {
          const prevName = cartCanteenName || "previous outlet";
          set({
            cart: [{ ...item, quantity: 1 }],
            cartCanteenId: item.canteenId,
            cartCanteenName: item.canteenName,
          });
          statusResult = {
            status: "SWITCHED_OUTLET",
            previousCanteenName: prevName,
          };
        } else {
          const existing = cart.find((c) => c.id === item.id);
          if (existing) {
            set({
              cart: cart.map((c) =>
                c.id === item.id ? { ...c, quantity: c.quantity + 1 } : c
              ),
            });
          } else {
            set({
              cart: [...cart, { ...item, quantity: 1 }],
              cartCanteenId: item.canteenId,
              cartCanteenName: item.canteenName,
            });
          }
        }

        if (user?.role === "CUSTOMER") {
          void apiV2
            .post("/customer/cart/batch", {
              operations: [
                { action: "ADD", menuItemId: item.id, quantity: 1 },
              ],
              replaceOnCanteenSwitch: true,
              idempotencyKey: makeCartIdemKey("v2-add"),
            })
            .then((res) => {
              if (res.data?.data?.cart) {
                get().setServerCart(res.data.data.cart);
              }
            })
            .catch((err: unknown) => {
              set(snapshot);
              const msg =
                (err as { response?: { data?: { error?: string } } })?.response
                  ?.data?.error || "Could not update cart on server.";
              toast.error(msg);
            });
        }

        return statusResult;
      },

      updateQty: (id, qty) => {
        const { user, cart, cartCanteenId, cartCanteenName } = get();
        const snapshot = { cart, cartCanteenId, cartCanteenName };

        if (qty <= 0) {
          const next = cart.filter((c) => c.id !== id);
          set({
            cart: next,
            cartCanteenId: next.length ? cartCanteenId : null,
            cartCanteenName: next.length ? cartCanteenName : null,
          });
        } else {
          set({
            cart: cart.map((c) => (c.id === id ? { ...c, quantity: qty } : c)),
          });
        }

        if (user?.role === "CUSTOMER") {
          void apiV2
            .post("/customer/cart/batch", {
              operations: [
                qty <= 0
                  ? { action: "REMOVE", menuItemId: id }
                  : { action: "SET_QTY", menuItemId: id, quantity: qty },
              ],
              idempotencyKey: makeCartIdemKey("v2-qty"),
            })
            .then((res) => {
              if (res.data?.data?.cart) {
                get().setServerCart(res.data.data.cart);
              }
            })
            .catch((err: unknown) => {
              set(snapshot);
              const msg =
                (err as { response?: { data?: { error?: string } } })?.response
                  ?.data?.error || "Could not update item quantity.";
              toast.error(msg);
            });
        }
      },

      clearCart: (options) => {
        const { user, cart, cartCanteenId, cartCanteenName } = get();
        const snapshot = { cart, cartCanteenId, cartCanteenName };
        set({ cart: [], cartCanteenId: null, cartCanteenName: null });

        if (user?.role === "CUSTOMER" && !options?.skipServerSync) {
          void apiV2
            .delete("/customer/cart")
            .catch(() => {
              set(snapshot);
              toast.error("Failed to clear server cart.");
            });
        }
      },
    }),
    {
      name: "campteen-store",
      partialize: (s) => ({
        theme: s.theme,
        cart: s.cart,
        cartCanteenId: s.cartCanteenId,
        cartCanteenName: s.cartCanteenName,
      }),
      onRehydrateStorage: () => (state) => {
        if (state) applyDocumentTheme(state.theme);
      },
    }
  )
);
