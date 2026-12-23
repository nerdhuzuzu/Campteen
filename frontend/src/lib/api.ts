import axios from "axios";
import { io, type Socket } from "socket.io-client";

const rawApiBase = (
  import.meta.env.VITE_CAMPTEEN_API_URL ||
  import.meta.env.VITE_V2_API_URL ||
  "/api/v2"
).trim();

export const apiV2 = axios.create({
  baseURL: rawApiBase,
  withCredentials: true,
});

function readStoredToken(): string | null {
  return (
    localStorage.getItem("campteen_token") ||
    localStorage.getItem("campusbite_v2_token")
  );
}

apiV2.interceptors.request.use((config) => {
  const token = readStoredToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

/**
 * Resolves the backend origin for Socket.IO and relative media URLs (/api/v2/public/media/:id or /uploads/:file).
 */
export function resolveBackendOrigin(): string {
  const wsEnv = (
    import.meta.env.VITE_CAMPTEEN_WS_URL ||
    import.meta.env.VITE_V2_WS_URL ||
    ""
  ).trim();
  if (wsEnv) return wsEnv.replace(/\/+$/, "");

  if (rawApiBase.startsWith("http://") || rawApiBase.startsWith("https://")) {
    try {
      return new URL(rawApiBase).origin;
    } catch {
      // fall through
    }
  }
  return typeof window !== "undefined" ? window.location.origin : "";
}

export function resolveMediaUrl(url?: string | null): string | null {
  if (!url) return null;
  if (
    url.startsWith("http://") ||
    url.startsWith("https://") ||
    url.startsWith("data:") ||
    url.startsWith("blob:") ||
    url.startsWith("/images/") ||
    url.startsWith("/assets/")
  ) {
    return url;
  }
  const origin = resolveBackendOrigin();
  return `${origin}${url.startsWith("/") ? "" : "/"}${url}`;
}

let socketV2: Socket | null = null;

export function getSocketV2(): Socket {
  if (!socketV2) {
    const token = readStoredToken();
    socketV2 = io(resolveBackendOrigin(), {
      withCredentials: true,
      auth: { token },
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1500,
      reconnectionDelayMax: 10000,
      transports: ["websocket", "polling"],
    });
  }
  return socketV2;
}

/**
 * Updates Socket.IO handshake auth after login/logout so role-scoped server rooms rebind cleanly.
 */
export function syncSocketAuthToken(token: string | null): void {
  if (!socketV2) return;
  socketV2.auth = { token };
  if (socketV2.connected) {
    socketV2.disconnect().connect();
  }
}

export function formatINR(amount: number | string): string {
  const num = Number(amount || 0);
  const isWhole = Math.abs(num - Math.round(num)) < 0.005;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(num);
}
