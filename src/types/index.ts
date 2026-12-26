export type ThemePref = "light" | "dark" | "system";
export type QrisMode = "platform" | "passthrough";
export type TransactionStatus = "pending" | "paid" | "settled" | "expired" | "failed";
export type PayoutChannelType = "ewallet" | "mbanking";
export type PayoutScheduleType = "realtime" | "scheduled";
export type PayoutStatus = "processing" | "settled" | "failed";
export type PayoutProviderMode = "mock" | "live_payout";

export interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  theme_pref: ThemePref;
  qris_merchant_name: string;
  qris_image_path: string | null;
  created_at: string;
  has_pin?: boolean;
  pin_locked_until?: string | null;
}

export interface Wallet {
  user_id: string;
  pending_balance: number;
  available_balance: number;
  locked_balance: number;
  updated_at: string;
}

export interface Transaction {
  id: string;
  user_id: string;
  external_id: string;
  amount: number;
  method: string;
  qris_mode: QrisMode;
  status: TransactionStatus;
  metadata: Record<string, unknown>;
  settle_after: string | null;
  settled_at: string | null;
  settled_at_wib: string | null;
  created_at: string;
}

export interface Payout {
  id: string;
  user_id: string;
  channel_type: PayoutChannelType;
  provider_code: string;
  account_number: string;
  amount: number;
  transfer_fee: number;
  schedule_type: PayoutScheduleType;
  status: PayoutStatus;
  provider_mode: PayoutProviderMode;
  provider_ref: string | null;
  failure_reason: string | null;
  idempotency_key: string;
  created_at: string;
  updated_at: string;
}

export interface ApiKeyItem {
  id: string;
  user_id: string;
  name: string;
  key_prefix: string;
  is_active: boolean;
  last_used_at: string | null;
  created_at: string;
}

export interface AuditLogItem {
  id: string;
  user_id: string | null;
  action: string;
  payload: Record<string, unknown>;
  created_at: string;
}

export const PAYOUT_TRANSFER_FEE = 1500;

export const EWALLET_PROVIDERS = [
  { code: "DANA", label: "DANA" },
  { code: "OVO", label: "OVO" },
  { code: "GOPAY", label: "GoPay" },
  { code: "SHOPEEPAY", label: "ShopeePay" },
  { code: "LINKAJA", label: "LinkAja" },
] as const;

export const MBANKING_PROVIDERS = [
  { code: "BCA", label: "BCA" },
  { code: "MANDIRI", label: "Mandiri" },
  { code: "BRI", label: "BRI" },
  { code: "BNI", label: "BNI" },
  { code: "BSI", label: "BSI" },
  { code: "PERMATA", label: "Permata" },
  { code: "CIMB", label: "CIMB Niaga" },
] as const;
