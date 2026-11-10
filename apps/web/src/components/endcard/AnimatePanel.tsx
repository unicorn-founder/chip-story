'use client';

// src/components/endcard/AnimatePanel.tsx
//
// The Animate tool (Figma 275:5215): a row per part of the card (Web/Element
// row, 267:5144) — the background, the avatar, the handle, the button, the
// line and each added text or picture — with how it comes in and how it loops.
// Pick one to set it in the inspector; "Animate everything in one go" staggers
// the card's parts in reading order (lib/reel/end-card.ts staggered()).

import { Icon } from '@/components/ui/Icon';
import { ANIM_NAME, BG_MOVE_NAME, BG_FX_NAME, staggered, type Anim, type CardElement } from '@/lib/reel/end-card';
import { Head } from './controls';
import { extraLabel, type CardState, type Selection } from './model';
import editor from '@/components/editor/editor.module.css';
import styles from './endcard.module.css';

export function AnimatePanel({ state, parts, names, selected, onSelect, onEdit }: {
    state: CardState;
    parts: CardElement[];
    names: Record<CardElement, string>;
    selected: Selection;
    onSelect: (s: Selection) => void;
    onEdit: (fn: (s: CardState) => CardState) => void;
}) {
    const d = state.design;
    const bgPill = d.bg.move !== 'none' ? BG_MOVE_NAME[d.bg.move] : d.bg.fx.length ? BG_FX_NAME[d.bg.fx[0]] : 'Still';
    const row = (key: Selection, name: string, pills: string[]) => (
        <button key={key} type="button" className={styles.elementRow} aria-pressed={selected === key} onClick={() => onSelect(key)}>
            <span className="grow">{name}</span>
            {pills.map((p) => <span key={p} className={styles.elementPill}>{p}</span>)}
        </button>
    );
    const pills = (a: Anim) => [ANIM_NAME[a.in], ...(a.loop !== 'none' ? [ANIM_NAME[a.loop]] : [])];

    return (
        <div className={editor.panel}>
            <Head overline="Animate" title="How each part moves" sub="Pick a part to set how it comes in, goes and loops. The timeline shows when." />
            <div className={styles.elementList}>
                {row('bg', 'Background', [bgPill])}
                {parts.map((el) => row(el, names[el], pills(d.anims[el])))}
                {d.extras.map((x) => row(`extra:${x.id}`, extraLabel(x), pills(x.anim)))}
            </div>
            <button type="button" className={`btn btn-secondary ${styles.everything}`} onClick={() => onEdit((s) => ({ ...s, design: staggered(s.design) }))}>
                <Icon name="wand" />Animate everything in one go
            </button>
            <span className={styles.panelSub}>Staggers them 0.15 s apart in reading order: avatar, handle, button, line. Each stays its own layer.</span>
        </div>
    );
}
