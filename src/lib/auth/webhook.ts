import crypto from "crypto";

export function verifyHmacSha256Signature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string | undefined
): boolean {
  if (!secret || !signatureHeader) {
    return false;
  }

  const provided = signatureHeader
    .trim()
    .replace(/^sha256=/i, "")
    .toLowerCase();

  if (!/^[0-9a-f]{64}$/.test(provided)) {
    return false;
  }

  const expected = crypto
    .createHmac("sha256", secret)
    .update(rawBody, "utf8")
    .digest("hex");

  const providedBuf = Buffer.from(provided, "hex");
  const expectedBuf = Buffer.from(expected, "hex");

  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

export function verifyCallbackToken(
  tokenHeader: string | null,
  secret: string | undefined
): boolean {
  if (!secret || !tokenHeader) {
    return false;
  }
  const provided = Buffer.from(tokenHeader.trim(), "utf8");
  const expected = Buffer.from(secret.trim(), "utf8");
  if (provided.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(provided, expected);
}
