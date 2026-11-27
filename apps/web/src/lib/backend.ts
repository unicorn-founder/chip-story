// src/lib/backend.ts
//
// Where the backend lives, and a browser helper for its streaming routes.
// Browser code never calls the backend directly (it sends no CORS headers);
// it calls /api/backend/<route>, which forwards with the user's token
// (app/api/backend/[...path]/route.ts).

const DEFAULT_BACKEND = 'https://api.chipsstory.com';

/** Server-side: the backend's origin. BACKEND_URL points it at a local backend (http://localhost:3001). */
export function backendUrl(): string {
    return (process.env.BACKEND_URL?.trim() || DEFAULT_BACKEND).replace(/\/+$/, '');
}

/** `account`: a guest (app/try) asked for something that needs an account; the message offers a free one. */
export type BackendError = { error: string; limit?: number; used?: number; resetsAt?: string | null; upgrade?: boolean; account?: boolean; plan?: 'free' | 'pro' | 'guest' };

/** Ends every limit message that Pro would lift; isUpgradeMessage tells one from other errors once only the text is left (a reel's read_error). */
export const UPGRADE_HINT = 'Go Pro for more.';
/** What the hint said before Pro had a reel cap, still at the end of older reels' read_error. */
const OLD_UPGRADE_HINT = 'Go Pro for unlimited.';
export const isUpgradeMessage = (text: string | null | undefined) => !!text && (text.endsWith(UPGRADE_HINT) || text.endsWith(OLD_UPGRADE_HINT));

/** POSTs JSON through the proxy and returns the JSON answer, or throws with the server's message. */
export async function callBackend<T>(route: string, body: unknown): Promise<T> {
    const res = await fetch(`/api/backend/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = (await res.json().catch(() => ({}))) as T & Partial<BackendError>;
    if (!res.ok) throw new BackendCallError(res.status, json as BackendError);
    return json;
}

export class BackendCallError extends Error {
    constructor(public status: number, public body: BackendError) {
        super(status === 429 ? limitMessage(body) : body?.error || `Request failed (${status})`);
    }

    /** A Free account over one of its limits (the backend's 429 with `upgrade: true`): Pro lifts it. */
    get upgrade(): boolean {
        return isUpgrade(this.status, this.body);
    }
}

/** Whether a response is the Free plan's "over the limit": 429 with `upgrade: true`. */
export function isUpgrade(status: number, body: BackendError | null | undefined): boolean {
    return status === 429 && body?.upgrade === true;
}

/**
 * The words for a 429: what ran out and when it comes back if it does. A Free
 * account's ends with UPGRADE_HINT in place of the backend's own Go Pro line.
 */
export function limitMessage(b: BackendError): string {
    const when = b.resetsAt ? new Date(b.resetsAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : null;
    const what = b.error?.trim().replace(/\s*Go Pro\b.*$/, '').replace(/\.$/, '');
    if (b.upgrade) return `${what || 'That’s the Free plan’s limit'}.${when ? ` More on ${when}.` : ''} ${UPGRADE_HINT}`;
    return `${what || `You’ve used all ${b.limit ?? ''}`.trim()}.${when ? ` More on ${when}.` : ''}`;
}

/** POSTs JSON through the proxy and calls `onEvent` for every NDJSON line as it arrives. */
export async function streamBackend(route: string, body: unknown, onEvent: (ev: Record<string, unknown>) => void, signal?: AbortSignal): Promise<void> {
    const res = await fetch(`/api/backend/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
    if (!res.ok || !res.body) {
        const json = (await res.json().catch(() => ({}))) as BackendError;
        throw new BackendCallError(res.status, json);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf('\n')) >= 0) {
            const line = buffer.slice(0, nl).trim();
            buffer = buffer.slice(nl + 1);
            if (line) onEvent(JSON.parse(line));
        }
    }
    if (buffer.trim()) onEvent(JSON.parse(buffer));
}
