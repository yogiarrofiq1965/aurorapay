const WIB_TIMEZONE = "Asia/Jakarta";

export function formatRupiah(amount: number | string | null | undefined): string {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return "Rp0";
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(num);
}

export function formatDateTimeWib(isoDate: string | Date | null | undefined): string {
  if (!isoDate) return "-";
  const date = typeof isoDate === "string" ? new Date(isoDate) : isoDate;
  if (Number.isNaN(date.getTime())) return "-";

  const formatted = new Intl.DateTimeFormat("id-ID", {
    timeZone: WIB_TIMEZONE,
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);

  return `${formatted.replace(/\./g, ":")} WIB`;
}

export function formatTimeWib(isoDate: string | Date | null | undefined): string {
  if (!isoDate) return "-";
  const date = typeof isoDate === "string" ? new Date(isoDate) : isoDate;
  if (Number.isNaN(date.getTime())) return "-";

  const formatted = new Intl.DateTimeFormat("id-ID", {
    timeZone: WIB_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);

  return `${formatted.replace(/\./g, ":")} WIB`;
}

export function maskAccountNumber(num: string): string {
  const clean = num.trim();
  if (clean.length <= 4) return clean;
  return `${"•".repeat(Math.max(clean.length - 4, 2))}${clean.slice(-4)}`;
}

export function generateIdempotencyKey(prefix = "ap"): string {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
      : Math.random().toString(36).slice(2, 18);
  return `${prefix}_${Date.now()}_${rand}`;
}
