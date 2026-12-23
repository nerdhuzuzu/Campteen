import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import toast from "react-hot-toast";
import { apiV2 } from "@/lib/api";
import { useV2Store, type V2User } from "@/stores/v2Store";

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (config: {
            client_id: string;
            callback: (response: { credential?: string }) => void;
            auto_select?: boolean;
            ux_mode?: "popup" | "redirect";
            error_callback?: (err: { type?: string }) => void;
          }) => void;
          renderButton: (
            parent: HTMLElement,
            options: {
              type?: "standard" | "icon";
              theme?: "outline" | "filled_blue" | "filled_black";
              size?: "large" | "medium" | "small";
              text?: "signin_with" | "signup_with" | "continue_with" | "signin";
              shape?: "rectangular" | "pill" | "circle" | "square";
              width?: number;
              logo_alignment?: "left" | "center";
            }
          ) => void;
        };
      };
    };
  }
}

interface GoogleSignInButtonProps {
  onSuccess: (user: V2User) => void;
  endpoint?: string;
  label?: string;
  includeCartToast?: boolean;
  getSuccessMessage?: (user: V2User) => string;
}

function OfficialGoogleLogo() {
  return (
    <svg
      className="h-4 w-4 shrink-0"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.3 0 6.08-1.09 8.105-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.225 1.18-3.24 0-5.985-2.19-6.965-5.13H1.03v3.14C3.045 21.19 7.21 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.035 14.04A7.22 7.22 0 0 1 4.65 12c0-.71.135-1.4.385-2.04V6.82H1.03A11.98 11.98 0 0 0 0 12c0 1.94.465 3.77 1.03 5.18l4.005-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.8 0 3.41.62 4.685 1.84l3.51-3.51C18.075 1.19 15.295 0 12 0 7.21 0 3.045 2.81 1.03 6.82l4.005 3.14C6.015 6.94 8.76 4.75 12 4.75Z"
      />
    </svg>
  );
}

export function GoogleSignInButton({
  onSuccess,
  endpoint = "/auth/customer/google",
  label = "Continue with Google",
  includeCartToast = true,
  getSuccessMessage,
}: GoogleSignInButtonProps) {
  const clientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID || "").trim();
  const theme = useV2Store((s) => s.theme);
  const setSession = useV2Store((s) => s.setSession);
  const cartCount = useV2Store((s) =>
    s.cart.reduce((sum, item) => sum + item.quantity, 0)
  );

  const gsiContainerRef = useRef<HTMLDivElement | null>(null);
  const onSuccessRef = useRef(onSuccess);
  const endpointRef = useRef(endpoint);
  const cartCountRef = useRef(cartCount);
  const includeCartToastRef = useRef(includeCartToast);
  const getSuccessMessageRef = useRef(getSuccessMessage);
  onSuccessRef.current = onSuccess;
  endpointRef.current = endpoint;
  cartCountRef.current = cartCount;
  includeCartToastRef.current = includeCartToast;
  getSuccessMessageRef.current = getSuccessMessage;

  const [gsiReady, setGsiReady] = useState(false);
  const [scriptFailed, setScriptFailed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!clientId) return;

    let cancelled = false;

    const initGsi = () => {
      if (cancelled || !window.google?.accounts?.id || !gsiContainerRef.current) {
        return;
      }
      setScriptFailed(false);
      window.google.accounts.id.initialize({
        client_id: clientId,
        ux_mode: "popup",
        error_callback: (err) => {
          if (cancelled) return;
          const t = err?.type || "";
          const origin =
            typeof window !== "undefined" ? window.location.origin : "";
          const msg =
            t === "popup_failed_to_open"
              ? "Google sign-in popup was blocked by your browser. Please allow popups and try again."
              : t === "popup_closed"
                ? "Google sign-in popup was closed before completion."
                : `Google Sign-In could not connect for ${origin}. Verify this origin is listed in Google Cloud Console.`;
          setErrorMsg(msg);
        },
        callback: async (response) => {
          const credential = response.credential;
          if (!credential) {
            setErrorMsg("Google sign-in was cancelled or returned no token.");
            return;
          }
          setSubmitting(true);
          setErrorMsg(null);
          try {
            const res = await apiV2.post(endpointRef.current, {
              idToken: credential,
            });
            const signedInUser = res.data.data.user as V2User;
            setSession(signedInUser, res.data.data.token);
            const activeCartCount = cartCountRef.current;
            const customMsg = getSuccessMessageRef.current?.(signedInUser);
            toast.success(
              customMsg
                ? customMsg
                : includeCartToastRef.current && activeCartCount > 0
                  ? `Welcome, ${signedInUser.fullName}! Your tray (${activeCartCount} item${activeCartCount === 1 ? "" : "s"}) is ready.`
                  : `Signed in as ${signedInUser.fullName}`
            );
            onSuccessRef.current(signedInUser);
          } catch (err: unknown) {
            const msg =
              (err as { response?: { data?: { error?: string } } })?.response
                ?.data?.error || "Google authentication failed.";
            setErrorMsg(msg);
            toast.error(msg);
          } finally {
            setSubmitting(false);
          }
        },
      });

      const hostEl = gsiContainerRef.current;
      hostEl.innerHTML = "";
      const width = Math.min(Math.max(hostEl.offsetWidth || 340, 240), 400);
      window.google.accounts.id.renderButton(hostEl, {
        type: "standard",
        theme: theme === "dark" ? "filled_black" : "outline",
        size: "large",
        text: "continue_with",
        shape: "pill",
        width,
        logo_alignment: "center",
      });
      setGsiReady(true);
    };

    if (window.google?.accounts?.id) {
      initGsi();
      return () => {
        cancelled = true;
      };
    }

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existingScript) {
      existingScript.addEventListener("load", initGsi);
      return () => {
        cancelled = true;
        existingScript.removeEventListener("load", initGsi);
      };
    }

    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = initGsi;
    script.onerror = () => {
      if (!cancelled) {
        setGsiReady(false);
        setScriptFailed(true);
        setErrorMsg(
          "Could not load Google Sign-In script. Check network or browser privacy shields."
        );
      }
    };
    document.head.appendChild(script);

    return () => {
      cancelled = true;
    };
  }, [clientId, theme, setSession]);

  const handleFallbackClick = () => {
    if (!clientId) {
      const msg =
        "Google Sign-In requires VITE_GOOGLE_CLIENT_ID to be configured.";
      setErrorMsg(msg);
      toast.error(msg);
      return;
    }
    if (scriptFailed) {
      const msg =
        "Google Sign-In script could not load. Please disable strict tracker blockers or sign in with email & password.";
      setErrorMsg(msg);
      toast.error(msg);
      return;
    }
    toast("Loading Google Sign-In… please retry in a moment.");
  };

  return (
    <div className="space-y-2">
      {/* Official Google Identity Services rendered button when configured and loaded */}
      {clientId && (
        <div
          ref={gsiContainerRef}
          className={`flex min-h-[42px] w-full items-center justify-center overflow-hidden ${
            gsiReady && !submitting ? "" : "hidden"
          }`}
        />
      )}

      {/* Campteen-styled Continue with Google button with official Google logo (fallback / loading / unconfigured state) */}
      {(!clientId || !gsiReady || submitting) && (
        <button
          type="button"
          disabled={submitting}
          onClick={handleFallbackClick}
          className="flex h-10 w-full items-center justify-center gap-2.5 rounded-full border border-border bg-card px-4 text-sm font-medium text-foreground shadow-soft transition-colors duration-150 ease-unslop hover:bg-muted/70 disabled:opacity-60"
        >
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
              Connecting Google account…
            </>
          ) : (
            <>
              <OfficialGoogleLogo />
              <span>{label}</span>
            </>
          )}
        </button>
      )}

      {errorMsg && (
        <p className="text-center text-[11px] font-medium text-[#dc2626] dark:text-[#e5484d]">
          {errorMsg}
        </p>
      )}
    </div>
  );
}
