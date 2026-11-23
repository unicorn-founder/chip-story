'use client';

// src/components/editor/ReplayPanel.tsx
//
// The Hand panel of a table replay (Figma "Web 2 · Editor — table replay",
// 341:565): what the player wrote, read again on demand; everything the
// replay had to assume (lib/reel/replay.ts fromTold), each one changeable in
// place; and the hand street by street as it now plays. Every change re-plays
// the hand (retold) and goes through the editor's undo like any edit.

import { useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { PlayingCard } from '@/components/ui/primitives';
import { useToast } from '@/components/ui/client';
import { face } from '@/lib/reel/hand';
import { coachTold, readTold } from '@/lib/reel/replay-client';
import { DEMO_COACH } from '@/lib/demo';
import { retold } from '@/lib/reel/replay-doc';
import { chips, coachStats, describeHand, heroIndex, normPos, villainIndex, type Assumption, type Coach, type CoachStreet, type ReplayDoc, type ToldHand } from '@/lib/reel/replay';
import editor from './editor.module.css';
import styles from './replay.module.css';

const POSITIONS = ['UTG', 'UTG+1', 'MP', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];

export function ReplayPanel({ replay, demo, onChange }: { replay: ReplayDoc; demo: boolean; onChange: (next: ReplayDoc) => void }) {
    const toast = useToast();
    const [text, setText] = useState(replay.told.text);
    const [reading, setReading] = useState(false);
    const [reply, setReply] = useState<string | null>(null);
    const [open, setOpen] = useState<string | null>(null);
    const h = replay.hand;
    const hero = h.seats[heroIndex(h)];
    const vIdx = villainIndex(h);
    const villain = vIdx >= 0 ? h.seats[vIdx] : null;
    const streets = describeHand(h);

    const tell = (fn: (t: ToldHand) => ToldHand) => { onChange(retold(replay, fn(replay.told))); setOpen(null); };

    const readAgain = async () => {
        if (demo) { toast({ kind: 'error', message: 'Demo mode doesn’t read hands. The example hand stays.' }); return; }
        setReading(true);
        try {
            const res = await readTold(text);
            onChange(retold(replay, res.told));
            setReply(res.reply || null);
        } catch (e) {
            toast({ kind: 'error', message: e instanceof Error ? e.message : 'Couldn’t read the hand.' });
        } finally {
            setReading(false);
        }
    };

    return (
        <div className={editor.panel}>
            <div className={editor.panelHead}>
                <span className="overline">Table replay</span>
                <div className="row gap-8">
                    <h2 className={`h-3 grow ${editor.panelTitle}`}>The hand</h2>
                    <span className="badge"><Icon name="sparkles" />No clip</span>
                </div>
                <span className={`num ${editor.panelSub}`}>{h.seats.length}-handed · {h.title.split('·')[0].trim().toLowerCase()} · {chips(h, h.sb)}/{chips(h, h.bb)}</span>
            </div>

            <section className={editor.section}>
                <h3 className={editor.sectionTitle}>What you told us</h3>
                <textarea className={`input ${styles.text}`} value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} aria-label="The hand, in your words" />
                <div className={styles.textRow}>
                    <span className={styles.reply}>{reply ?? 'Change it, then read it again.'}</span>
                    <button type="button" className="btn btn-secondary btn-s" disabled={reading || text.trim() === replay.told.text.trim() || text.trim().length < 12} onClick={() => void readAgain()}>
                        <Icon name="refresh" />{reading ? 'Reading…' : 'Read again'}
                    </button>
                </div>
            </section>

            <CoachSection replay={replay} demo={demo} onChange={onChange} />

            {h.assumed.length ? (
                <section className={styles.assumed} aria-label="What we assumed">
                    <div className={styles.assumedHead}><Icon name="info" />{h.assumed.length === 1 ? 'One thing wasn’t in your text' : `${h.assumed.length} things weren’t in your text`}</div>
                    {h.assumed.map((a, i) => (
                        <AssumedRow
                            key={`${a.key}-${i}`} a={a} open={open === `${a.key}-${i}`}
                            onToggle={() => setOpen(open === `${a.key}-${i}` ? null : `${a.key}-${i}`)}
                            replay={replay} tell={tell} villainName={villain?.name ?? 'Villain'}
                        />
                    ))}
                </section>
            ) : null}

            <section className={editor.section}>
                <h3 className={editor.sectionTitle}>Players</h3>
                <div className={styles.seats}>
                    {[hero, villain].filter(Boolean).map((s) => (
                        <div key={s!.pos} className={styles.seat}>
                            <div className="row gap-4">{s!.cards.map((c, k) => <PlayingCard key={k} card={c ? face(c) : '??'} />)}</div>
                            <span className={styles.seatName}>{s!.hero ? 'You' : s!.name}</span>
                            <span className={styles.seatMeta}>{s!.pos} · {chips(h, s!.stack)} · {+(s!.stack / h.bb).toFixed(1)}bb</span>
                        </div>
                    ))}
                </div>
            </section>

            <section className={editor.section}>
                <h3 className={editor.sectionTitle}>As it plays</h3>
                <div>
                    {streets.map((s) => (
                        <div key={s.street} className={styles.street}>
                            <div className={styles.streetHead}>
                                <span className={styles.streetName}>{s.street}</span>
                                <div className="row gap-4">{s.board.map((c, k) => <PlayingCard key={k} card={face(c)} />)}</div>
                            </div>
                            <div className={styles.lines}>
                                {s.lines.map((l, k) => <span key={k} className={styles.line} data-tone={/all in/.test(l) ? 'allin' : /call/.test(l) ? 'call' : /bets|raises/.test(l) ? 'bet' : undefined}>{l}</span>)}
                                {!s.lines.length ? <span className={styles.line}>No betting</span> : null}
                            </div>
                        </div>
                    ))}
                </div>
            </section>
        </div>
    );
}

/** One assumption, with a small form to change it where the told hand has a field for it. */
function AssumedRow({ a, open, onToggle, replay, tell, villainName }: {
    a: Assumption; open: boolean; onToggle: () => void; replay: ReplayDoc; tell: (fn: (t: ToldHand) => ToldHand) => void; villainName: string;
}) {
    const t = replay.told;
    const h = replay.hand;
    const editable = ['blinds', 'stacks', 'open', 'cards', 'seat', 'table'].includes(a.key);
    return (
        <div className={styles.row}>
            <div className={styles.rowTop}>
                <div className="grow stack" style={{ minWidth: 0 }}>
                    <span className={styles.rowLabel}>{a.label}</span>
                    <span className={styles.rowValue}>{a.value}</span>
                </div>
                {editable ? <button type="button" className={styles.change} onClick={onToggle}>{open ? 'Close' : a.key === 'cards' ? 'Add' : 'Change'}</button> : null}
            </div>
            {open && a.key === 'blinds' ? (
                <NumberForm
                    fields={[['SB', h.sb], ['BB', h.bb], ['Ante', h.ante]]}
                    onApply={([sb, bb, ante]) => tell((x) => ({ ...x, blinds: { sb, bb, ante } }))}
                />
            ) : null}
            {open && a.key === 'stacks' ? (
                <NumberForm
                    fields={[['You (bb)', +(h.seats[heroIndex(h)].stack / h.bb).toFixed(1)], ...t.villains.map((v) => [`${v.name || normPos(v.position) || villainName} (bb)`, +((h.seats.find((s) => s.involved && !s.hero && (s.pos === normPos(v.position) || s.name === v.name))?.stack ?? 0) / h.bb).toFixed(1)] as [string, number])]}
                    onApply={([you, ...them]) => tell((x) => ({ ...x, hero: { ...x.hero, stackBb: you }, villains: x.villains.map((v, i) => ({ ...v, stackBb: them[i] ?? v.stackBb })) }))}
                />
            ) : null}
            {open && a.key === 'open' ? (
                <NumberForm
                    fields={[['Open to (bb)', parseFloat(a.value) || 2]]}
                    onApply={([bb]) => tell((x) => {
                        const i = x.preflop.findIndex((p) => p.move === 'raise' || p.move === 'bet');
                        if (i < 0) return x;
                        return { ...x, preflop: x.preflop.map((p, k) => (k === i ? { ...p, size: { kind: 'bb', value: bb } } : p)) };
                    })}
                />
            ) : null}
            {open && a.key === 'cards' ? (
                <TextForm placeholder="AJs, or Ah Js" label={`${villainName}’s cards`} onApply={(v) => tell((x) => ({ ...x, villains: x.villains.map((vv, i) => (i === 0 ? { ...vv, cards: v || null } : vv)) }))} />
            ) : null}
            {open && a.key === 'seat' ? (
                <div className={styles.form}>
                    <label>Your seat
                        <select className="input" defaultValue={h.seats[heroIndex(h)].pos} onChange={(e) => tell((x) => ({ ...x, hero: { ...x.hero, position: e.target.value } }))}>
                            {POSITIONS.map((p) => <option key={p}>{p}</option>)}
                        </select>
                    </label>
                </div>
            ) : null}
            {open && a.key === 'table' ? (
                <div className={styles.form}>
                    <label>Players dealt in
                        <select className="input" defaultValue={String(h.seats.length)} onChange={(e) => tell((x) => ({ ...x, tableSize: Number(e.target.value) }))}>
                            {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => <option key={n} value={n}>{n === 2 ? 'Heads-up' : `${n}-handed`}</option>)}
                        </select>
                    </label>
                </div>
            ) : null}
        </div>
    );
}

function NumberForm({ fields, onApply }: { fields: [string, number][]; onApply: (values: number[]) => void }) {
    const [vals, setVals] = useState(fields.map(([, v]) => String(v)));
    const nums = vals.map((v) => Number(v.replace(/[, ]/g, '')));
    const ok = nums.every((n) => Number.isFinite(n) && n >= 0) && nums.some((n) => n > 0);
    return (
        <form className={styles.form} onSubmit={(e) => { e.preventDefault(); if (ok) onApply(nums); }}>
            {fields.map(([label], i) => (
                <label key={label}>{label}
                    <input className="input num" inputMode="decimal" value={vals[i]} onChange={(e) => setVals(vals.map((v, k) => (k === i ? e.target.value : v)))} />
                </label>
            ))}
            <button type="submit" className="btn btn-primary btn-s" disabled={!ok}>Apply</button>
        </form>
    );
}

function TextForm({ label, placeholder, onApply }: { label: string; placeholder: string; onApply: (v: string) => void }) {
    const [v, setV] = useState('');
    return (
        <form className={styles.form} onSubmit={(e) => { e.preventDefault(); onApply(v.trim()); }}>
            <label>{label}<input className="input" value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} /></label>
            <button type="submit" className="btn btn-primary btn-s" disabled={!v.trim()}>Apply</button>
        </form>
    );
}

const VERDICT_TONE: Record<CoachStreet['verdict'], string> = { good: 'positive', ok: 'positive', close: 'amber', mistake: 'negative', none: '' };

/** Review or Story, and the coach's note on each street: each one can be hidden or reworded. */
function CoachSection({ replay, demo, onChange }: { replay: ReplayDoc; demo: boolean; onChange: (next: ReplayDoc) => void }) {
    const toast = useToast();
    const [busy, setBusy] = useState(false);
    const coach = replay.coach;
    const setCoach = (c: Coach, mode: ReplayDoc['mode'] = replay.mode) => onChange({ ...replay, coach: c, mode });
    const review = async () => {
        setBusy(true);
        try {
            const c = demo ? { ...DEMO_COACH, at: new Date().toISOString() } : await coachTold(replay.told);
            setCoach(c, 'review');
        } catch (e) {
            toast({ kind: 'error', message: e instanceof Error ? e.message : 'Couldn’t review the hand.' });
        } finally {
            setBusy(false);
        }
    };
    if (!coach) {
        return (
            <section className={styles.coachEmpty}>
                <div className="row gap-8"><Icon name="sparkles" /><strong>Coach review</strong></div>
                <p>A note on every street, with your pot odds and equity worked out. The reel stops on each street to show it.</p>
                <button type="button" className="btn btn-primary btn-s" disabled={busy} onClick={() => void review()}>
                    <Icon name="sparkles" />{busy ? 'Reviewing… about 20 s' : 'Review the hand'}
                </button>
            </section>
        );
    }
    return (
        <section className={editor.section}>
            <div className={styles.textRow}>
                <h3 className={editor.sectionTitle}><Icon name="sparkles" />Coach</h3>
                <div className="seg" role="group" aria-label="Reel mode">
                    <button type="button" aria-pressed={replay.mode === 'review'} onClick={() => onChange({ ...replay, mode: 'review' })}>Review</button>
                    <button type="button" aria-pressed={replay.mode === 'story'} onClick={() => onChange({ ...replay, mode: 'story' })}>Story</button>
                </div>
            </div>
            <span className={styles.reply}>{replay.mode === 'review' ? 'The reel stops on each street you keep, and ends on the verdict.' : 'Just the action: no notes, no verdict.'}</span>
            {coach.streets.map((c, i) => (
                <div key={c.street} className={styles.note} data-off={!c.on || undefined}>
                    <div className={styles.noteHead}>
                        <span className={styles.streetName}>{c.street}</span>
                        <span className={`badge ${VERDICT_TONE[c.verdict]}`}>{c.label}</span>
                        <span className="grow" />
                        <label className={styles.show}>
                            <input type="checkbox" checked={c.on} onChange={(e) => setCoach({ ...coach, streets: coach.streets.map((x, k) => (k === i ? { ...x, on: e.target.checked } : x)) })} />
                            Show
                        </label>
                    </div>
                    <NoteText value={c.note} onCommit={(note) => setCoach({ ...coach, streets: coach.streets.map((x, k) => (k === i ? { ...x, note } : x)) })} />
                    {coachStats(c) ? <span className={styles.stats}>{coachStats(c)}</span> : null}
                </div>
            ))}
            <div className={styles.note}>
                <div className={styles.noteHead}><span className={styles.streetName}>The lesson</span></div>
                <NoteText value={coach.lesson} onCommit={(lesson) => setCoach({ ...coach, lesson })} />
            </div>
            <button type="button" className="btn btn-ghost btn-s" disabled={busy} onClick={() => void review()}><Icon name="refresh" />{busy ? 'Reviewing…' : 'Review again'}</button>
            <span className={styles.reply}>Equity is against the range the coach gives the villain, worked out exactly; it’s an estimate of their hands, not their cards.</span>
        </section>
    );
}

/** A note you can reword; the edit lands (and goes on the undo stack) when you leave the box. */
function NoteText({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
    const [v, setV] = useState(value);
    const [was, setWas] = useState(value);
    if (value !== was) { setWas(value); setV(value); }
    return <textarea className={`input ${styles.noteText}`} value={v} maxLength={240} onChange={(e) => setV(e.target.value)} onBlur={() => { if (v.trim() && v !== value) onCommit(v.trim()); }} />;
}
