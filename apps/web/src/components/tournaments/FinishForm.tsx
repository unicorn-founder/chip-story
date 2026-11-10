'use client';

// src/components/tournaments/FinishForm.tsx
//
// How it ended (the phone's app/finish-event.tsx): busted, cashed or won, with
// place and payout, or a cash game's cash-out. Net and ROI update as you type.
// finishEvent decides the stored result (a cash game's follows from its
// cash-out) and logs the final 0-chip stack for a bust.

import { startTransition, useActionState, useState, type FormEvent } from 'react';
import Link from 'next/link';
import type { FormState } from '@/app/(studio)/tournaments/actions';
import type { EventResult, GameType } from '@/lib/events';
import { formatNumber, money } from '@/lib/format';
import { Icon, type IconName } from '@/components/ui/Icon';
import { Banner } from '@/components/ui/primitives';
import { guarded } from './guarded';
import styles from './forms.module.css';

const RESULTS: { key: EventResult; label: string; icon: IconName }[] = [
    { key: 'busted', label: 'Busted', icon: 'x' },
    { key: 'cashed', label: 'Cashed', icon: 'trophy' },
    { key: 'won', label: 'Won it', icon: 'sparkles' },
];

const digits = (s: string) => {
    const n = parseInt(s.replace(/[\s,.'’]/g, ''), 10);
    return Number.isSafeInteger(n) ? n : null;
};

export function FinishForm({ action, gameType, currency, buyIn, initial, placeHint, backHref }: {
    action: (prev: FormState, form: FormData) => Promise<FormState>;
    gameType: GameType;
    currency: string;
    buyIn: number | null;
    initial: { result: EventResult; place: string; field: string; payout: string };
    /** Players left at the last update: the likely finish place. */
    placeHint: number | null;
    backHref: string;
}) {
    const [state, dispatch, pending] = useActionState(guarded(action), null);
    const [result, setResult] = useState<EventResult>(initial.result);
    const [place, setPlace] = useState(initial.place);
    const [field, setField] = useState(initial.field);
    const [payout, setPayout] = useState(initial.payout);

    const cash = gameType === 'cash';
    const busted = !cash && result === 'busted';
    const payoutN = busted ? 0 : digits(payout) ?? 0;
    const net = buyIn != null ? payoutN - buyIn : null;
    const roi = buyIn ? ((payoutN - buyIn) / buyIn) * 100 : null;
    const placeN = digits(place), fieldN = digits(field);
    const top = placeN && fieldN && !busted ? (placeN / fieldN) * 100 : null;

    function submit(e: FormEvent<HTMLFormElement>) {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        startTransition(() => dispatch(form));
    }

    return (
        <form className={`card ${styles.section}`} onSubmit={submit} noValidate>
            {!cash ? (
                <>
                    <input type="hidden" name="result" value={result} />
                    <div className={styles.choices} role="radiogroup" aria-label="How it ended">
                        {RESULTS.map((r) => (
                            <button key={r.key} type="button" role="radio" aria-checked={result === r.key} className={`${styles.choice} ${styles.choiceCenter}`} onClick={() => setResult(r.key)}>
                                <Icon name={r.icon} />
                                <span className={styles.choiceTitle}>{r.label}</span>
                            </button>
                        ))}
                    </div>
                </>
            ) : null}

            {!cash && !busted ? (
                <div className="form-row">
                    <label className="field">
                        <span className="label">Finish place</span>
                        <input className="input num" name="finish_place" inputMode="numeric" autoComplete="off" placeholder={String(placeHint ?? 12)} value={place} onChange={(e) => setPlace(e.target.value)} />
                    </label>
                    <label className="field">
                        <span className="label">Field size</span>
                        <input className="input num" name="field_size" inputMode="numeric" autoComplete="off" placeholder={formatNumber(1850)} value={field} onChange={(e) => setField(e.target.value)} />
                    </label>
                </div>
            ) : (
                // The field size is saved either way, so a bust doesn't wipe it.
                <input type="hidden" name="field_size" value={field} />
            )}

            {!busted ? (
                <label className="field">
                    <span className="label">{cash ? `Cash-out (${currency})` : `Payout (${currency})`}</span>
                    <input className="input num" name="payout" inputMode="numeric" autoComplete="off" placeholder="0" value={payout} onChange={(e) => setPayout(e.target.value)} autoFocus={cash} />
                </label>
            ) : null}

            <div className={styles.summary}>
                <div className={styles.summaryNums}>
                    <div className="stack gap-4">
                        <span className="overline muted">Net result</span>
                        <span className={`num ${net == null ? 'text-3' : net > 0 ? 'positive' : net < 0 ? 'negative' : ''}`}>{net == null ? '—' : money(net, currency, true)}</span>
                    </div>
                    <div className="stack gap-4" style={{ alignItems: 'flex-end' }}>
                        <span className="overline muted">ROI</span>
                        <span className="num">{roi == null ? '—' : `${roi > 0 ? '+' : roi < 0 ? '−' : ''}${formatNumber(Math.abs(Math.round(roi)))}%`}</span>
                    </div>
                </div>
                <span className="body-s">
                    {[
                        buyIn != null ? `Buy-in ${money(buyIn, currency)}` : 'No buy-in recorded',
                        `${cash ? 'cash-out' : 'payout'} ${money(payoutN, currency)}`,
                        top != null ? `top ${top < 10 ? top.toFixed(1) : Math.round(top)}%` : null,
                    ].filter(Boolean).join(' · ')}
                </span>
            </div>

            {state?.error ? <Banner kind="error" title={state.error} /> : null}

            <div className={styles.actions}>
                <button type="submit" className="btn btn-primary" disabled={pending}>
                    {pending ? <span className="spinner" /> : <Icon name="check" />} Save result
                </button>
                <Link href={backHref} className="btn btn-ghost">Cancel</Link>
            </div>
        </form>
    );
}
