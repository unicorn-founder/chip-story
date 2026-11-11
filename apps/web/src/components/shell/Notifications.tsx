'use client';

// src/components/shell/Notifications.tsx
//
// The bell and its panel (Figma "Web · Notifications"). There is no
// notifications table: the Studio layout derives these from what it already
// knows — reels just rendered or read, reads waiting for a check, the trial
// ending — and the panel remembers in this browser which ones were seen. On a
// phone the panel is a bottom sheet (Notifications.module.css).

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Icon, type IconName } from '@/components/ui/Icon';
import styles from './Notifications.module.css';

export interface Note {
    id: string;
    kind: 'reel' | 'check' | 'sent' | 'trial' | 'billing';
    title: string;
    detail: string;
    href: string;
    at: string;
}

const KIND: Record<Note['kind'], { icon: IconName; tone: string }> = {
    reel: { icon: 'film', tone: 'accent' },
    check: { icon: 'spade', tone: 'amber' },
    sent: { icon: 'check', tone: 'positive' },
    trial: { icon: 'sparkles', tone: 'accent' },
    billing: { icon: 'alert', tone: 'amber' },
};

const SEEN_KEY = 'pc.notes.seen';
const SEEN_CHANGED = 'pc:notes-seen';

// Which notes were seen, as the raw stored string: React re-renders when it
// changes (here or in another tab), and the server renders "none seen".
function readSeen(): string {
    try { return localStorage.getItem(SEEN_KEY) ?? '[]'; } catch { return '[]'; }
}
function subscribeSeen(onChange: () => void) {
    window.addEventListener('storage', onChange);
    window.addEventListener(SEEN_CHANGED, onChange);
    return () => { window.removeEventListener('storage', onChange); window.removeEventListener(SEEN_CHANGED, onChange); };
}

function ago(iso: string): string {
    const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
    if (m < 60) return `${Math.max(1, m)} min`;
    const h = Math.round(m / 60);
    return h < 24 ? `${h} h` : `${Math.round(h / 24)} d`;
}

export function Notifications({ notes }: { notes: Note[] }) {
    const [open, setOpen] = useState(false);
    const raw = useSyncExternalStore(subscribeSeen, readSeen, () => '[]');
    const seen = useMemo(() => { try { return new Set<string>(JSON.parse(raw)); } catch { return new Set<string>(); } }, [raw]);
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
        const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
        document.addEventListener('mousedown', close);
        window.addEventListener('keydown', esc);
        return () => { document.removeEventListener('mousedown', close); window.removeEventListener('keydown', esc); };
    }, [open]);

    const unread = notes.filter((n) => !seen.has(n.id));
    const markAll = () => {
        const next = new Set([...seen, ...notes.map((n) => n.id)]);
        try { localStorage.setItem(SEEN_KEY, JSON.stringify([...next].slice(-200))); } catch { /* private window: nothing to remember */ }
        window.dispatchEvent(new Event(SEEN_CHANGED));
    };

    return (
        <div ref={ref} style={{ position: 'relative' }}>
            <button type="button" className="icon-btn outlined" aria-label={`Notifications${unread.length ? `, ${unread.length} new` : ''}`} aria-expanded={open} onClick={() => setOpen((o) => !o)} style={open ? { background: 'var(--accent-soft)' } : undefined}>
                <Icon name="bell" />
                {unread.length ? <span style={{ position: 'absolute', top: 7, right: 9, width: 9, height: 9, borderRadius: 999, background: 'var(--negative)', border: '2px solid var(--surface)' }} /> : null}
            </button>
            {open ? <div className={styles.scrim} onClick={() => setOpen(false)} aria-hidden /> : null}
            {open ? (
                <div className={`card ${styles.panel}`} role="dialog" aria-label="Notifications">
                    <div className={`row ${styles.head}`}>
                        <span className="h-4 grow">Notifications</span>
                        {unread.length ? <button type="button" className="link" onClick={markAll}>Mark all read</button> : null}
                        <button type="button" className={`icon-btn ${styles.close}`} aria-label="Close" onClick={() => setOpen(false)}><Icon name="x" /></button>
                    </div>
                    {notes.length === 0 ? (
                        <p className="body-s" style={{ padding: '18px', borderTop: '1px solid var(--border)' }}>Nothing new. Reads, renders and posts show up here.</p>
                    ) : notes.map((n) => {
                        const k = KIND[n.kind];
                        const isNew = !seen.has(n.id);
                        return (
                            <Link key={n.id} href={n.href} onClick={() => setOpen(false)} className="row gap-12" style={{ padding: '12px 18px', borderTop: '1px solid var(--border)', alignItems: 'flex-start', background: isNew ? 'rgba(93,59,231,0.04)' : undefined }}>
                                <span className="tile" style={{ background: k.tone === 'accent' ? 'var(--accent-soft)' : k.tone === 'amber' ? 'var(--amber-soft)' : 'var(--positive-soft)', color: k.tone === 'accent' ? 'var(--accent-ink)' : k.tone === 'amber' ? 'var(--amber)' : 'var(--positive)' }}><Icon name={k.icon} /></span>
                                <span className="grow stack gap-4">
                                    <span style={{ fontSize: 14, fontWeight: 600 }}>{n.title}</span>
                                    <span className="body-s" style={{ fontSize: 12 }}>{n.detail}</span>
                                </span>
                                <span className="stack" style={{ alignItems: 'flex-end', gap: 6 }}>
                                    <span className="text-3" style={{ fontSize: 11 }}>{ago(n.at)}</span>
                                    {isNew ? <span style={{ width: 8, height: 8, borderRadius: 999, background: 'var(--accent)' }} /> : null}
                                </span>
                            </Link>
                        );
                    })}
                    <div style={{ padding: '12px 18px', borderTop: '1px solid var(--border)', textAlign: 'center' }}>
                        <Link href="/settings#notifications" className={`text-2 ${styles.foot}`} style={{ fontSize: 12, fontWeight: 600 }} onClick={() => setOpen(false)}>Notification settings</Link>
                    </div>
                </div>
            ) : null}
        </div>
    );
}
