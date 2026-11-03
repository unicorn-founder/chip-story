// src/lib/api-keys.ts
//
// Generation and hashing for public API keys.
//
// ⚠ DUPLICATED, ON PURPOSE — the byte-for-byte twin of
//   apps/backend/src/app/lib/api-keys.ts. The portal mints keys; the backend
//   verifies them. They are separate deploys with separate node_modules and no
//   shared package, so this file exists twice.
//
//   `hashApiKey` and `KEY_PREFIXES` MUST stay identical across both copies. If
//   they drift, the portal issues keys the API cannot recognise and every
//   customer request starts returning 401 — with nothing in the logs pointing
//   at the cause. Change one, change the other, in the same commit.
//
// The plaintext secret exists in exactly two places: the HTTP response that
// creates it, and whatever the customer pastes it into. We store only the
// SHA-256 hash, plus a prefix and last four characters so the portal can render
// something recognisable next to the "Revoke" button.
//
// SHA-256 rather than bcrypt/argon2 on purpose: these are 256-bit random
// secrets, not user-chosen passwords, so there is no dictionary to attack and
// no reason to pay a KDF's cost on every single API request.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export type ApiKeyEnvironment = 'live' | 'test';

/** `cs_live_` / `cs_test_` — the visible, non-secret part of a key. */
export const KEY_PREFIXES: Record<ApiKeyEnvironment, string> = {
    live: 'cs_live_',
    test: 'cs_test_',
};

const SECRET_BYTES = 32; // 256 bits -> 43 base64url characters

export interface GeneratedApiKey {
    /** Full secret, shown to the user once and never again. */
    plaintext: string;
    /** Lowercase hex SHA-256 of `plaintext`. This is what goes in the database. */
    keyHash: string;
    prefix: string;
    lastFour: string;
    environment: ApiKeyEnvironment;
}

export function generateApiKey(environment: ApiKeyEnvironment = 'live'): GeneratedApiKey {
    const prefix = KEY_PREFIXES[environment];
    const secret = randomBytes(SECRET_BYTES).toString('base64url');
    const plaintext = `${prefix}${secret}`;
    return {
        plaintext,
        keyHash: hashApiKey(plaintext),
        prefix,
        lastFour: plaintext.slice(-4),
        environment,
    };
}

export function hashApiKey(plaintext: string): string {
    return createHash('sha256').update(plaintext, 'utf8').digest('hex');
}

/** Shape check before we spend a database round trip on an obvious junk value. */
export function looksLikeApiKey(candidate: string): boolean {
    return Object.values(KEY_PREFIXES).some(
        (p) => candidate.startsWith(p) && candidate.length > p.length + 20
    );
}

export function environmentOf(plaintext: string): ApiKeyEnvironment | null {
    for (const [env, prefix] of Object.entries(KEY_PREFIXES)) {
        if (plaintext.startsWith(prefix)) return env as ApiKeyEnvironment;
    }
    return null;
}

/** Display stub for the portal, e.g. `cs_live_••••••••abcd`. */
export function maskedKey(prefix: string, lastFour: string): string {
    return `${prefix}${'•'.repeat(8)}${lastFour}`;
}

/**
 * Constant-time comparison of two hex hashes. The database lookup is already an
 * equality match on an indexed column, so this is only used where we compare
 * hashes in application code (e.g. the internal REVIEW_SECRET path).
 */
export function safeEqualHex(a: string, b: string): boolean {
    if (a.length !== b.length) return false;
    try {
        return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
    } catch {
        return false;
    }
}
