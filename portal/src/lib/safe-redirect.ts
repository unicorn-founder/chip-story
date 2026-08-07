// src/lib/safe-redirect.ts
//
// `?next=` comes from the URL, so it is attacker-controlled: a phishing link can
// send someone to portal.chipsstory.com/login?next=<somewhere else>, and after a
// genuine sign-in we would hand them straight to the attacker's page carrying
// the trust of having just authenticated.
//
// `startsWith('/')` is NOT sufficient. `//evil.com` and `/\evil.com` are both
// protocol-relative URLs that browsers resolve to a different origin while
// passing that check.

const DEFAULT = '/';

export function safeNextPath(candidate: string | null | undefined): string {
    if (!candidate) return DEFAULT;
    if (!candidate.startsWith('/')) return DEFAULT;
    // Protocol-relative: '//host' and the backslash variant browsers normalise.
    if (candidate.startsWith('//') || candidate.startsWith('/\\')) return DEFAULT;
    // Defence in depth: anything that parses as absolute against a throwaway
    // base and lands off-origin is rejected regardless of how it was spelled.
    try {
        const parsed = new URL(candidate, 'https://portal.invalid');
        if (parsed.origin !== 'https://portal.invalid') return DEFAULT;
        return parsed.pathname + parsed.search + parsed.hash;
    } catch {
        return DEFAULT;
    }
}
