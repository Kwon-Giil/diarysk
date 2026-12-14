import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { getRequest } from "@tanstack/react-start/server";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { withRecoveryDb, withUserDb } from "@/lib/db";
import { assertSameSiteRequest } from "@/lib/auth/isolation.server";
import { validatePasswordPolicy } from "@/lib/auth/password-policy";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 unambiguous chars (5 bits/char)
const KEY_LENGTH = 20; // 100 bits of entropy
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_ATTEMPTS = 6;

const globalRateRef = globalThis as typeof globalThis & {
  __pdsRecoveryRateMap__?: Map<string, number[]>;
};

function getRateMap(): Map<string, number[]> {
  globalRateRef.__pdsRecoveryRateMap__ ??= new Map<string, number[]>();
  return globalRateRef.__pdsRecoveryRateMap__;
}

function checkRateLimit(): boolean {
  let ip = "unknown";
  try {
    const req = getRequest();
    if (req) {
      const xff = req.headers.get("x-forwarded-for");
      const realIp = req.headers.get("x-real-ip");
      ip = (xff ? xff.split(",")[0]?.trim() : realIp?.trim()) || "unknown";
    }
  } catch {
    ip = "unknown";
  }

  const now = Date.now();
  const map = getRateMap();
  const prev = (map.get(ip) ?? []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (prev.length >= RATE_MAX_ATTEMPTS) {
    map.set(ip, prev);
    return false;
  }
  prev.push(now);
  map.set(ip, prev);
  if (map.size > 2000) {
    for (const [k, timestamps] of map.entries()) {
      if (timestamps.every((ts) => now - ts >= RATE_WINDOW_MS)) {
        map.delete(k);
      }
    }
  }
  return true;
}

function getLookupPepper(): string {
  return process.env.BETTER_AUTH_SECRET?.trim() || "pds-diary-recovery-dev-pepper";
}

function generateRawRecoveryToken(): string {
  const bytes = randomBytes(KEY_LENGTH);
  let raw = "";
  for (let i = 0; i < KEY_LENGTH; i += 1) {
    raw += ALPHABET[bytes[i]! & 31];
  }
  return raw;
}

function formatRecoveryKey(raw: string): string {
  const groups = raw.match(/.{1,4}/g) ?? [raw];
  return `PDS-${groups.join("-")}`;
}

function normalizeRecoveryKey(input: string): string {
  const cleaned = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return cleaned.startsWith("PDS") && cleaned.length > 3 ? cleaned.slice(3) : cleaned;
}

function computeLookupHmac(normalized: string): string {
  return createHmac("sha256", getLookupPepper()).update(normalized).digest("hex");
}

function constantTimeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}

function maskEmail(email: string): string {
  const at = email.indexOf("@");
  if (at <= 0) return "***";
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (local.length <= 2) {
    return `${local[0] ?? "*"}***@${domain}`;
  }
  const stars = "*".repeat(Math.min(5, Math.max(2, local.length - 2)));
  return `${local.slice(0, 2)}${stars}@${domain}`;
}

export async function getMyRecoveryKeyStatusServer(userId: string): Promise<{
  hasKey: boolean;
  updatedAt: string | null;
}> {
  return withUserDb(userId, async (sql) => {
    const rows = await sql<{ updated_at: string | Date }>`
      SELECT updated_at
      FROM user_recovery_keys
      WHERE user_id = ${userId}
      LIMIT 1
    `;
    const row = rows[0];
    if (!row) return { hasKey: false, updatedAt: null };
    const updatedAt =
      row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at);
    return { hasKey: true, updatedAt };
  });
}

export async function issueMyRecoveryKeyServer(userId: string): Promise<{
  recoveryKey: string;
  updatedAt: string;
}> {
  const raw = generateRawRecoveryToken();
  const formatted = formatRecoveryKey(raw);
  const hmac = computeLookupHmac(raw);
  const keyHash = await hashPassword(raw);

  return withUserDb(userId, async (sql) => {
    const rows = await sql<{ updated_at: string | Date }>`
      INSERT INTO user_recovery_keys (user_id, key_lookup_hmac, key_hash, created_at, updated_at)
      VALUES (${userId}, ${hmac}, ${keyHash}, now(), now())
      ON CONFLICT (user_id) DO UPDATE
        SET key_lookup_hmac = EXCLUDED.key_lookup_hmac,
            key_hash = EXCLUDED.key_hash,
            updated_at = now()
      RETURNING updated_at
    `;
    const ts = rows[0]?.updated_at;
    return {
      recoveryKey: formatted,
      updatedAt: ts instanceof Date ? ts.toISOString() : String(ts ?? new Date().toISOString()),
    };
  });
}

export async function findEmailWithRecoveryKeyServer(rawKey: string): Promise<
  | { ok: true; maskedEmail: string }
  | { ok: false; error: string }
> {
  assertSameSiteRequest();
  if (!checkRateLimit()) {
    return { ok: false, error: "요청이 너무 많습니다. 1분 후 다시 시도해 주세요." };
  }

  const normalized = normalizeRecoveryKey(rawKey);
  if (normalized.length < 16) {
    return { ok: false, error: "복구 키가 올바르지 않습니다." };
  }

  const hmac = computeLookupHmac(normalized);
  return withRecoveryDb(async (sql) => {
    const rows = await sql<{ key_lookup_hmac: string; key_hash: string; email: string }>`
      SELECT r.key_lookup_hmac, r.key_hash, u.email
      FROM user_recovery_keys r
      JOIN "user" u ON u.id = r.user_id
      WHERE r.key_lookup_hmac = ${hmac}
      LIMIT 1
    `;
    const row = rows[0];
    if (!row || !constantTimeHexEqual(row.key_lookup_hmac, hmac)) {
      return { ok: false, error: "복구 키가 올바르지 않습니다." };
    }
    const valid = await verifyPassword({ hash: row.key_hash, password: normalized });
    if (!valid) {
      return { ok: false, error: "복구 키가 올바르지 않습니다." };
    }
    return { ok: true, maskedEmail: maskEmail(row.email) };
  });
}

export async function resetPasswordWithRecoveryKeyServer(
  emailInput: string,
  rawKey: string,
  newPassword: string,
): Promise<
  | { ok: true; newRecoveryKey: string }
  | { ok: false; error: string }
> {
  assertSameSiteRequest();
  if (!checkRateLimit()) {
    return { ok: false, error: "요청이 너무 많습니다. 1분 후 다시 시도해 주세요." };
  }

  const policyError = validatePasswordPolicy(newPassword);
  if (policyError) {
    return { ok: false, error: policyError };
  }

  const email = emailInput.trim().toLowerCase();
  const normalized = normalizeRecoveryKey(rawKey);
  if (!email || normalized.length < 16) {
    return { ok: false, error: "이메일 또는 복구 키가 올바르지 않습니다." };
  }

  const hmac = computeLookupHmac(normalized);
  const newPasswordHash = await hashPassword(newPassword);
  const nextRaw = generateRawRecoveryToken();
  const nextFormatted = formatRecoveryKey(nextRaw);
  const nextHmac = computeLookupHmac(nextRaw);
  const nextKeyHash = await hashPassword(nextRaw);

  return withRecoveryDb(async (sql) => {
    const rows = await sql<{ user_id: string; key_lookup_hmac: string; key_hash: string }>`
      SELECT u.id AS user_id, r.key_lookup_hmac, r.key_hash
      FROM "user" u
      JOIN user_recovery_keys r ON r.user_id = u.id
      WHERE lower(u.email) = ${email}
      LIMIT 1
    `;
    const row = rows[0];
    if (!row || !constantTimeHexEqual(row.key_lookup_hmac, hmac)) {
      return { ok: false, error: "이메일 또는 복구 키가 올바르지 않습니다." };
    }

    const valid = await verifyPassword({ hash: row.key_hash, password: normalized });
    if (!valid) {
      return { ok: false, error: "이메일 또는 복구 키가 올바르지 않습니다." };
    }

    const updatedAccounts = await sql<{ id: string }>`
      UPDATE "account"
      SET password = ${newPasswordHash}, "updatedAt" = now()
      WHERE "userId" = ${row.user_id} AND "providerId" = 'credential'
      RETURNING id
    `;

    if (updatedAccounts.length === 0) {
      await sql`
        INSERT INTO "account" (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
        VALUES (${randomUUID()}, ${row.user_id}, 'credential', ${row.user_id}, ${newPasswordHash}, now(), now())
      `;
    }

    // Immediately invalidate all existing sessions on password reset (T07-C114).
    await sql`DELETE FROM "session" WHERE "userId" = ${row.user_id}`;

    // Rotate recovery key so the used key cannot be replayed.
    await sql`
      UPDATE user_recovery_keys
      SET key_lookup_hmac = ${nextHmac}, key_hash = ${nextKeyHash}, updated_at = now()
      WHERE user_id = ${row.user_id}
    `;

    return { ok: true, newRecoveryKey: nextFormatted };
  });
}
