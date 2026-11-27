// src/components/ui/primitives.tsx
//
// Small presentational pieces that mirror the Figma components: PC/Playing
// card, Logo/<platform>, Web/Banner, Web/Progress, skeleton bones. Server-safe.

import type { ReactNode } from 'react';
import Image from 'next/image';
import { Icon, type IconName } from './Icon';

const RED_SUITS = new Set(['♥', '♦']);

/** A card face, e.g. <PlayingCard card="K♣" />. "T" shows as 10. */
export function PlayingCard({ card, size, dim, className = '' }: { card: string | null; size?: 'l'; dim?: boolean; className?: string }) {
    if (!card) return <span className={`pcard slot ${size ?? ''} ${className}`} aria-label="Card not out yet" />;
    const suit = card.slice(-1);
    const rank = card.slice(0, -1).replace('T', '10');
    return (
        <span className={`pcard ${RED_SUITS.has(suit) ? 'red' : ''} ${size ?? ''} ${dim ? 'dim' : ''} ${className}`} aria-label={`${rank} of ${suit}`}>
            <span>{rank}</span>
            <span className="suit">{suit}</span>
        </span>
    );
}

export type Platform = 'tiktok' | 'youtube' | 'instagram';

export const PLATFORM_NAME: Record<Platform, string> = { tiktok: 'TikTok', youtube: 'YouTube Shorts', instagram: 'Instagram Reels' };

const LOGO_SVG: Record<Platform, ReactNode> = {
    tiktok: <path d="M16.2 3c.4 2.7 2.1 4.3 4.6 4.5v3.3c-1.7 0-3.2-.5-4.6-1.4v6.4a6.1 6.1 0 1 1-6.1-6.1h.6v3.4a2.8 2.8 0 1 0 2.2 2.7V3h3.3z" fill="#fff" />,
    youtube: <path d="M9.5 8.2v7.6l6.6-3.8-6.6-3.8z" fill="#fff" />,
    instagram: (
        <>
            <rect x="3.5" y="3.5" width="17" height="17" rx="5" stroke="#fff" strokeWidth="2" fill="none" />
            <circle cx="12" cy="12" r="4" stroke="#fff" strokeWidth="2" fill="none" />
            <circle cx="17.2" cy="6.8" r="1.2" fill="#fff" />
        </>
    ),
};

export function PlatformLogo({ platform, size = 36 }: { platform: Platform; size?: number }) {
    return (
        <span className={`logo logo-${platform}`} style={{ width: size, height: size, borderRadius: size * 0.28 }} aria-label={PLATFORM_NAME[platform]}>
            <svg viewBox="0 0 24 24" aria-hidden>{LOGO_SVG[platform]}</svg>
        </span>
    );
}

const BANNER_ICON: Record<'error' | 'warning' | 'info' | 'success', IconName> = { error: 'alert-circle', warning: 'alert', info: 'info', success: 'check' };

export function Banner({ kind, title, children, action, icon }: {
    kind: 'error' | 'warning' | 'info' | 'success';
    title: string;
    children?: ReactNode;
    action?: ReactNode;
    icon?: IconName;
}) {
    return (
        <div className={`banner banner-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
            <Icon name={icon ?? BANNER_ICON[kind]} />
            <div className="grow stack gap-4">
                <div className="title">{title}</div>
                {children ? <div className="body">{children}</div> : null}
            </div>
            {action}
        </div>
    );
}

export function Progress({ label, value, fraction }: { label: ReactNode; value?: ReactNode; fraction: number }) {
    return (
        <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fraction * 100)}>
            <div className="row gap-8">
                <span className="grow" style={{ fontSize: 13, fontWeight: 600 }}>{label}</span>
                {value != null ? <span className="num text-3" style={{ fontSize: 12 }}>{value}</span> : null}
            </div>
            <div className="track"><div className="bar" style={{ width: `${Math.max(0, Math.min(1, fraction)) * 100}%` }} /></div>
        </div>
    );
}

/** A skeleton bone; never wider than where it sits, so fixed widths drawn at 1440 still fit a phone. */
export function Bone({ w, h, r }: { w: number | string; h: number; r?: number }) {
    return <div className="skeleton" style={{ width: w, maxWidth: '100%', height: h, borderRadius: r ?? 8 }} />;
}

/** An empty state: an icon tile, a title, a line, and an optional action. */
export function Empty({ icon, title, children, action, dashed }: { icon: IconName; title: string; children?: ReactNode; action?: ReactNode; dashed?: boolean }) {
    return (
        <div className="card stack gap-8" style={{ alignItems: 'center', textAlign: 'center', padding: '28px 24px', ...(dashed ? { borderStyle: 'dashed', borderWidth: 1.5, borderColor: 'var(--border-strong)' } : {}) }}>
            <span className="tile" style={{ width: 44, height: 44, borderRadius: 12 }}><Icon name={icon} /></span>
            <div style={{ fontSize: 15, fontWeight: 600 }}>{title}</div>
            {children ? <p className="body-s" style={{ maxWidth: 360 }}>{children}</p> : null}
            {action}
        </div>
    );
}

/** The app's logo — the chip with the play button (apps/mobile assets/images/splash-logo.png, cut out to public/logo.png) — and the name. */
export function Wordmark({ size = 17 }: { size?: number }) {
    return (
        <span className="brand" style={{ padding: 0, fontSize: size }}>
            <Image className="logo" src="/logo.png" alt="" width={size + 15} height={size + 15} unoptimized priority />
            <span>PokerCreator<span className="ai">.ai</span></span>
        </span>
    );
}
