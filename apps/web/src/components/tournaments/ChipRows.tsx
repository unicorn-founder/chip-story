'use client';

// src/components/tournaments/ChipRows.tsx
//
// Typing in a chips set: one row per chip, its value and its colour, with a
// live chip swatch. Used by New tournament and the event's Edit chips dialog.
// The colour field suggests the names the phone uses (the count pipeline
// matches colour names in English) but takes any name, like the phone's typed
// chips do.

import { Icon } from '@/components/ui/Icon';
import { ChipDisc } from './ChipDisc';
import { CHIP_COLORS } from './lib';
import styles from './forms.module.css';

export interface ChipDraftRow {
    key: string;
    value: string;
    colorName: string;
}

let seq = 0;
export const blankChip = (): ChipDraftRow => ({ key: `chip-${++seq}`, value: '', colorName: '' });

/** "25,000", "25000", "25k" → 25000; anything else → null. */
export function parseChipValue(text: string): number | null {
    const m = text.trim().match(/^([\d,.\s']+)\s*([kKmM]?)$/);
    if (!m) return null;
    const base = Number(m[1].replace(/[,\s']/g, ''));
    const n = Math.round(base * (m[2] ? (m[2].toLowerCase() === 'k' ? 1_000 : 1_000_000) : 1));
    return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** The rows worth saving: a value, and the colour as typed (trimmed). */
export function filledChips(rows: ChipDraftRow[]): { value: number; colorName: string }[] {
    return rows.flatMap((r) => {
        const value = parseChipValue(r.value);
        return value ? [{ value, colorName: r.colorName.trim() }] : [];
    });
}

const SUGGESTED = Object.keys(CHIP_COLORS).filter((k) => k !== 'Grey');

export function ChipRows({ rows, onChange, listId, addLabel = 'Add a chip' }: {
    rows: ChipDraftRow[];
    onChange: (rows: ChipDraftRow[]) => void;
    /** Unique per page: the colour suggestions' datalist id. */
    listId: string;
    addLabel?: string;
}) {
    const patch = (key: string, p: Partial<ChipDraftRow>) => onChange(rows.map((r) => (r.key === key ? { ...r, ...p } : r)));
    return (
        <div className="stack gap-10">
            {rows.length > 0 ? (
                <div className={styles.chipHead} aria-hidden>
                    <span />
                    <span className="overline muted">Value</span>
                    <span className="overline muted">Colour</span>
                    <span />
                </div>
            ) : null}
            {rows.map((r) => {
                const bad = r.value.trim() !== '' && parseChipValue(r.value) == null;
                return (
                    <div key={r.key} className={styles.chipRow}>
                        <ChipDisc colorName={r.colorName} size={30} />
                        <input
                            className="input num"
                            inputMode="numeric"
                            placeholder="1,000"
                            aria-label="Chip value"
                            aria-invalid={bad || undefined}
                            value={r.value}
                            onChange={(e) => patch(r.key, { value: e.target.value })}
                        />
                        <input
                            className="input"
                            list={listId}
                            placeholder="Green"
                            aria-label="Chip colour"
                            value={r.colorName}
                            onChange={(e) => patch(r.key, { colorName: e.target.value })}
                        />
                        <button type="button" className="icon-btn" aria-label="Remove chip" onClick={() => onChange(rows.filter((x) => x.key !== r.key))}>
                            <Icon name="trash" />
                        </button>
                    </div>
                );
            })}
            <datalist id={listId}>
                {SUGGESTED.map((k) => <option key={k} value={k} />)}
            </datalist>
            <div>
                <button type="button" className="btn btn-secondary btn-s" onClick={() => onChange([...rows, blankChip()])}>
                    <Icon name="plus" /> {addLabel}
                </button>
            </div>
        </div>
    );
}
