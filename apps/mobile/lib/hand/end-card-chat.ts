// lib/hand/end-card-chat.ts
//
// Designing the end card by chat, on the creator profile (lib/hand/creator):
// the template, the call to action, the line under the handle, the brand
// colours, and a background drawn with Nano Banana. The hand chat in the
// editor sends these as an "end-card" operation; Profile → Your brand talks to
// /api/brand/chat directly (backend app/lib/end-card-chat). A change applies to
// the profile at once and can be undone.

import { supabase } from '@/services/supabase';
import { API_BASE_URL } from '@/services/config';
import { lang, t } from '@/lib/i18n';
import { cleanHandle, keepArt, newCreator, type CreatorProfile, type OutroTemplate } from '@/lib/hand/creator';
import { isHex } from '@/lib/hand/style';
import { endCardOf } from '@/components/hand/end-card';

/** One change to the end card, as the server sends it: only the fields that change. */
export interface EndCardChange {
    template?: OutroTemplate;
    cta?: string;
    line?: string;
    primary?: string;
    secondary?: string;
    /** A background to draw, in English; drawEndCardArt turns it into `artUri`. */
    art?: string;
    noArt?: boolean;
    handle?: string;
    /** The drawn background on the phone; set by drawEndCardArt, not the server. */
    artUri?: string;
}

/** The card as the server is told about it. */
export function endCardNow(p: CreatorProfile | null, on?: boolean) {
    const c = p ?? newCreator();
    return {
        handle: p?.handle || null, template: c.outro, cta: c.cta, line: c.platforms,
        primary: c.primary, secondary: c.secondary, art: !!c.art, ...(on === undefined ? {} : { on }),
    };
}

/** The profile with the change in; a profile is started when there was none and the change gives a handle. */
export function applyEndCard(p: CreatorProfile | null, ch: EndCardChange): CreatorProfile | null {
    const handle = ch.handle ? cleanHandle(ch.handle) : '';
    if (!p && !handle) return null;
    let x: CreatorProfile = p ?? newCreator();
    if (handle) x = { ...x, handle };
    if (ch.template) x = { ...x, outro: ch.template };
    if (ch.cta !== undefined) x = { ...x, cta: ch.cta };
    if (ch.line !== undefined) x = { ...x, platforms: ch.line };
    if (ch.primary && isHex(ch.primary)) x = { ...x, primary: ch.primary.toUpperCase() };
    if (ch.secondary && isHex(ch.secondary)) x = { ...x, secondary: ch.secondary.toUpperCase() };
    if (ch.noArt) x = { ...x, art: null };
    if (ch.artUri) x = { ...x, art: ch.artUri };
    return x;
}

/** True when the change does something applyEndCard can apply. */
export const changesAnything = (ch: EndCardChange) =>
    !!(ch.template || ch.cta !== undefined || ch.line !== undefined || ch.primary || ch.secondary || ch.noArt || ch.artUri || ch.handle);

async function authHeaders(): Promise<Record<string, string>> {
    const { data: { session } } = await supabase.auth.getSession();
    return { 'Content-Type': 'application/json', ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) };
}

/** Draws the background a change asks for (about fifteen seconds) and saves it; the change with `artUri`. */
export async function drawEndCardArt(ch: EndCardChange): Promise<EndCardChange> {
    if (!ch.art?.trim() || ch.artUri) return ch;
    const res = await fetch(`${API_BASE_URL}/api/hand/image`, {
        method: 'POST', headers: await authHeaders(), body: JSON.stringify({ description: ch.art, look: 'background' }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.url) throw new Error(body?.error ?? t.hand.chat.drawFailed);
    return { ...ch, artUri: await keepArt(body.url) };
}

export interface BrandTurn { role: 'user' | 'assistant'; text: string }

/** One message in Your brand's end card chat. */
export async function sendBrandChat(p: CreatorProfile | null, turns: BrandTurn[]): Promise<{ change: EndCardChange; reply: string; suggestions: string[] }> {
    const res = await fetch(`${API_BASE_URL}/api/brand/chat`, {
        method: 'POST', headers: await authHeaders(), body: JSON.stringify({ card: endCardNow(p), turns, lang }),
    });
    if (res.status === 401) throw new Error(t.reel.read.signInAgain);
    const body = await res.json().catch(() => null);
    if (!res.ok || !body) throw new Error(body?.error ?? t.hand.chat.failed);
    return { change: body.change ?? {}, reply: body.reply ?? '', suggestions: body.suggestions ?? [] };
}

/** What a change did, as the chat's change rows. */
export function endCardRows(ch: EndCardChange): { title: string; detail: string }[] {
    const w = t.hand.chat.changes;
    const rows: { title: string; detail: string }[] = [];
    if (ch.handle) rows.push({ title: w.handle, detail: `@${cleanHandle(ch.handle)}` });
    if (ch.template) rows.push({ title: w.endCardLayout, detail: endCardOf(ch.template).name });
    if (ch.cta !== undefined) rows.push({ title: w.cta, detail: ch.cta ? `“${ch.cta}”` : w.off });
    if (ch.line !== undefined) rows.push({ title: w.line, detail: ch.line || w.off });
    if (ch.primary || ch.secondary) rows.push({ title: w.colours, detail: [ch.primary, ch.secondary].filter(Boolean).join(' · ') });
    if (ch.artUri) rows.push({ title: w.background, detail: ch.art ?? '' });
    if (ch.noArt) rows.push({ title: w.background, detail: w.off });
    return rows;
}
