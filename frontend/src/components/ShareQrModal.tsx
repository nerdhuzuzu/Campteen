import { useRef } from "react";
import { QRCodeCanvas } from "qrcode.react";
import {
  UtensilsCrossed,
  Share2,
  Download,
  X,
  Smartphone,
} from "lucide-react";
import toast from "react-hot-toast";

/**
 * Resolves the public Campteen URL encoded in the Share QR code.
 */
export function resolvePublicV2Url(): string {
  const configured = (import.meta.env.VITE_PUBLIC_APP_URL || "").trim();
  if (
    configured &&
    !configured.includes("localhost") &&
    !configured.includes("127.0.0.1")
  ) {
    return configured.replace(/\/+$/, "");
  }
  if (typeof window !== "undefined" && window.location.origin) {
    return window.location.origin;
  }
  return "";
}

interface ShareQrModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function ShareQrModal({ isOpen, onClose }: ShareQrModalProps) {
  const qrWrapperRef = useRef<HTMLDivElement>(null);

  if (!isOpen) return null;

  const publicUrl = resolvePublicV2Url();

  const handleCopyLink = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(publicUrl);
      } else {
        const input = document.createElement("input");
        input.value = publicUrl;
        document.body.appendChild(input);
        input.select();
        document.execCommand("copy");
        document.body.removeChild(input);
      }
      toast.success("Campteen link copied to clipboard");
    } catch {
      toast.error("Could not copy link to clipboard.");
    }
  };

  const handleNativeShare = async () => {
    try {
      if (
        typeof navigator !== "undefined" &&
        typeof navigator.share === "function"
      ) {
        await navigator.share({
          title: "Campteen — Campus Dining & Canteen Platform",
          text: "Explore Campteen menus and order from campus outlets.",
          url: publicUrl,
        });
        toast.success("Shared Campteen");
      } else {
        await handleCopyLink();
      }
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        toast.error("Native share was unable to complete.");
      }
    }
  };

  const handleDownloadQrPng = () => {
    try {
      const sourceCanvas = qrWrapperRef.current?.querySelector("canvas");
      if (!sourceCanvas) {
        toast.error("QR canvas is not ready for download.");
        return;
      }

      const exportCanvas = document.createElement("canvas");
      const size = 600;
      const padding = 48;
      exportCanvas.width = size;
      exportCanvas.height = size;
      const ctx = exportCanvas.getContext("2d");
      if (!ctx) {
        toast.error("Unable to initialize PNG export canvas.");
        return;
      }

      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, size, size);
      ctx.drawImage(
        sourceCanvas,
        padding,
        padding,
        size - padding * 2,
        size - padding * 2
      );

      const dataUrl = exportCanvas.toDataURL("image/png");
      const anchor = document.createElement("a");
      anchor.href = dataUrl;
      anchor.download = "campteen-qr-code.png";
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);

      toast.success("Downloaded Campteen QR code (PNG)");
    } catch {
      toast.error("Failed to download QR code image.");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-campteen-heading"
    >
      <div className="relative w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-lift text-card-foreground">
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Share Modal"
          className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors duration-150 ease-unslop hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" strokeWidth={1.5} />
        </button>

        {/* Brand Logo & Heading */}
        <div className="flex flex-col items-center text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <UtensilsCrossed className="h-5 w-5" strokeWidth={1.75} />
          </div>
          <span className="mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-xs font-medium text-primary">
            <Smartphone className="h-3.5 w-3.5" strokeWidth={1.5} /> Mobile instant access
          </span>
          <h2
            id="share-campteen-heading"
            className="mt-2 text-lg font-semibold tracking-tight text-foreground"
          >
            Share Campteen
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground max-w-xs">
            Scan this QR code to explore Campteen and order your favourite food.
          </p>
        </div>

        {/* High-Contrast White-Background Dynamic QR Code */}
        <div className="mt-5 flex flex-col items-center">
          <div
            ref={qrWrapperRef}
            className="rounded-xl border border-border bg-white p-4"
          >
            <QRCodeCanvas
              value={publicUrl}
              size={220}
              level="H"
              marginSize={2}
              bgColor="#FFFFFF"
              fgColor="#121113"
            />
          </div>
        </div>

        {/* Primary Action Buttons: Native Share, Download QR Code, Close */}
        <div className="mt-5 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={handleNativeShare}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-border bg-background px-4 text-xs font-medium text-foreground transition-colors duration-150 ease-unslop hover:bg-muted"
          >
            <Share2 className="h-4 w-4 text-primary" strokeWidth={1.5} />
            Native share
          </button>
          <button
            type="button"
            onClick={handleDownloadQrPng}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-xs font-medium text-primary-foreground transition-opacity duration-150 ease-unslop hover:opacity-90"
          >
            <Download className="h-4 w-4" strokeWidth={1.5} />
            Download QR
          </button>
        </div>

        <div className="mt-3">
          <button
            type="button"
            onClick={onClose}
            className="h-9 w-full rounded-lg border border-border bg-muted/50 text-xs font-medium text-muted-foreground transition-colors duration-150 ease-unslop hover:bg-muted hover:text-foreground"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
