import crypto from "crypto";
import type { PayoutChannelType, PayoutProviderMode } from "@/types";

export interface DisbursementRequest {
  payoutId: string;
  idempotencyKey: string;
  channelType: PayoutChannelType;
  providerCode: string;
  accountNumber: string;
  accountHolderName?: string;
  amount: number;
  scheduleType: "realtime" | "scheduled";
}

export interface DisbursementResult {
  status: "processing" | "settled" | "failed";
  providerRef: string;
  failureReason?: string;
}

export interface PayoutAdapter {
  readonly mode: PayoutProviderMode;
  disburse(req: DisbursementRequest): Promise<DisbursementResult>;
}

const XENDIT_CHANNEL_MAP: Record<string, string> = {
  // E-Wallets
  DANA: "ID_DANA",
  OVO: "ID_OVO",
  GOPAY: "ID_GOPAY",
  SHOPEEPAY: "ID_SHOPEEPAY",
  LINKAJA: "ID_LINKAJA",
  // Banks / M-Banking
  BCA: "ID_BCA",
  MANDIRI: "ID_MANDIRI",
  BRI: "ID_BRI",
  BNI: "ID_BNI",
  BSI: "ID_BSI",
  PERMATA: "ID_PERMATA",
  CIMB: "ID_CIMB",
};

function toXenditChannelCode(providerCode: string): string {
  const upper = providerCode.trim().toUpperCase();
  if (upper.startsWith("ID_")) return upper;
  return XENDIT_CHANNEL_MAP[upper] || `ID_${upper}`;
}

function normalizeXenditBaseUrl(rawUrl: string): string {
  const cleaned = rawUrl.trim().replace(/\/+$/, "");
  try {
    const parsed = new URL(cleaned);
    if (parsed.hostname === "xendit.co" || parsed.hostname === "www.xendit.co") {
      return "https://api.xendit.co";
    }
    return cleaned;
  } catch {
    return "https://api.xendit.co";
  }
}

export function isXenditConfigured(baseUrl?: string, apiKey?: string): boolean {
  const url = (baseUrl ?? process.env.PAYOUT_PROVIDER_BASE_URL ?? "").toLowerCase();
  const key = (apiKey ?? process.env.PAYOUT_PROVIDER_API_KEY ?? "").trim();
  return url.includes("xendit.co") || key.startsWith("xnd_");
}

/**
 * Sandbox / Uji Coba adapter.
 * Tidak mengirim uang sungguhan ke bank / e-wallet.
 */
export class MockPayoutAdapter implements PayoutAdapter {
  readonly mode: PayoutProviderMode = "mock";

  async disburse(req: DisbursementRequest): Promise<DisbursementResult> {
    const refSuffix = crypto.randomBytes(4).toString("hex").toUpperCase();
    const providerRef = `MOCK-${req.providerCode.toUpperCase()}-${refSuffix}`;

    // Simulasi nomor khusus gagal untuk pengujian UI & rollback saldo
    if (req.accountNumber.endsWith("0000")) {
      return {
        status: "failed",
        providerRef,
        failureReason: "Simulasi sandbox: nomor rekening/e-wallet tujuan ditolak.",
      };
    }

    // Simulasi transfer terjadwal tetap berstatus processing menunggu webhook
    if (req.scheduleType === "scheduled") {
      return {
        status: "processing",
        providerRef,
      };
    }

    return {
      status: "settled",
      providerRef,
    };
  }
}

/**
 * Native Xendit Payouts v2 Adapter (POST /v2/payouts).
 * Menggunakan Basic Auth (apiKey:) dan Idempotency-Key sesuai dokumentasi Xendit.
 */
export class XenditPayoutAdapter implements PayoutAdapter {
  readonly mode: PayoutProviderMode = "live_payout";
  private readonly baseUrl: string;
  private readonly apiKey: string;

  constructor(baseUrl: string, apiKey: string) {
    this.baseUrl = normalizeXenditBaseUrl(baseUrl);
    this.apiKey = apiKey.trim();
  }

  async disburse(req: DisbursementRequest): Promise<DisbursementResult> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15_000);

    try {
      const basicToken = Buffer.from(`${this.apiKey}:`).toString("base64");
      const channelCode = toXenditChannelCode(req.providerCode);
      const holderName = (req.accountHolderName || "AuroraPay Merchant").trim();

      const response = await fetch(`${this.baseUrl}/v2/payouts`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Basic ${basicToken}`,
          "Idempotency-Key": req.idempotencyKey,
        },
        body: JSON.stringify({
          reference_id: req.payoutId,
          channel_code: channelCode,
          channel_properties: {
            account_number: req.accountNumber.trim(),
            account_holder_name: holderName,
          },
          amount: req.amount,
          currency: "IDR",
          description: `AuroraPay Payout ${req.providerCode} ${req.payoutId.slice(0, 8)}`,
        }),
        signal: controller.signal,
      });

      const payload = (await response.json().catch(() => ({}))) as {
        id?: string;
        reference_id?: string;
        status?: string;
        failure_code?: string;
        message?: string;
        error_code?: string;
        errors?: { message?: string }[];
      };

      const providerRef = payload.id || payload.reference_id || `XND-${req.payoutId.slice(0, 8)}`;

      if (!response.ok) {
        const detailedError =
          payload.errors?.[0]?.message ||
          payload.message ||
          payload.failure_code ||
          payload.error_code ||
          `Xendit API mengembalikan HTTP ${response.status}.`;
        return {
          status: "failed",
          providerRef,
          failureReason: detailedError,
        };
      }

      const xndStatus = (payload.status || "").toUpperCase();
      if (xndStatus === "SUCCEEDED" || xndStatus === "COMPLETED") {
        return { status: "settled", providerRef };
      }

      if (xndStatus === "FAILED" || xndStatus === "CANCELLED" || xndStatus === "REVERSED") {
        return {
          status: "failed",
          providerRef,
          failureReason: payload.failure_code || payload.message || `Payout ${xndStatus}`,
        };
      }

      // ACCEPTED / REQUESTED / LOCKED -> wait for Xendit webhook payout.succeeded / payout.failed
      return { status: "processing", providerRef };
    } catch (err) {
      const isAbort = err instanceof Error && err.name === "AbortError";
      return {
        status: "processing",
        providerRef: `PENDING-${req.payoutId.slice(0, 8).toUpperCase()}`,
        failureReason: isAbort
          ? "Koneksi ke Xendit timeout (15 detik), menunggu konfirmasi webhook."
          : undefined,
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }
}

/**
 * Live Disbursement Adapter generik untuk mitra disbursement berizin non-Xendit.
 * Membutuhkan PAYOUT_PROVIDER_BASE_URL dan PAYOUT_PROVIDER_API_KEY.
 */
export class LiveDisbursementAdapter implements PayoutAdapter {
  readonly mode: PayoutProviderMode = "live_payout";
  private readonly baseUrl: string;
  private readonly apiKey: string;

  constructor(baseUrl: string, apiKey: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.apiKey = apiKey;
  }

  async disburse(req: DisbursementRequest): Promise<DisbursementResult> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15_000);

    try {
      const response = await fetch(`${this.baseUrl}/v1/disbursements`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
          "Idempotency-Key": req.idempotencyKey,
        },
        body: JSON.stringify({
          reference_id: req.payoutId,
          channel_type: req.channelType,
          provider_code: req.providerCode,
          account_number: req.accountNumber,
          account_holder_name: req.accountHolderName || "AuroraPay Merchant",
          amount: req.amount,
          schedule_type: req.scheduleType,
        }),
        signal: controller.signal,
      });

      const payload = (await response.json().catch(() => ({}))) as {
        status?: string;
        provider_ref?: string;
        reference?: string;
        id?: string;
        message?: string;
        failure_reason?: string;
      };

      const providerRef =
        payload.provider_ref || payload.reference || payload.id || `LIVE-${req.payoutId.slice(0, 8)}`;

      if (!response.ok) {
        return {
          status: "failed",
          providerRef,
          failureReason:
            payload.failure_reason ||
            payload.message ||
            `Provider disbursement mengembalikan HTTP ${response.status}.`,
        };
      }

      if (payload.status === "settled" || payload.status === "completed") {
        return { status: "settled", providerRef };
      }

      if (payload.status === "failed" || payload.status === "rejected") {
        return {
          status: "failed",
          providerRef,
          failureReason: payload.failure_reason || payload.message || "Disbursement gagal.",
        };
      }

      return { status: "processing", providerRef };
    } catch (err) {
      const isAbort = err instanceof Error && err.name === "AbortError";
      return {
        status: "processing",
        providerRef: `PENDING-${req.payoutId.slice(0, 8).toUpperCase()}`,
        failureReason: isAbort
          ? "Koneksi provider timeout (15 detik), menunggu konfirmasi webhook."
          : undefined,
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }
}

export function getPayoutProviderMode(): PayoutProviderMode {
  return process.env.PAYOUT_PROVIDER_MODE === "live_payout" ? "live_payout" : "mock";
}

export function getPayoutAdapter(): PayoutAdapter {
  const mode = getPayoutProviderMode();
  if (mode === "live_payout") {
    const baseUrl = process.env.PAYOUT_PROVIDER_BASE_URL;
    const apiKey = process.env.PAYOUT_PROVIDER_API_KEY;
    if (!baseUrl || !apiKey) {
      throw new Error(
        "PAYOUT_PROVIDER_MODE disetel ke live_payout, tetapi PAYOUT_PROVIDER_BASE_URL atau PAYOUT_PROVIDER_API_KEY belum diisi."
      );
    }
    if (isXenditConfigured(baseUrl, apiKey)) {
      return new XenditPayoutAdapter(baseUrl, apiKey);
    }
    return new LiveDisbursementAdapter(baseUrl, apiKey);
  }
  return new MockPayoutAdapter();
}
