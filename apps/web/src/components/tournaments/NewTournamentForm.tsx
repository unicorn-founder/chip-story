'use client';

// src/components/tournaments/NewTournamentForm.tsx
//
// New tournament, and Add a past result (?past=1). The phone's four steps
// (apps/mobile/app/add-event.tsx: game type, details, chips, review) laid out
// side by side on one desktop page: the choices on the left, the review card
// with Create on the right, updating as you type. createEvent writes the event,
// its chips set and, for "I'm playing it now", the starting stack.
//
// Submitted by hand rather than through <form action>, so a failed create
// keeps every field as typed (React resets a form after its action runs).

import { startTransition, useActionState, useState, useSyncExternalStore, type FormEvent } from 'react';
import { createEvent } from '@/app/(studio)/tournaments/actions';
import { CURRENCIES, formatNumber, money } from '@/lib/format';
import { GAME_LABEL, type GameType } from '@/lib/events';
import { Icon, type IconName } from '@/components/ui/Icon';
import { Banner } from '@/components/ui/primitives';
import { Switch } from '@/components/ui/client';
import { ChipDisc } from './ChipDisc';
import { ChipRows, filledChips, type ChipDraftRow } from './ChipRows';
import { shortDay } from './lib';
import { guarded } from './guarded';
import styles from './forms.module.css';

const GAMES: { key: GameType; icon: IconName; sub: string; placeholder: string }[] = [
    { key: 'tournament', icon: 'trophy', sub: 'Buy-in, starting stack, field size, finish place', placeholder: 'EPC Super Main Event' },
    { key: 'cash', icon: 'layers', sub: 'Buy-in and top-ups, profit per session', placeholder: 'Kings 2/5' },
    { key: 'home', icon: 'home', sub: 'Friends and small stakes — mostly for the story', placeholder: 'Friday Home Game' },
];

/** Today in the viewer's own zone, as the date input wants it. */
function localToday(): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const noSubscribe = () => () => {};

const digits = (s: string) => {
    const n = parseInt(s.replace(/[\s,.'’]/g, ''), 10);
    return Number.isSafeInteger(n) ? n : null;
};

export function NewTournamentForm({ past, defaultCurrency }: { past: boolean; defaultCurrency: string }) {
    const [state, dispatch, pending] = useActionState(guarded(createEvent), null);
    // The server renders without knowing the viewer's zone; the browser fills in its own today.
    const today = useSyncExternalStore(noSubscribe, localToday, () => '');

    const [gameType, setGameType] = useState<GameType>('tournament');
    const [name, setName] = useState('');
    const [location, setLocation] = useState('');
    const [date, setDate] = useState<string | null>(null);
    const [currency, setCurrency] = useState(CURRENCIES.includes(defaultCurrency) ? defaultCurrency : 'USD');
    const [buyIn, setBuyIn] = useState('');
    const [stack, setStack] = useState('');
    const [field, setField] = useState('');
    const [playingNow, setPlayingNow] = useState(!past);
    const [chips, setChips] = useState<ChipDraftRow[]>([]);

    const game = GAMES.find((g) => g.key === gameType)!;
    const tournament = gameType === 'tournament';
    const day = date ?? today;
    const filled = filledChips(chips);
    const buyInN = digits(buyIn), stackN = digits(stack), fieldN = digits(field);

    function submit(e: FormEvent<HTMLFormElement>) {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        startTransition(() => dispatch(form));
    }

    return (
        <form className={styles.layout} onSubmit={submit} noValidate>
            <input type="hidden" name="game_type" value={gameType} />
            <input type="hidden" name="chips" value={JSON.stringify(filled)} />
            {past ? <input type="hidden" name="past" value="1" /> : null}

            <div className="stack gap-20">
                <section className={`card ${styles.section}`}>
                    <h2 className="h-4">What are you playing?</h2>
                    <div className={styles.choices} role="radiogroup" aria-label="Game type">
                        {GAMES.map((g) => (
                            <button
                                key={g.key}
                                type="button"
                                role="radio"
                                aria-checked={gameType === g.key}
                                className={styles.choice}
                                onClick={() => setGameType(g.key)}
                            >
                                <span className="row gap-10">
                                    <span className={`tile ${gameType === g.key ? 'accent' : ''}`}><Icon name={g.icon} /></span>
                                    <span className={styles.choiceTitle}>{GAME_LABEL[g.key]}</span>
                                    <span className={styles.radio} aria-hidden />
                                </span>
                                <span className={styles.choiceSub}>{g.sub}</span>
                            </button>
                        ))}
                    </div>
                </section>

                <section className={`card ${styles.section}`}>
                    <h2 className="h-4">{tournament ? 'Tournament details' : gameType === 'cash' ? 'Cash game details' : 'Home game details'}</h2>
                    <label className="field">
                        <span className="label">Event name</span>
                        <input className="input" name="name" value={name} onChange={(e) => setName(e.target.value)} placeholder={game.placeholder} autoComplete="off" autoFocus />
                    </label>
                    <label className="field">
                        <span className="label">Location</span>
                        <input className="input" name="location" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="King’s Resort, Rozvadov" autoComplete="off" />
                    </label>
                    <div className="form-row">
                        <label className="field">
                            <span className="label">Date</span>
                            <input className="input" type="date" name="date" value={day} onChange={(e) => setDate(e.target.value)} />
                        </label>
                        <label className="field">
                            <span className="label">Currency</span>
                            <select className="input" name="currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                                {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                            </select>
                        </label>
                    </div>
                    <div className="form-row">
                        <label className="field">
                            <span className="label">Buy-in</span>
                            <input className="input num" name="buy_in" inputMode="numeric" value={buyIn} onChange={(e) => setBuyIn(e.target.value)} placeholder={formatNumber(1150)} autoComplete="off" />
                        </label>
                        <label className="field">
                            <span className="label">{gameType === 'cash' ? 'Chips bought' : 'Starting stack'}</span>
                            <input className="input num" name="starting_stack" inputMode="numeric" value={stack} onChange={(e) => setStack(e.target.value)} placeholder={formatNumber(50000)} autoComplete="off" />
                        </label>
                    </div>
                    {tournament ? (
                        <label className="field">
                            <span className="label">Field size (optional)</span>
                            <input className="input num" name="field_size" inputMode="numeric" value={field} onChange={(e) => setField(e.target.value)} placeholder={`${formatNumber(1850)} players`} autoComplete="off" />
                            <span className="hint">Lets the app show your average stack and your place in the field.</span>
                        </label>
                    ) : null}
                </section>

                <section className={`card ${styles.section}`}>
                    <div className="row gap-8">
                        <h2 className="h-4">Chips</h2>
                        <span className="badge">Optional</span>
                    </div>
                    <p className="body-s">The values and colours in play. Counting a stack photo needs them; you can also add them later from the tournament.</p>
                    <ChipRows rows={chips} onChange={setChips} listId="new-chip-colours" />
                </section>
            </div>

            <aside className={`card ${styles.side}`} aria-label="Review">
                <div className="stack gap-10">
                    <span className="overline muted">Looks right?</span>
                    <div><span className="badge">{GAME_LABEL[gameType]}</span></div>
                    <div className={`h-3 ${name.trim() ? '' : 'text-3'}`}>{name.trim() || <><span className="hide-compact">Name it on the left</span><span className="only-compact">Name it above</span></>}</div>
                    <span className={styles.info}>{[location.trim(), day ? shortDay(day) : null].filter(Boolean).join(' · ') || 'Where and when'}</span>
                </div>

                <div className={styles.miniTiles}>
                    <div><span className="num">{buyInN != null ? money(buyInN, currency) : '—'}</span><span>Buy-in</span></div>
                    <div><span className="num">{stackN != null ? formatNumber(stackN) : '—'}</span><span>{gameType === 'cash' ? 'Chips' : 'Stack'}</span></div>
                    {tournament ? <div><span className="num">{fieldN != null ? formatNumber(fieldN) : '—'}</span><span>Field</span></div> : null}
                </div>

                <div className="row gap-8">
                    {filled.length > 0 ? (
                        <>
                            <span className={styles.discs}>{filled.slice(0, 8).map((c, i) => <ChipDisc key={i} colorName={c.colorName} size={22} />)}</span>
                            <span className="body-s" style={{ color: 'var(--text-2)' }}>{filled.length} chip{filled.length === 1 ? '' : 's'}</span>
                        </>
                    ) : (
                        <span className="body-s">No chips yet — add them from the tournament later.</span>
                    )}
                </div>

                {!past ? (
                    <div className={styles.toggleRow}>
                        <div className="grow stack gap-4">
                            <span className={styles.toggleTitle}>I’m playing it now</span>
                            <span className="body-s">{stackN ? 'Logs your starting stack, so the chart starts there' : 'Needs your starting stack, to start the chart'}</span>
                        </div>
                        <Switch checked={playingNow} onChange={setPlayingNow} label="I’m playing it now" name="playing_now" />
                    </div>
                ) : (
                    <p className="body-s">Next you’ll add how it ended: your finish and payout.</p>
                )}

                {state?.error ? <Banner kind="error" title={state.error} /> : null}

                <button type="submit" className="btn btn-primary btn-l btn-block" disabled={pending}>
                    {pending ? <span className="spinner" /> : null}
                    {past ? 'Continue to the result' : 'Create tournament'}
                </button>
            </aside>
        </form>
    );
}
