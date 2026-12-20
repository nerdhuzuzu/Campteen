import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useShallow } from "zustand/react/shallow";
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Plus,
  RotateCcw,
  Send,
  ShoppingCart,
} from "lucide-react";
import toast from "react-hot-toast";
import { apiV2, formatINR } from "@/lib/api";
import { useV2Store, type ServerCartPayload } from "@/stores/v2Store";

interface AssistantDishCard {
  id: string;
  canteenId: string;
  canteenName: string;
  name: string;
  price: number;
  dietaryType: string;
  preparationTime: number;
  isAvailable: boolean;
  stockQuantity: number;
}

interface ChatTurn {
  id: string;
  role: "user" | "assistant";
  text: string;
  intent?: string;
  items?: AssistantDishCard[];
  clarificationOptions?: AssistantDishCard[];
  cartUpdated?: boolean;
  errorCode?: string | null;
  followUpSuggestions?: string[];
  createdAt: string;
}

interface AiKitchenGuideProps {
  selectedCanteenId: string | null;
  onOpenCartTab?: () => void;
}

const STARTER_PROMPTS = [
  "What's the cheapest item?",
  "Show veg items under ₹50",
  "Suggest a meal under ₹100",
  "What's in my cart?",
  "Where is my current order?",
];

export function AiKitchenGuide({
  selectedCanteenId,
  onOpenCartTab,
}: AiKitchenGuideProps) {
  const queryClient = useQueryClient();
  const { user, setServerCart, cart, cartCanteenName } = useV2Store(
    useShallow((s) => ({
      user: s.user,
      setServerCart: s.setServerCart,
      cart: s.cart,
      cartCanteenName: s.cartCanteenName,
    }))
  );

  const [prompt, setPrompt] = useState("");
  const [sending, setSending] = useState(false);
  const [busyCardId, setBusyCardId] = useState<string | null>(null);
  const [localTurns, setLocalTurns] = useState<ChatTurn[]>([]);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  const sessionQuery = useQuery<{
    messages: ChatTurn[];
    cart: ServerCartPayload;
  }>({
    queryKey: ["v2-ai-session", user?.id],
    enabled: user?.role === "CUSTOMER",
    queryFn: async () => (await apiV2.get("/ai/session")).data.data,
  });

  useEffect(() => {
    if (sessionQuery.data) {
      setLocalTurns(sessionQuery.data.messages || []);
      if (sessionQuery.data.cart) {
        setServerCart(sessionQuery.data.cart);
      }
    }
  }, [sessionQuery.data, setServerCart]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [localTurns, sending]);

  const sendMessage = async (rawText: string) => {
    const clean = rawText.trim();
    if (!clean || sending) return;

    const optimisticUserTurn: ChatTurn = {
      id: `user-${Date.now()}`,
      role: "user",
      text: clean,
      createdAt: new Date().toISOString(),
    };
    setLocalTurns((prev) => [...prev, optimisticUserTurn]);
    setPrompt("");
    setSending(true);

    try {
      const idemKey = `ai-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const res = await apiV2.post(
        "/ai/chat",
        {
          message: clean,
          selectedCanteenId,
          sessionKey: "default",
          idempotencyKey: idemKey,
        },
        { timeout: 15000 }
      );

      const data = res.data.data as {
        intent: string;
        response: string;
        items: AssistantDishCard[];
        clarificationOptions: AssistantDishCard[];
        cartUpdated: boolean;
        cart: ServerCartPayload;
        errorCode: string | null;
        followUpSuggestions: string[];
        messages: ChatTurn[];
      };

      if (data.cart && data.cartUpdated) {
        setServerCart(data.cart);
        void queryClient.invalidateQueries({ queryKey: ["v2-customer-cart"] });
      }

      if (Array.isArray(data.messages) && data.messages.length > 0) {
        setLocalTurns(data.messages);
      } else {
        setLocalTurns((prev) => [
          ...prev,
          {
            id: `ast-${Date.now()}`,
            role: "assistant",
            text: data.response,
            intent: data.intent,
            items: data.items,
            clarificationOptions: data.clarificationOptions,
            cartUpdated: data.cartUpdated,
            errorCode: data.errorCode,
            followUpSuggestions: data.followUpSuggestions,
            createdAt: new Date().toISOString(),
          },
        ]);
      }

      if (data.cartUpdated) {
        toast.success("Tray updated by Kitchen Guide");
      }
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } }; code?: string })
          ?.code === "ECONNABORTED"
          ? "Request timed out while contacting Kitchen Guide. Your cart was not modified."
          : (err as { response?: { data?: { error?: string } } })?.response?.data
              ?.error ||
            "Kitchen Guide could not complete this request. No cart changes were applied.";

      setLocalTurns((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          text: msg,
          errorCode: "REQUEST_FAILED",
          followUpSuggestions: ["What's in my cart?", "What's the cheapest item?"],
          createdAt: new Date().toISOString(),
        },
      ]);
      toast.error(msg);
    } finally {
      setSending(false);
    }
  };

  const handleQuickAddDish = async (dish: AssistantDishCard) => {
    if (busyCardId) return;
    setBusyCardId(dish.id);
    try {
      const res = await apiV2.post("/customer/cart/batch", {
        operations: [{ action: "ADD", menuItemId: dish.id, quantity: 1 }],
        replaceOnCanteenSwitch: false,
        idempotencyKey: `ai-card-${dish.id}-${Date.now()}`,
      });
      if (res.data?.data?.cart) {
        setServerCart(res.data.data.cart);
        void queryClient.invalidateQueries({ queryKey: ["v2-customer-cart"] });
      }
      toast.success(`Added ${dish.name} to tray`);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || `Could not add ${dish.name}.`;
      toast.error(msg);
    } finally {
      setBusyCardId(null);
    }
  };

  const handleResetSession = async () => {
    try {
      await apiV2.delete("/ai/session");
      setLocalTurns([]);
      toast.success("Started a fresh assistant conversation");
    } catch {
      toast.error("Could not clear conversation.");
    }
  };

  const lastAssistantTurn = [...localTurns]
    .reverse()
    .find((t) => t.role === "assistant");
  const activeChips =
    lastAssistantTurn?.followUpSuggestions &&
    lastAssistantTurn.followUpSuggestions.length > 0
      ? lastAssistantTurn.followUpSuggestions
      : STARTER_PROMPTS;

  const totalTrayQty = cart.reduce((sum, i) => sum + i.quantity, 0);

  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-soft">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/40 px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-secondary/15 text-secondary">
            <Bot className="h-4 w-4" strokeWidth={1.5} />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              Campteen kitchen guide
            </h2>
            <p className="text-[11px] text-muted-foreground">
              Live prices, multi-item cart control &amp; Hinglish/English NLU
            </p>
          </div>
        </div>
        {localTurns.length > 0 && (
          <button
            type="button"
            onClick={() => void handleResetSession()}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
            title="Clear chat history"
          >
            <RotateCcw className="h-3 w-3" strokeWidth={1.5} />
            Reset
          </button>
        )}
      </div>

      {/* Quick Suggestions Bar */}
      <div className="flex gap-1.5 overflow-x-auto border-b border-border bg-muted/20 px-3 py-2">
        {activeChips.map((q) => (
          <button
            key={q}
            type="button"
            disabled={sending}
            onClick={() => void sendMessage(q)}
            className="shrink-0 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors duration-150 ease-unslop hover:border-primary disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Conversation History */}
      <div className="max-h-[420px] min-h-[280px] overflow-y-auto p-4 space-y-3 text-xs">
        {localTurns.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <p className="font-medium text-foreground">
              Ask in English or Hinglish to discover food or manage your tray
            </p>
            <p className="mx-auto max-w-sm text-[11px] text-muted-foreground">
              Try &ldquo;What&apos;s the cheapest veg item?&rdquo;, &ldquo;Add 2 samosas and 1 tea&rdquo;, or &ldquo;Suggest a meal under ₹100&rdquo;.
            </p>
          </div>
        ) : (
          localTurns.map((turn) => (
            <div
              key={turn.id}
              className={`flex flex-col ${
                turn.role === "user" ? "items-end" : "items-start"
              }`}
            >
              <div
                className={`max-w-[90%] rounded-xl px-3.5 py-2.5 leading-relaxed ${
                  turn.role === "user"
                    ? "bg-primary text-primary-foreground"
                    : turn.errorCode
                      ? "border border-destructive/40 bg-destructive/5 text-foreground"
                      : "border border-border bg-muted/50 text-foreground"
                }`}
              >
                {turn.errorCode && (
                  <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-destructive">
                    <AlertCircle className="h-3.5 w-3.5" strokeWidth={1.5} />
                    Action Notice
                  </div>
                )}

                {turn.cartUpdated && (
                  <div className="mb-1.5 flex items-center justify-between gap-2 rounded-md border border-[#16a34a]/30 bg-[#16a34a]/10 px-2.5 py-1 text-[11px] font-medium text-[#16a34a] dark:text-[#4cc38a]">
                    <span className="inline-flex items-center gap-1">
                      <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                      Tray synced ({totalTrayQty} item{totalTrayQty === 1 ? "" : "s"}
                      {cartCanteenName ? ` · ${cartCanteenName}` : ""})
                    </span>
                    {onOpenCartTab && totalTrayQty > 0 && (
                      <button
                        type="button"
                        onClick={onOpenCartTab}
                        className="inline-flex items-center gap-1 underline"
                      >
                        <ShoppingCart className="h-3 w-3" />
                        View Tray
                      </button>
                    )}
                  </div>
                )}

                <p className="whitespace-pre-line">{turn.text}</p>

                {/* Clarification Disambiguation Buttons */}
                {turn.clarificationOptions &&
                  turn.clarificationOptions.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {turn.clarificationOptions.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={sending}
                          onClick={() => void sendMessage(`Add 1 ${opt.name}`)}
                          className="rounded-lg border border-primary/40 bg-card px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:border-primary hover:bg-primary/10"
                        >
                          {opt.name} ({opt.canteenName}) · {formatINR(opt.price)}
                        </button>
                      ))}
                    </div>
                  )}

                {/* Grounded Dish Cards */}
                {turn.items && turn.items.length > 0 && !turn.cartUpdated && (
                  <div className="mt-2.5 space-y-1.5">
                    {turn.items.slice(0, 5).map((dish) => (
                      <div
                        key={dish.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-2.5 py-2"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-foreground">
                            {dish.name}
                          </p>
                          <p className="truncate text-[11px] text-muted-foreground">
                            {dish.canteenName} · {dish.dietaryType} · ~{dish.preparationTime}m
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="font-semibold tabular-nums text-primary">
                            {formatINR(dish.price)}
                          </span>
                          {dish.isAvailable ? (
                            <button
                              type="button"
                              disabled={busyCardId === dish.id}
                              onClick={() => void handleQuickAddDish(dish)}
                              className="inline-flex h-7 items-center gap-1 rounded-md bg-primary px-2 text-[11px] font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
                            >
                              <Plus className="h-3 w-3" strokeWidth={1.75} />
                              {busyCardId === dish.id ? "…" : "Add"}
                            </button>
                          ) : (
                            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                              Sold out
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))
        )}

        {sending && (
          <div className="flex items-start">
            <div className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-muted/50 px-3.5 py-2.5 text-muted-foreground">
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary [animation-delay:-0.2s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary [animation-delay:-0.1s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary" />
              <span className="ml-1 text-[11px]">Checking live menu…</span>
            </div>
          </div>
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Input Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(prompt);
        }}
        className="flex gap-2 border-t border-border p-3"
      >
        <input
          type="text"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Ask menu questions or say 'Add 2 samosas and 1 tea'…"
          className="h-10 flex-1 rounded-lg border border-input bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
        />
        <button
          type="submit"
          disabled={sending || !prompt.trim()}
          className="inline-flex h-10 items-center justify-center rounded-lg bg-primary px-3.5 text-xs font-medium text-primary-foreground transition-opacity duration-150 ease-unslop hover:opacity-90 disabled:opacity-50"
          aria-label="Send message"
        >
          <Send className="h-4 w-4" strokeWidth={1.5} />
        </button>
      </form>
    </div>
  );
}
