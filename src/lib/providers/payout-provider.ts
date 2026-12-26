import crypto from "crypto";
import type { PayoutChannelType, PayoutProviderMode } from "@/types";

export interface DisbursementRequest {
  payoutId: string;
  idempotencyKey: string;
  channelType: PayoutChannelType;
  providerCode: string;
  accountNumber: string;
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
 * Live Disbursement Adapter untuk mitra disbursement berizin.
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
    return new LiveDisbursementAdapter(baseUrl, apiKey);
  }
  return new MockPayoutAdapter();
}
