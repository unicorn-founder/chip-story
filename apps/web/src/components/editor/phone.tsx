'use client';

// src/components/editor/phone.tsx
//
// The editors on a phone. Lots of people arrive from a TikTok or Instagram
// link on their phone, and the desktop shell (rail · panel · stage · Ask ·
// timeline, 1100px at the least) doesn't fit there. Below 900px wide both
// editors (Editor.tsx, components/endcard/EndCardEditor.tsx) stack instead:
// the reel on top, a strip with play and undo under it, then tabs — Ask,
// Tools (the rail as a row of chips over the tool's panel), Timeline and
// Layer (what's selected, or a list of everything to pick from) — with the
// active one filling the rest. editor.module.css does the stacking from the
// body's data-tab; this file holds the pieces only the phone shows.
//
// Everything stays mounted whichever tab is showing, so what's typed in Ask or
// a panel is kept. useCompact() is for behaviour (which tab a selection opens,
// the timeline's touch sizes), never for the layout itself, which is CSS so
// the first paint is already right.

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { Icon, type IconName } from '@/components/ui/Icon';
import { clockTenths } from '@/lib/reel/hand';
import styles from './editor.module.css';

/** The width the editors stack at; the same as app/globals.css's compact breakpoint. */
export const COMPACT_QUERY = '(max-width: 900px)';

function compactSubscribe(fn: () => void) {
    const mq = window.matchMedia(COMPACT_QUERY);
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
}

/** True below 900px wide; false on the server and in the first render, then the real answer. */
export function useCompact(): boolean {
    return useSyncExternalStore(compactSubscribe, () => window.matchMedia(COMPACT_QUERY).matches, () => false);
}

/**
 * How much room a stage keeps round the 9:16 frame and the least height it
 * draws it at: a phone's stage is short, so it keeps less of both.
 */
export function stageRoom(): { pad: number; min: number } {
    return window.matchMedia(COMPACT_QUERY).matches ? { pad: 16, min: 120 } : { pad: 32, min: 200 };
}

/**
 * Keeps the pressed tool in view in a rail that scrolls sideways (the phone's
 * row of tools), when it's picked from somewhere else — Style from the
 * inspector, Audio from the timeline. The desktop's rail doesn't scroll sideways.
 */
export function useRevealPressed(rail: RefObject<HTMLElement | null>, key: string) {
    useEffect(() => {
        const nav = rail.current;
        const b = nav?.querySelector<HTMLElement>('[aria-pressed="true"]');
        if (!nav || !b || nav.scrollWidth <= nav.clientWidth) return;
        const n = nav.getBoundingClientRect(), r = b.getBoundingClientRect();
        if (r.left < n.left) nav.scrollBy({ left: r.left - n.left - 8 });
        else if (r.right > n.right) nav.scrollBy({ left: r.right - n.right + 8 });
    }, [rail, key]);
}

export type PhoneTab = 'ask' | 'tools' | 'timeline' | 'layer';

const TABS: { id: PhoneTab; label: string; icon: IconName }[] = [
    { id: 'ask', label: 'Ask', icon: 'sparkles' },
    { id: 'tools', label: 'Tools', icon: 'sliders' },
    { id: 'timeline', label: 'Timeline', icon: 'film' },
    { id: 'layer', label: 'Layer', icon: 'layers' },
];

/** The tab bar under the reel. `marked` puts a dot on Layer while something is selected. */
export function PhoneTabs({ tab, onTab, marked, badge }: { tab: PhoneTab; onTab: (t: PhoneTab) => void; marked: boolean; badge?: number }) {
    return (
        <nav className={styles.phoneTabs} role="tablist" aria-label="Editor panels">
            {TABS.map((t) => (
                <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={styles.phoneTab} onClick={() => onTab(t.id)} data-tour={t.id === 'tools' ? 'tools' : undefined}>
                    <span className={styles.toolIcon}>
                        <Icon name={t.icon} />
                        {t.id === 'tools' && badge ? <span className={styles.toolBadge}>{badge}</span> : null}
                        {t.id === 'layer' && marked ? <span className={styles.phoneDot} aria-label="Something is selected" /> : null}
                    </span>
                    {t.label}
                </button>
            ))}
        </nav>
    );
}

/**
 * The strip between the reel and the tabs: undo and redo, back, play and on,
 * the time. It reads the time itself (`t`), so only it re-renders as the reel
 * plays; the editors wrap it with their own clock.
 */
export function PhoneStrip({ t, total, playing, onToggle, onPrev, onNext, onUndo, onRedo, canUndo, canRedo }: {
    t: number;
    total: number;
    playing: boolean;
    onToggle: () => void;
    onPrev: () => void;
    onNext: () => void;
    onUndo: () => void;
    onRedo: () => void;
    canUndo: boolean;
    canRedo: boolean;
}) {
    return (
        <div className={styles.phoneStrip}>
            <div className="row">
                <button type="button" className="icon-btn" aria-label="Undo" onClick={onUndo} disabled={!canUndo}><Icon name="undo" /></button>
                <button type="button" className="icon-btn" aria-label="Redo" onClick={onRedo} disabled={!canRedo}><Icon name="redo" /></button>
            </div>
            <div className="row">
                <button type="button" className="icon-btn" aria-label="Back" onClick={onPrev}><Icon name="skip-back" /></button>
                <button type="button" className={`icon-btn filled round ${styles.playBtn}`} aria-label={playing ? 'Pause' : 'Play'} onClick={onToggle}><Icon name={playing ? 'pause' : 'play'} /></button>
                <button type="button" className="icon-btn" aria-label="On" onClick={onNext}><Icon name="skip-forward" /></button>
            </div>
            <span className={`num ${styles.phoneTime}`}><b>{clockTenths(t)}</b><span>/ {clockTenths(total)}</span></span>
        </div>
    );
}

export interface PhoneLayer {
    id: string;
    icon: IconName;
    name: string;
    /** A second line under the name. */
    detail?: string;
    /** On the right, in figures: when it starts. */
    meta?: string;
}

/**
 * The Layer tab with nothing selected: everything on the reel, to pick one and
 * edit it — the tap path to what's small or hidden on the stage, and to what
 * a click on the canvas reaches on a desktop.
 */
export function PhoneLayerList({ layers, empty, onPick }: { layers: PhoneLayer[]; empty: string; onPick: (id: string) => void }) {
    return (
        <div className={styles.panel}>
            <div className={styles.panelHead}>
                <span className="overline">Layers</span>
                <span className="body-s">Tap one to edit it, or tap it on the reel. Drag it on the reel to move it.</span>
            </div>
            {layers.length ? (
                <div className={styles.list}>
                    {layers.map((l) => (
                        <button key={l.id} type="button" className={`${styles.listRow} ${styles.phoneRow}`} onClick={() => onPick(l.id)}>
                            <Icon name={l.icon} />
                            <span className={`grow ${styles.phoneRowText}`}><span>{l.name}</span>{l.detail ? <span>{l.detail}</span> : null}</span>
                            {l.meta ? <span className="num text-3">{l.meta}</span> : null}
                            <Icon name="chevron-right" />
                        </button>
                    ))}
                </div>
            ) : <p className="body-s">{empty}</p>}
        </div>
    );
}

/** Over the selected layer's settings in the Layer tab: back to the list (what Escape does on a desktop). */
export function PhoneLayerBack({ label, onBack }: { label: string; onBack: () => void }) {
    return (
        <div className={styles.phoneBack}>
            <button type="button" className="btn btn-ghost btn-s" onClick={onBack}><Icon name="chevron-left" />All layers</button>
            <span className={styles.phoneBackLabel}>{label}</span>
        </div>
    );
}

/**
 * The top bar's ··· on a phone: what doesn't fit beside the title and the main
 * button. Closes on a pick, a tap outside or Escape.
 */
export function PhoneMenu({ label = 'More', children }: { label?: string; children: (close: () => void) => ReactNode }) {
    const [open, setOpen] = useState(false);
    const box = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) return;
        const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
        const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
        document.addEventListener('pointerdown', away);
        window.addEventListener('keydown', key);
        return () => { document.removeEventListener('pointerdown', away); window.removeEventListener('keydown', key); };
    }, [open]);
    return (
        <div ref={box} className={styles.phoneMenuBox}>
            <button type="button" className="icon-btn outlined" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}><Icon name="more" /></button>
            {open ? <div className={styles.phoneMenu} role="menu">{children(() => setOpen(false))}</div> : null}
        </div>
    );
}
