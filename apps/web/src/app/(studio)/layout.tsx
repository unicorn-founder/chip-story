// src/app/(studio)/layout.tsx
//
// Everything with the Studio sidebar. Signed-out visitors were already sent to
// /login (or, at the home page, to /try) by the proxy. A guest (app/try) gets
// the guest bar above every page and a sidebar card that offers an account. Everyone signed in gets in: without Pro it's the Free
// plan (lib/subscription.ts isPro — and a plan that couldn't be checked counts
// as Free, so a RevenueCat outage locks nobody out). This builds the sidebar's
// plan card and the bell's notifications, and mounts the pieces every Studio
// page shares: the uploader (drop a clip anywhere) and ⌘K search.

import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { getViewer, getViewerPlan } from '@/lib/session';
import { allFlags } from '@/lib/flags';
import { daysUntil, isPro, type Plan } from '@/lib/subscription';
import { listReels } from '@/lib/data/reels';
import { listEvents } from '@/lib/data/events';
import { Sidebar, type SidebarPlan } from '@/components/shell/Sidebar';
import { Topbar } from '@/components/shell/Topbar';
import { MobileNav } from '@/components/shell/MobileNav';
import { CommandPalette } from '@/components/shell/CommandPalette';
import { SessionWatcher } from '@/components/shell/SessionWatcher';
import { GuestBar } from '@/components/shell/GuestBar';
import { OfflineBanner } from '@/components/shell/OfflineBanner';
import { Uploader } from '@/components/studio/Uploader';
import { PRO_REELS_PER_MONTH } from '@/components/ui/Upgrade';
import type { Note } from '@/components/shell/Notifications';

function planCard(plan: Plan, guest: boolean): SidebarPlan {
    if (guest) return { title: 'Guest · trying it out', detail: 'Create a free account to export your reel and keep everything you make.', warn: false, guest: true };
    if (plan.status === 'error') return { title: 'Free for now', detail: 'We couldn’t check your plan. If you have Pro, it shows up in a minute.', warn: true, free: true };
    if (!isPro(plan)) return { title: 'Free · 1 reel to try', detail: 'Export one reel free, with the watermark.', warn: false, free: true };
    const end = plan.expiresAt ? new Date(plan.expiresAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : null;
    if (plan.billingIssue) return { title: 'Payment problem', detail: 'We couldn’t renew Pro. Update your card to keep it.', warn: true };
    if (plan.trial) {
        const d = daysUntil(plan.expiresAt);
        return { title: `Pro trial · ${d} day${d === 1 ? '' : 's'} left`, detail: end ? `Everything unlocked until ${end}.` : 'Everything unlocked.', warn: false };
    }
    if (!plan.willRenew && end && plan.store !== 'promotional') return { title: plan.name, detail: `Ends ${end}. Your reels stay yours.`, warn: false };
    return { title: plan.name.replace(/Yearly|Monthly/, (m) => m.toLowerCase()), detail: `${PRO_REELS_PER_MONTH} hand reels a month, 1080p exports.`, warn: false };
}

function notesFrom(plan: Plan, reels: Awaited<ReturnType<typeof listReels>>['reels']): Note[] {
    const notes: Note[] = [];
    for (const r of reels.slice(0, 20)) {
        if (r.status === 'needs_check') notes.push({ id: `check-${r.id}`, kind: 'check', title: 'Check one card', detail: `${r.title} — the read wasn’t sure of a card`, href: `/reels/${r.id}/edit`, at: r.updatedAt });
        if (r.exportedAt) notes.push({ id: `reel-${r.id}-${r.exportedAt}`, kind: 'reel', title: 'Your reel is ready', detail: r.title, href: `/reels/${r.id}/ready`, at: r.exportedAt });
        for (const [p, s] of Object.entries(r.posts)) {
            if (s?.status === 'sent' || s?.status === 'posted') notes.push({ id: `post-${r.id}-${p}`, kind: 'sent', title: p === 'tiktok' ? 'In your TikTok inbox' : 'Posted', detail: r.title, href: `/reels/${r.id}/ready`, at: s.at });
        }
    }
    const d = daysUntil(plan.expiresAt);
    if (plan.trial && d != null && d <= 2) notes.push({ id: `trial-${plan.expiresAt}`, kind: 'trial', title: `Your free week ends in ${d} day${d === 1 ? '' : 's'}`, detail: `${plan.name} starts then`, href: '/settings#plan', at: new Date().toISOString() });
    if (plan.billingIssue) notes.push({ id: `billing-${plan.expiresAt}`, kind: 'billing', title: 'We couldn’t renew Pro', detail: 'Update your card to keep Pro', href: '/settings#plan', at: new Date().toISOString() });
    return notes.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);
}

export default async function StudioLayout({ children }: { children: ReactNode }) {
    const viewer = await getViewer();
    if (!viewer) redirect('/login');
    const plan = (await getViewerPlan())!;

    const flags = allFlags();
    const [{ reels }, events] = await Promise.all([listReels({ limit: 40 }), listEvents()]);

    return (
        <div className="app">
            <Sidebar templates={flags.templates} viewer={viewer} plan={planCard(plan, viewer.guest)} />
            <main className="main">
                <Topbar notes={notesFrom(plan, reels)} />
                {viewer.guest ? <GuestBar /> : null}
                {children}
            </main>
            <MobileNav />
            <Uploader events={events.filter((e) => !e.result).map((e) => ({ id: e.id, name: e.name }))} />
            <CommandPalette
                reels={reels.map((r) => ({ id: r.id, title: r.title, detail: r.status === 'ready' ? 'Reel' : 'Draft' }))}
                events={events.map((e) => ({ id: e.id, name: e.name, detail: [e.location, e.date].filter(Boolean).join(' · ') }))}
                templates={flags.templates}
            />
            {/* A guest has nothing to sign back in with, so there's no "you were signed out" for them. */}
            {viewer.guest ? null : <SessionWatcher email={viewer.email} provider={viewer.provider} />}
            <OfflineBanner />
        </div>
    );
}
