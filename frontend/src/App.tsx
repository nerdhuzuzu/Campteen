import { Suspense, lazy, useEffect, useRef } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import {
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from "@tanstack/react-query";
import { Toaster } from "react-hot-toast";
import { useV2Store, type V2Role } from "@/stores/v2Store";
import { getSocketV2 } from "@/lib/api";

const CustomerLoginPage = lazy(() =>
  import("@/pages/auth/AuthPortals").then((m) => ({
    default: m.CustomerLoginPage,
  }))
);
const CustomerRegisterPage = lazy(() =>
  import("@/pages/auth/AuthPortals").then((m) => ({
    default: m.CustomerRegisterPage,
  }))
);
const ManagerLoginPage = lazy(() =>
  import("@/pages/auth/AuthPortals").then((m) => ({
    default: m.ManagerLoginPage,
  }))
);
const AdminLoginPage = lazy(() =>
  import("@/pages/auth/AuthPortals").then((m) => ({
    default: m.AdminLoginPage,
  }))
);
const CustomerPortal = lazy(() =>
  import("@/pages/customer/CustomerPortal").then((m) => ({
    default: m.CustomerPortal,
  }))
);
const ManagerPortal = lazy(() =>
  import("@/pages/manager/ManagerPortal").then((m) => ({
    default: m.ManagerPortal,
  }))
);
const AdminPortal = lazy(() =>
  import("@/pages/admin/AdminPortal").then((m) => ({
    default: m.AdminPortal,
  }))
);
const PickupDisplayPage = lazy(() =>
  import("@/pages/public/PickupDisplayPage").then((m) => ({
    default: m.PickupDisplayPage,
  }))
);
const HomeLandingPage = lazy(() =>
  import("@/pages/public/HomeLandingPage").then((m) => ({
    default: m.HomeLandingPage,
  }))
);
const AboutUsPage = lazy(() =>
  import("@/pages/public/AboutUsPage").then((m) => ({
    default: m.AboutUsPage,
  }))
);
const CustomerCarePage = lazy(() =>
  import("@/pages/public/CustomerCarePage").then((m) => ({
    default: m.CustomerCarePage,
  }))
);
const PrivacyPolicyPage = lazy(() =>
  import("@/pages/public/PrivacyPolicyPage").then((m) => ({
    default: m.PrivacyPolicyPage,
  }))
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function RouteFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background text-xs font-semibold text-muted-foreground">
      Loading Campteen…
    </div>
  );
}

/**
 * Triggers a clean TanStack Query resync whenever Socket.IO reconnects after a drop or backend wake-up.
 */
function SocketReconnectSync() {
  const qc = useQueryClient();
  const hasConnectedOnce = useRef(false);

  useEffect(() => {
    const socket = getSocketV2();
    const handleConnect = () => {
      if (hasConnectedOnce.current) {
        void qc.invalidateQueries();
      }
      hasConnectedOnce.current = true;
    };
    const handleReconnect = () => {
      void qc.invalidateQueries();
    };
    socket.on("connect", handleConnect);
    socket.io.on("reconnect", handleReconnect);
    return () => {
      socket.off("connect", handleConnect);
      socket.io.off("reconnect", handleReconnect);
    };
  }, [qc]);

  return null;
}

function RequireV2Auth({
  role,
  children,
}: {
  role: V2Role;
  children: React.ReactNode;
}) {
  const user = useV2Store((s) => s.user);
  const isLoadingAuth = useV2Store((s) => s.isLoadingAuth);

  if (isLoadingAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-xs font-semibold text-muted-foreground">
        Verifying session…
      </div>
    );
  }

  const loginPath =
    role === "ADMIN"
      ? "/login/admin"
      : role === "MANAGER"
        ? "/login/manager"
        : "/login/customer";

  if (!user) {
    return <Navigate to={loginPath} replace />;
  }

  if (user.role !== role) {
    const ownPath =
      user.role === "ADMIN"
        ? "/admin/dashboard"
        : user.role === "MANAGER"
          ? "/manager/dashboard"
          : "/";
    return <Navigate to={ownPath} replace />;
  }

  return <>{children}</>;
}

/**
 * Public-first customer route:
 * - Unauthenticated guests and authenticated CUSTOMER users see CustomerPortal immediately without forced redirects.
 * - Authenticated ADMIN or MANAGER users visiting "/" are routed to their respective operational consoles.
 */
function PublicHomeRoute() {
  const user = useV2Store((s) => s.user);

  if (user?.role === "ADMIN") {
    return <Navigate to="/admin/dashboard" replace />;
  }
  if (user?.role === "MANAGER") {
    return <Navigate to="/manager/dashboard" replace />;
  }

  return <HomeLandingPage />;
}

/**
 * Customer dashboard route (/customer/*):
 * - Allows guest browsing and authenticated CUSTOMER portal workflows without forced redirects.
 */
function PublicOrCustomerRoute() {
  const user = useV2Store((s) => s.user);

  if (user?.role === "ADMIN") {
    return <Navigate to="/admin/dashboard" replace />;
  }
  if (user?.role === "MANAGER") {
    return <Navigate to="/manager/dashboard" replace />;
  }

  return <CustomerPortal />;
}

export function App() {
  const fetchMe = useV2Store((s) => s.fetchMe);
  const theme = useV2Store((s) => s.theme);

  useEffect(() => {
    void fetchMe();
  }, [fetchMe]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);

  return (
    <QueryClientProvider client={queryClient}>
      <SocketReconnectSync />
      <BrowserRouter>
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route path="/" element={<PublicHomeRoute />} />
            <Route path="/login/customer" element={<CustomerLoginPage />} />
            <Route path="/register/customer" element={<CustomerRegisterPage />} />
            <Route path="/login/manager" element={<ManagerLoginPage />} />
            <Route path="/login/admin" element={<AdminLoginPage />} />
            <Route path="/pickup" element={<PickupDisplayPage />} />
            <Route path="/pickup/:canteenId" element={<PickupDisplayPage />} />
            <Route path="/about-us" element={<AboutUsPage />} />
            <Route path="/customer-care" element={<CustomerCarePage />} />
            <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />

            <Route path="/customer/*" element={<PublicOrCustomerRoute />} />
            <Route
              path="/manager/*"
              element={
                <RequireV2Auth role="MANAGER">
                  <ManagerPortal />
                </RequireV2Auth>
              }
            />
            <Route
              path="/admin/*"
              element={
                <RequireV2Auth role="ADMIN">
                  <AdminPortal />
                </RequireV2Auth>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
        <Toaster position="top-right" />
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;
