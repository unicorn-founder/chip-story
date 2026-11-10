'use client';

// src/components/tournaments/StackForm.tsx
//
// Log a stack, or edit a saved one (the phone's app/type-stack.tsx). Big blind
// and players left come prefilled from the last update, so most of the time
// it's the number and Save. Shows the stack in big blinds and against the last
// one as you type. Edit adds Delete, behind a confirm.

import { startTransition, useActionState, useState, useTransition, type FormEvent } from 'react';
import Link from 'next/link';
import type { FormState } from '@/app/(studio)/tournaments/actions';
import { formatNumber, inBlinds } from '@/lib/format';
import { Icon } from '@/components/ui/Icon';
import { Banner } from '@/components/ui/primitives';
import { Dialog, useToast } from '@/components/ui/client';
import { attempt, guarded } from './guarded';
import styles from './forms.module.css';

export interface StackDefaults {
    total: string;
    bigBlind: string;
    playersRemaining: string;
    totalPlayers: string;
    notes: string;
}

const digits = (s: string) => {
    const n = parseInt(s.replace(/[\s,.'’]/g, ''), 10);
    return Number.isSafeInteger(n) ? n : null;
};

export function StackForm({ action, remove, defaults, lastTotal, tournament, backHref }: {
    action: (prev: FormState, form: FormData) => Promise<FormState>;
    /** Set when editing: deletes this stack. */
    remove: (() => Promise<void>) | null;
    defaults: StackDefaults;
    /** The stack before this one, for "▲ 3,400 vs last". */
    lastTotal: number | null;
    tournament: boolean;
    backHref: string;
}) {
    const [state, dispatch, pending] = useActionState(guarded(action), null);
    const [total, setTotal] = useState(defaults.total);
    const [bb, setBb] = useState(defaults.bigBlind);
    const [left, setLeft] = useState(defaults.playersRemaining);
    const [field, setField] = useState(defaults.totalPlayers);
    const [notes, setNotes] = useState(defaults.notes);
    const [confirming, setConfirming] = useState(false);
    const [deleting, startDelete] = useTransition();
    const toast = useToast();

    const totalN = digits(total), bbN = digits(bb);
    const delta = totalN != null && lastTotal != null ? totalN - lastTotal : null;

    function submit(e: FormEvent<HTMLFormElement>) {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        startTransition(() => dispatch(form));
    }

    function confirmDelete() {
        if (!remove) return;
        startDelete(async () => {
            const res = await attempt(async () => { await remove(); return { error: null }; });
            if (res.error) {
                setConfirming(false);
                toast({ kind: 'error', message: 'Couldn’t delete the stack. Try again.' });
            }
        });
    }

    return (
        <form className={`card ${styles.section}`} onSubmit={submit} noValidate>
            <input type="hidden" name="back" value={backHref} />
            <label className="field">
                <span className="label">Stack</span>
                <input
                    className={`input num ${styles.bigInput}`}
                    name="total"
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="0"
                    value={total}
                    onChange={(e) => setTotal(e.target.value)}
                    aria-invalid={!!state?.error && totalN == null}
                    autoFocus
                />
            </label>
            <div className={styles.readout} aria-live="polite">
                {totalN != null && bbN ? <span className="badge" style={{ background: 'var(--raised)', color: 'var(--text-2)' }}>{inBlinds(totalN, bbN)} BB</span> : null}
                {delta != null && delta !== 0 ? (
                    <span className={`badge ${delta > 0 ? 'positive' : 'negative'}`}>{delta > 0 ? '▲' : '▼'} {formatNumber(Math.abs(delta))} vs last</span>
                ) : null}
            </div>

            <div className="form-row">
                <label className="field">
                    <span className="label">Big blind</span>
                    <input className="input num" name="big_blind" inputMode="numeric" autoComplete="off" placeholder="—" value={bb} onChange={(e) => setBb(e.target.value)} />
                </label>
                {tournament ? (
                    <div className="field">
                        <span className="label" id="players-label">Players left</span>
                        <div className={styles.outOf} role="group" aria-labelledby="players-label">
                            <input className="input num" name="players_remaining" inputMode="numeric" autoComplete="off" placeholder="—" aria-label="Players left" value={left} onChange={(e) => setLeft(e.target.value)} />
                            <span>of</span>
                            <input className="input num" name="total_players" inputMode="numeric" autoComplete="off" placeholder="total" aria-label="Players in total" value={field} onChange={(e) => setField(e.target.value)} />
                        </div>
                    </div>
                ) : <div />}
            </div>

            <label className="field">
                <span className="label">Note</span>
                <textarea className="input" name="notes" rows={3} placeholder="Add a note — “doubled AK vs QQ”" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </label>

            {state?.error ? <Banner kind="error" title={state.error} /> : null}

            <div className={styles.actions}>
                <button type="submit" className="btn btn-primary" disabled={pending}>
                    {pending ? <span className="spinner" /> : <Icon name="check" />}
                    {remove ? 'Save changes' : 'Save stack'}
                </button>
                <Link href={backHref} className="btn btn-ghost">Cancel</Link>
                <div className="grow" />
                {remove ? (
                    <button type="button" className="btn btn-danger" onClick={() => setConfirming(true)}><Icon name="trash" /> Delete this stack</button>
                ) : null}
            </div>

            <Dialog open={confirming} onClose={() => setConfirming(false)} width={420} label="Delete this stack?">
                <div className="dialog-head"><h2 className="h-3 grow">Delete this stack?</h2></div>
                <p className="body-s" style={{ padding: '0 24px 20px', color: 'var(--text-2)', fontSize: 14 }}>It disappears from the tournament and its chart.</p>
                <div className="dialog-foot">
                    <div className="grow" />
                    <button type="button" className="btn btn-ghost" onClick={() => setConfirming(false)}>Keep it</button>
                    <button type="button" className="btn btn-danger" onClick={confirmDelete} disabled={deleting}>
                        {deleting ? <span className="spinner" /> : null} Delete
                    </button>
                </div>
            </Dialog>
        </form>
    );
}
