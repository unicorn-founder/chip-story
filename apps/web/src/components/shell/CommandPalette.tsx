'use client';

// src/components/shell/CommandPalette.tsx
//
// ⌘K search (Figma 251:3595). Opens on SHELL_EVENTS.search — the top bar fires
// it from the search pill and from ⌘K — and searches what the Studio layout
// already loaded: reels, tournaments, and a short list of things to do. Typing
// filters and highlights the match; ↑↓ move, ↵ opens, ⌘↵ opens in a new tab,
// esc closes. On a phone it fills the screen from the top (the keyboard takes
// the bottom), esc reads Cancel and the key hints go.
//
// New reel and Upload a clip fire SHELL_EVENTS.upload synchronously from the
// key or click, so the uploader's file picker still counts as user-initiated.

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Icon, type IconName } from '@/components/ui/Icon';
import { signOut } from '@/app/auth/actions';
import { fire, SHELL_EVENTS } from './events';
import s from './CommandPalette.module.css';

export interface CommandPaletteProps {
    reels: { id: string; title: string; detail: string }[];
    events: { id: string; name: string; detail: string }[];
    templates: boolean;
}

type Group = 'Reels' | 'Tournaments' | 'Do';

interface Item {
    key: string;
    group: Group;
    title: string;
    detail?: string;
    icon: IconName | 'thumb';
    href?: string;
    run?: () => void;
}

const LIMIT: Record<Group, number> = { Reels: 6, Tournaments: 4, Do: 8 };
const EMPTY_LIMIT: Record<Group, number> = { Reels: 4, Tournaments: 3, Do: 8 };

/** Items whose title (or detail) contains every word of the query, best match first. */
function search(items: Item[], query: string, limit: number): Item[] {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return items.slice(0, limit);
    return items
        .map((item) => {
            const title = item.title.toLowerCase();
            const hay = `${title} ${item.detail?.toLowerCase() ?? ''}`;
            if (!words.every((w) => hay.includes(w))) return null;
            const at = title.indexOf(words[0]);
            return { item, rank: at === -1 ? 1000 : at };
        })
        .filter((x): x is { item: Item; rank: number } => !!x)
        .sort((a, b) => a.rank - b.rank)
        .slice(0, limit)
        .map((x) => x.item);
}

/** The title with every occurrence of the query's words picked out. */
function highlight(text: string, query: string): ReactNode {
    const words = query.trim().split(/\s+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (!words.length) return text;
    const parts = text.split(new RegExp(`(${words.join('|')})`, 'gi'));
    return parts.map((part, i) => (i % 2 === 1 ? <mark key={i} className={s.match}>{part}</mark> : part));
}

export function CommandPalette({ reels, events, templates }: CommandPaletteProps) {
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [active, setActive] = useState(0);
    const listRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const onOpen = () => {
            setQuery('');
            setActive(0);
            setOpen(true);
        };
        window.addEventListener(SHELL_EVENTS.search, onOpen);
        return () => window.removeEventListener(SHELL_EVENTS.search, onOpen);
    }, []);

    useEffect(() => {
        if (!open) return;
        listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
    }, [open, active]);

    if (!open) return null;

    const actions: Item[] = [
        { key: 'new-reel', group: 'Do', title: 'New reel', icon: 'plus', run: () => fire(SHELL_EVENTS.upload) },
        { key: 'upload', group: 'Do', title: 'Upload a clip', icon: 'upload', run: () => fire(SHELL_EVENTS.upload) },
        { key: 'new-tournament', group: 'Do', title: 'Start a tournament', icon: 'trophy', href: '/tournaments/new' },
        ...(templates ? [{ key: 'templates', group: 'Do' as const, title: 'Templates', icon: 'template' as const, href: '/templates' }] : []),
        { key: 'brand', group: 'Do', title: 'Brand kit', icon: 'palette', href: '/brand' },
        { key: 'settings', group: 'Do', title: 'Settings', icon: 'sliders', href: '/settings' },
        { key: 'sign-out', group: 'Do', title: 'Sign out', icon: 'logout', run: () => void signOut() },
    ];
    const q = query.trim();
    const limits = q ? LIMIT : EMPTY_LIMIT;
    const groups: [Group, Item[]][] = [
        ['Reels', search(reels.map((r) => ({ key: `reel-${r.id}`, group: 'Reels', title: r.title, detail: r.detail, icon: 'thumb', href: `/reels/${r.id}/edit` })), q, limits.Reels)],
        ['Tournaments', search(events.map((e) => ({ key: `event-${e.id}`, group: 'Tournaments', title: e.name, detail: e.detail, icon: 'trophy', href: `/tournaments/${e.id}` })), q, limits.Tournaments)],
        ['Do', search(actions, q, limits.Do)],
    ];
    const flat = groups.flatMap(([, items]) => items);
    const current = Math.min(active, Math.max(0, flat.length - 1));

    function close() {
        setOpen(false);
    }

    function choose(item: Item | undefined, newTab: boolean) {
        if (!item) return;
        close();
        if (item.href) {
            if (newTab) window.open(item.href, '_blank', 'noopener');
            else router.push(item.href);
        } else {
            item.run?.();
        }
    }

    function onKeyDown(e: KeyboardEvent) {
        if (e.key === 'ArrowDown' && flat.length) {
            e.preventDefault();
            setActive((current + 1) % flat.length);
        } else if (e.key === 'ArrowUp' && flat.length) {
            e.preventDefault();
            setActive((current - 1 + flat.length) % flat.length);
        } else if (e.key === 'Enter') {
            e.preventDefault();
            choose(flat[current], e.metaKey || e.ctrlKey);
        } else if (e.key === 'Escape') {
            e.preventDefault();
            close();
        }
    }

    return (
        <div className={s.scrim} onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
            <div className={s.panel} role="dialog" aria-modal="true" aria-label="Search">
                <div className={s.inputRow}>
                    <Icon name="search" />
                    <input
                        className={s.input}
                        autoFocus
                        placeholder="Search reels and tournaments"
                        value={query}
                        onChange={(e) => { setQuery(e.target.value); setActive(0); }}
                        onKeyDown={onKeyDown}
                        role="combobox"
                        aria-expanded
                        aria-controls="palette-results"
                        aria-activedescendant={flat.length ? `palette-${flat[current].key}` : undefined}
                        aria-autocomplete="list"
                    />
                    <button type="button" className={`kbd ${s.close}`} onClick={close} style={{ border: 0 }} aria-label="Close search"><span className="hide-phone">esc</span><span className={s.cancel}>Cancel</span></button>
                </div>

                <div className={s.results} id="palette-results" role="listbox" ref={listRef}>
                    {flat.length === 0 ? (
                        <p className={s.empty}>Nothing matches “{q}”. Try a reel or tournament name.</p>
                    ) : (
                        groups.map(([group, items]) => (items.length ? (
                            <div key={group} role="group" aria-label={group} className={s.group}>
                                <span className={`overline muted ${s.groupHead}`}>{group}</span>
                                {items.map((item) => {
                                    const i = flat.indexOf(item);
                                    return (
                                        <div
                                            key={item.key}
                                            id={`palette-${item.key}`}
                                            role="option"
                                            aria-selected={i === current}
                                            data-index={i}
                                            className={s.item}
                                            onMouseMove={() => { if (i !== current) setActive(i); }}
                                            onClick={(e) => choose(item, e.metaKey || e.ctrlKey)}
                                        >
                                            {item.icon === 'thumb' ? <span className={s.thumb} /> : <span className={`tile ${s.tile}`}><Icon name={item.icon} /></span>}
                                            <span className="grow stack">
                                                <span className={s.title}>{highlight(item.title, q)}</span>
                                                {item.detail ? <span className={s.detail}>{item.detail}</span> : null}
                                            </span>
                                            {i === current ? <span className={s.enter} aria-hidden>↵</span> : null}
                                        </div>
                                    );
                                })}
                            </div>
                        ) : null))
                    )}
                </div>

                <div className={s.foot}>
                    <span>↑↓ move</span>
                    <span>↵ open</span>
                    <span>⌘↵ open in new tab</span>
                </div>
            </div>
        </div>
    );
}
