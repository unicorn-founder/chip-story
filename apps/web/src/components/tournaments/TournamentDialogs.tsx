'use client';

// src/components/tournaments/TournamentDialogs.tsx
//
// The tournament page's two dialogs and the buttons that open them from
// anywhere on the page: Count a stack photo (the phone's chip-processing →
// chip-detail flow, opened automatically by ?count=1 from Snap stack) and
// Edit chips. One provider holds both, so the count dialog can send someone
// who has no chips set to Edit chips.

import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { saveChips } from '@/app/(studio)/tournaments/actions';
import { formatNumber } from '@/lib/format';
import { Icon } from '@/components/ui/Icon';
import { Banner } from '@/components/ui/primitives';
import { Dialog, useToast } from '@/components/ui/client';
import { ChipDisc } from './ChipDisc';
import { ChipRows, filledChips, type ChipDraftRow } from './ChipRows';
import { CountFlow, type LastStack } from './CountFlow';
import { attempt } from './guarded';
import type { EventChip } from './lib';
import styles from './dialogs.module.css';

type Which = 'count' | 'chips';
const OpenContext = createContext<(which: Which) => void>(() => {});

export function TournamentDialogs({ eventId, chips, last, tournament, autoCount, children }: {
    eventId: string;
    chips: EventChip[];
    last: LastStack;
    tournament: boolean;
    /** ?count=1: open the count dialog straight away (Snap stack on Tournaments). */
    autoCount: boolean;
    children: ReactNode;
}) {
    const [open, setOpen] = useState<Which | null>(autoCount ? 'count' : null);
    const router = useRouter();
    const pathname = usePathname();

    const close = useCallback(() => {
        setOpen(null);
        // Drop ?count=1 so a reload doesn't open it again.
        if (autoCount) router.replace(pathname, { scroll: false });
    }, [autoCount, pathname, router]);

    return (
        <OpenContext.Provider value={setOpen}>
            {children}
            <Dialog open={open === 'count'} onClose={close} width={900} label="Count a stack photo">
                <CountFlow eventId={eventId} chips={chips} last={last} tournament={tournament} onClose={close} onEditChips={() => setOpen('chips')} />
            </Dialog>
            <Dialog open={open === 'chips'} onClose={close} width={560} label="Edit chips">
                <ChipsEditor eventId={eventId} chips={chips} onClose={close} />
            </Dialog>
        </OpenContext.Provider>
    );
}

/** A button anywhere under TournamentDialogs that opens one of them. */
export function OpenDialog({ which, className, children }: { which: Which; className: string; children: ReactNode }) {
    const open = useContext(OpenContext);
    return <button type="button" className={className} onClick={() => open(which)}>{children}</button>;
}

/** Edit chips: the chips in play, each removable, and new ones to add. */
function ChipsEditor({ eventId, chips, onClose }: { eventId: string; chips: EventChip[]; onClose: () => void }) {
    const [removed, setRemoved] = useState<Set<string>>(new Set());
    const [rows, setRows] = useState<ChipDraftRow[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const toast = useToast();
    const adding = filledChips(rows);
    const changed = removed.size > 0 || adding.length > 0;

    const toggle = (id: string) => setRemoved((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
    });

    async function save() {
        setSaving(true);
        setError(null);
        const res = await attempt(() => saveChips(eventId, { add: adding, remove: [...removed] }));
        setSaving(false);
        if (res.error) {
            setError(res.error);
            return;
        }
        toast({ kind: 'success', message: 'Chips saved' });
        onClose();
    }

    return (
        <>
            <div className="dialog-head">
                <div className="grow stack gap-4">
                    <h2 className="h-3">Chips in play</h2>
                    <p className="body-s">Counting reads your stack photos against these. A new colour in play? Add it here.</p>
                </div>
                <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
            </div>
            <div className={styles.body}>
                {chips.length > 0 ? (
                    <ul className={styles.chipList}>
                        {chips.map((c) => {
                            const gone = removed.has(c.id);
                            return (
                                <li key={c.id} className={gone ? styles.gone : undefined}>
                                    <ChipDisc color={c.color} colorName={c.color_name} size={28} />
                                    <span className="num">{formatNumber(c.value)}</span>
                                    <span className="text-3 grow">{c.color_name ?? 'No colour'}</span>
                                    <button type="button" className={gone ? 'link' : 'icon-btn'} aria-label={gone ? undefined : `Remove the ${formatNumber(c.value)} chip`} onClick={() => toggle(c.id)}>
                                        {gone ? 'Undo' : <Icon name="trash" />}
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                ) : (
                    <p className="body-s">No chips yet. Add each value in play and its colour.</p>
                )}
                <ChipRows rows={rows} onChange={setRows} listId="edit-chip-colours" addLabel={chips.length ? 'Add a chip' : 'Add the first chip'} />
                {error ? <Banner kind="error" title={error} /> : null}
            </div>
            <div className="dialog-foot">
                <span className="body-s grow">{removed.size ? `${removed.size} to remove` : ''}{removed.size && adding.length ? ' · ' : ''}{adding.length ? `${adding.length} to add` : ''}</span>
                <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
                <button type="button" className="btn btn-primary" onClick={save} disabled={!changed || saving}>
                    {saving ? <span className="spinner" /> : null} Save chips
                </button>
            </div>
        </>
    );
}
