import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  UtensilsCrossed,
  Volume2,
  VolumeX,
  Clock,
  CheckCircle2,
  ChefHat,
  ArrowLeft,
  RefreshCw,
} from "lucide-react";
import { apiV2, getSocketV2 } from "@/lib/api";
import { playPickupReadyChime } from "@/lib/sound";

interface PickupOrderEntry {
  id: string;
  orderNumber: string;
  tokenNumber: number | null;
  pickupToken: string;
  status: string;
  itemsCount: number;
  createdAt: string;
  readyAt: string | null;
}

export function PickupDisplayPage() {
  const { canteenId } = useParams<{ canteenId?: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [nowStr, setNowStr] = useState(() =>
    new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  );
  const seenReadyIdsRef = useRef<Set<string>>(new Set());
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  useEffect(() => {
    const t = setInterval(() => {
      setNowStr(
        new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        })
      );
    }, 15000);
    return () => clearInterval(t);
  }, []);

  const outletsQuery = useQuery({
    queryKey: ["v2-public-pickup-outlets"],
    queryFn: async () => (await apiV2.get("/public/establishments")).data.data,
    enabled: !canteenId,
  });

  const boardQuery = useQuery({
    queryKey: ["v2-public-pickup-board", canteenId],
    queryFn: async () =>
      (await apiV2.get(`/public/pickup/${canteenId}`)).data.data,
    enabled: Boolean(canteenId),
    refetchInterval: 10000,
  });

  useEffect(() => {
    if (!canteenId) return;
    const socket = getSocketV2();
    socket.emit("join:pickup", canteenId);

    const onPickupEvent = (payload?: {
      canteenId?: string;
      status?: string;
      orderId?: string;
    }) => {
      if (payload?.canteenId && payload.canteenId !== canteenId) return;
      if (
        payload?.status === "READY" &&
        payload?.orderId &&
        !seenReadyIdsRef.current.has(payload.orderId)
      ) {
        seenReadyIdsRef.current.add(payload.orderId);
        if (soundEnabledRef.current) {
          playPickupReadyChime();
        }
      }
      void queryClient.invalidateQueries({
        queryKey: ["v2-public-pickup-board", canteenId],
      });
    };

    socket.on("pickup:updated", onPickupEvent);
    socket.on("order:updated", onPickupEvent);
    return () => {
      socket.emit("leave:pickup", canteenId);
      socket.off("pickup:updated", onPickupEvent);
      socket.off("order:updated", onPickupEvent);
    };
  }, [canteenId, queryClient]);

  useEffect(() => {
    const readyList: PickupOrderEntry[] = boardQuery.data?.readyOrders ?? [];
    if (seenReadyIdsRef.current.size === 0 && readyList.length > 0) {
      readyList.forEach((o) => seenReadyIdsRef.current.add(o.id));
    }
  }, [boardQuery.data?.readyOrders]);

  if (!canteenId) {
    const outlets = outletsQuery.data ?? [];
    return (
      <div className="min-h-screen bg-background text-foreground p-6 sm:p-10">
        <div className="mx-auto max-w-4xl space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <UtensilsCrossed className="h-5 w-5" strokeWidth={1.75} />
              </div>
              <div>
                <h1 className="font-display text-xl font-semibold tracking-tight">
                  Campteen Counter Pickup Displays
                </h1>
                <p className="text-xs text-muted-foreground">
                  Select an active campus outlet to open its live counter token screen
                </p>
              </div>
            </div>
            <Link
              to="/"
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-medium hover:bg-muted"
            >
              <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} />
              Back to menus
            </Link>
          </div>

          {outlets.length === 0 ? (
            <div className="rounded-2xl border border-border bg-card p-12 text-center shadow-soft">
              <p className="text-sm font-medium text-foreground">
                No active outlets available yet
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Pickup screens appear once an outlet is registered and active.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {outlets.map(
                (est: {
                  id: string;
                  name: string;
                  type: string;
                  location: string | null;
                  opening_time: string;
                  closing_time: string;
                }) => (
                  <button
                    key={est.id}
                    type="button"
                    onClick={() => navigate(`/pickup/${est.id}`)}
                    className="rounded-2xl border border-border/80 bg-card p-5 text-left shadow-soft transition-colors hover:border-primary"
                  >
                    <span className="text-xs font-medium text-primary">
                      {est.type}
                    </span>
                    <h2 className="mt-1 font-display text-base font-semibold text-foreground">
                      {est.name}
                    </h2>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {est.location || "Campus Outlet"} · {est.opening_time}–
                      {est.closing_time}
                    </p>
                  </button>
                )
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  const establishment = boardQuery.data?.establishment;
  const readyOrders: PickupOrderEntry[] = boardQuery.data?.readyOrders ?? [];
  const preparingOrders: PickupOrderEntry[] =
    boardQuery.data?.preparingOrders ?? [];

  return (
    <div className="min-h-screen bg-[#111513] text-[#F8F7F1] flex flex-col">
      {/* Clean Distraction-Free Display Header */}
      <header className="border-b border-[#24322B] bg-[#161E19] px-5 py-4 sm:px-8">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center bg-[#173E32] border border-[#D2A447]/40 text-[#F8F7F1]">
              <UtensilsCrossed className="h-5 w-5" strokeWidth={1.75} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-display text-lg font-semibold uppercase tracking-[0.04em] text-[#F8F7F1]">
                  {establishment?.name || "Campteen"}
                </span>
                <span className="border border-[#D2A447]/40 bg-[#173E32]/60 px-2 py-0.5 text-[11px] uppercase tracking-wider text-[#DCE8D9]">
                  Live Counter Pickup
                </span>
              </div>
              <p className="text-xs text-[#A5B4AB]">
                Show your order token number at the counter when Ready
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 border border-[#24322B] bg-[#121915] px-3 py-1.5 font-mono text-xs tabular-nums text-[#DCE8D9]">
              <Clock className="h-3.5 w-3.5 text-[#D2A447]" strokeWidth={1.5} />
              {nowStr}
            </span>

            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              className={`inline-flex h-9 items-center gap-1.5 border px-3 text-xs font-medium transition-colors ${
                soundEnabled
                  ? "border-[#173E32] bg-[#173E32] text-[#F8F7F1]"
                  : "border-[#24322B] bg-[#121915] text-[#A5B4AB]"
              }`}
            >
              {soundEnabled ? (
                <Volume2 className="h-4 w-4" strokeWidth={1.5} />
              ) : (
                <VolumeX className="h-4 w-4" strokeWidth={1.5} />
              )}
              {soundEnabled ? "Chime On" : "Muted"}
            </button>

            <button
              type="button"
              onClick={() =>
                void queryClient.invalidateQueries({
                  queryKey: ["v2-public-pickup-board", canteenId],
                })
              }
              aria-label="Refresh pickup board"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#2f2b27] bg-[#22201e] text-[#a69f95] hover:text-[#faf7f2]"
            >
              <RefreshCw className="h-4 w-4" strokeWidth={1.5} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Split Token Board */}
      <main className="mx-auto w-full max-w-7xl flex-1 p-5 sm:p-8 grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Ready for Pickup (7 columns, prominent tokens) */}
        <section className="lg:col-span-7 flex flex-col rounded-2xl border border-[#2d4a3a] bg-[#161e19] p-5 sm:p-6">
          <div className="flex items-center justify-between border-b border-[#24392d] pb-4">
            <div className="flex items-center gap-2.5">
              <CheckCircle2
                className="h-6 w-6 text-[#4cc38a]"
                strokeWidth={1.75}
              />
              <div>
                <h1 className="font-display text-lg font-semibold tracking-tight text-[#faf7f2]">
                  Your order is ready
                </h1>
                <p className="text-xs text-[#8cb8a0]">
                  Show your ticket number at the counter to collect your meal
                </p>
              </div>
            </div>
            <span className="rounded-lg bg-[#4cc38a]/15 px-3 py-1 font-mono text-sm font-medium tabular-nums text-[#4cc38a]">
              {readyOrders.length} Ready
            </span>
          </div>

          {readyOrders.length === 0 ? (
            <div className="my-auto py-16 text-center text-sm text-[#7f9387]">
              No tokens ready for collection yet.
            </div>
          ) : (
            <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3">
              {readyOrders.map((ord) => (
                <div
                  key={ord.id}
                  className="rounded-xl border border-[#4cc38a]/40 bg-[#1c2821] p-5 text-center"
                >
                  <span className="text-xs font-medium text-[#8cb8a0]">
                    Token
                  </span>
                  <p className="mt-1 font-mono text-4xl font-semibold tracking-tight tabular-nums text-[#4cc38a]">
                    #{ord.pickupToken}
                  </p>
                  <p className="mt-2 font-mono text-xs tabular-nums text-[#a69f95]">
                    {ord.itemsCount} item{ord.itemsCount === 1 ? "" : "s"}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Preparing / In Kitchen (5 columns) */}
        <section className="lg:col-span-5 flex flex-col border border-[#24322B] bg-[#161E19] p-5 sm:p-6">
          <div className="flex items-center justify-between border-b border-[#24322B] pb-4">
            <div className="flex items-center gap-2.5">
              <ChefHat className="h-5 w-5 text-[#D2A447]" strokeWidth={1.75} />
              <div>
                <h2 className="font-display text-lg font-semibold uppercase tracking-wide text-[#F8F7F1]">
                  Preparing
                </h2>
                <p className="text-xs text-[#A5B4AB]">
                  Kitchen is preparing these tokens
                </p>
              </div>
            </div>
            <span className="border border-[#D2A447]/35 bg-[#D2A447]/15 px-3 py-1 font-mono text-sm font-medium tabular-nums text-[#D2A447]">
              {preparingOrders.length} In Queue
            </span>
          </div>

          {preparingOrders.length === 0 ? (
            <div className="my-auto py-16 text-center text-sm text-[#A5B4AB]">
              Kitchen queue is currently clear.
            </div>
          ) : (
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-2">
              {preparingOrders.map((ord) => (
                <div
                  key={ord.id}
                  className="flex items-center justify-between border border-[#24322B] bg-[#1D2821] px-4 py-3.5"
                >
                  <div>
                    <p className="font-mono text-2xl font-medium tabular-nums text-[#F8F7F1]">
                      #{ord.pickupToken}
                    </p>
                    <p className="text-[11px] text-[#A5B4AB]">
                      {ord.status === "PREPARING" ? "Cooking" : "Confirmed"}
                    </p>
                  </div>
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${
                      ord.status === "PREPARING"
                        ? "bg-[#D2A447]"
                        : "bg-[#8ec9ad]"
                    }`}
                  />
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
