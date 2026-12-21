const DEV_DEFAULT_ORIGINS = ["http://localhost:5174"];

/**
 * Builds the deduplicated list of permitted browser/WebSocket origins from environment variables.
 * Never returns wildcard "*" when NODE_ENV === "production".
 */
export function getAllowedOrigins(): string[] {
  const isProd = process.env.NODE_ENV === "production";
  const rawList = [
    process.env.CAMPTEEN_CORS_ORIGINS || "",
    process.env.V2_CORS_ORIGINS || "",
    process.env.CAMPTEEN_FRONTEND_URL || "",
    process.env.V2_FRONTEND_URL || "",
    process.env.VITE_PUBLIC_APP_URL || "",
  ]
    .join(",")
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter((o) => o.length > 0 && !(isProd && o === "*"));

  if (rawList.length === 0) {
    return isProd ? [] : DEV_DEFAULT_ORIGINS;
  }

  return Array.from(new Set(rawList));
}

export function isOriginAllowed(
  origin: string | undefined,
  allowedOrigins: string[]
): boolean {
  if (!origin) return true;
  const normalized = origin.trim().replace(/\/+$/, "");
  if (
    process.env.NODE_ENV !== "production" &&
    allowedOrigins.includes("*")
  ) {
    return true;
  }
  return allowedOrigins.includes(normalized);
}
