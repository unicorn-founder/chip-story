'use client';

// src/components/shell/Sidebar.tsx
//
// The Studio's sidebar (Figma "Web · Studio — Home" → Sidebar): wordmark, New
// reel, the sections, the plan, Support & feedback (the landing site's support
// page, and an email to us), Settings and the account with its sign-out.
// Templates appears only when its feature flag is on (lib/flags.ts).
//
// On the Free plan the plan card is the way to Pro: it says whether the one
// free reel is still there to try (the backend's usage, lib/usage.ts, asked
// once when the sidebar mounts) and goes to /checkout.

import Link from 'next/link';
import { track } from '@/lib/analytics';
import { usePathname } from 'next/navigation';
import { Icon, type IconName } from '@/components/ui/Icon';
import { Wordmark } from '@/components/ui/primitives';
import { CHECKOUT } from '@/components/ui/Upgrade';
import { signOut } from '@/app/auth/actions';
import { usedUp, useUsage } from '@/lib/usage';
import { fire, SHELL_EVENTS } from './events';

export interface SidebarPlan {
    title: string;
    detail: string;
    warn: boolean;
    /** The Free plan (or a plan that couldn't be checked): the card offers Pro. */
    free?: boolean;
}

export interface SidebarProps {
    templates: boolean;
    viewer: { name: string; initials: string; provider: 'apple' | 'google' | 'email' };
    plan: SidebarPlan;
}

/** The landing site's support page (apps/landing app/support): FAQs and a form that reaches us. */
const SUPPORT_URL = 'https://chipsstory.com/support';
const FEEDBACK_MAIL = `mailto:development@unicornfounder.ai?subject=${encodeURIComponent('PokerCreator.ai feedback')}`;

// Short enough to sit beside the sign-out button in the 240px sidebar.
const PROVIDER = { apple: 'Apple sign-in', google: 'Google sign-in', email: 'Email sign-in' };

export function Sidebar({ templates, viewer, plan }: SidebarProps) {
    const pathname = usePathname();
    const items: { href: string; label: string; icon: IconName }[] = [
        { href: '/', label: 'Home', icon: 'home' },
        { href: '/reels', label: 'Reels', icon: 'film' },
        { href: '/tournaments', label: 'Tournaments', icon: 'trophy' },
        ...(templates ? [{ href: '/templates', label: 'Templates', icon: 'template' as const }] : []),
        { href: '/brand', label: 'Brand kit', icon: 'palette' },
    ];
    const current = (href: string) => (href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`));
    const free = !!plan.free;
    const usage = useUsage(free);
    const card = free && !plan.warn && usedUp(usage, 'export') ? { ...plan, title: 'Free · reel used', detail: 'Go Pro for unlimited reels without the watermark.' } : plan;

    return (
        <aside className="sidebar" aria-label="Studio">
            <Link href="/" style={{ padding: '0 8px 20px' }}><Wordmark /></Link>
            <button type="button" className="btn btn-primary btn-block" onClick={() => fire(SHELL_EVENTS.upload)}>
                <Icon name="plus" /> New reel
            </button>
            <div style={{ height: 16 }} />
            <nav className="stack gap-4">
                {items.map((i) => (
                    <Link key={i.href} href={i.href} className="nav-item" aria-current={current(i.href) ? 'page' : undefined}>
                        <Icon name={i.icon} /> {i.label}
                    </Link>
                ))}
            </nav>
            <div className="grow" />
            <Link href={free ? CHECKOUT : '/settings#plan'} onClick={free ? () => track('Go Pro Click', { from: 'sidebar' }) : undefined} className="plan-card" style={card.warn ? { background: 'var(--amber-soft)' } : undefined}>
                <span className="name" style={card.warn ? { color: 'var(--amber)' } : undefined}><Icon name={card.warn ? 'alert' : 'sparkles'} /> {card.title}</span>
                <p>{card.detail}</p>
                {free ? <span className="btn btn-primary btn-s" style={{ marginTop: 6, alignSelf: 'flex-start' }}><Icon name="sparkles" /> Go Pro</span> : null}
            </Link>
            <div style={{ height: 8 }} />
            <span className="overline muted" style={{ padding: '8px 12px 4px' }}>Support & feedback</span>
            <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer" className="nav-item"><Icon name="info" /> Help & support <Icon name="external" style={{ marginLeft: 'auto', width: 14, height: 14 }} /></a>
            <a href={FEEDBACK_MAIL} className="nav-item"><Icon name="mail" /> Send feedback</a>
            <Link href="/settings" className="nav-item" aria-current={current('/settings') ? 'page' : undefined}><Icon name="sliders" /> Settings</Link>
            <div className="account">
                <span className="avatar">{viewer.initials}</span>
                <span className="stack grow" style={{ minWidth: 0 }}>
                    <span style={{ fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{viewer.name}</span>
                    <span style={{ fontSize: 12, color: 'var(--text-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{PROVIDER[viewer.provider]}</span>
                </span>
                <form action={signOut}>
                    <button type="submit" className="icon-btn" aria-label="Sign out" title="Sign out" style={{ width: 32, height: 32 }}><Icon name="logout" /></button>
                </form>
            </div>
        </aside>
    );
}
