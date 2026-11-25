'use client';

// src/components/tournaments/PostFromToday.tsx
//
// A tournament's Post from today card (Figma 372:6227; phone 374:5859; states
// 375:5929): what to post from it, picked on the server by post-plan.ts, with
// how much of it is out. Hand reels open the editor; the Stack story and Stack
// update are drawn here and saved (share sheet on a phone, a download on a
// computer, press-and-hold in an in-app browser), then uploaded to the stills
// bucket for the Reels library and recorded in event_stills so the row stays
// ticked. A row ticks as soon as its image is saved, before either lands.
// With nothing to list, the capture list. Home's live card links to #post.

import { useState } from 'react';
import Link from 'next/link';
import { recordStill } from '@/app/(studio)/tournaments/actions';
import { abbreviate } from '@/lib/format';
import { Icon } from '@/components/ui/Icon';
import { Dialog, useToast } from '@/components/ui/client';
import { UploadButton } from '@/components/studio/UploadButton';
import { attempt } from './guarded';
import { OpenDialog } from './TournamentDialogs';
import { Sparkline } from './Sparkline';
import { drawStackStory } from './StackStory';
import { drawStackUpdate } from './StackUpdate';
import { saveImage, uploadStill } from './still';
import type { CaptureStep, PostPlan, PostRow } from './post-plan';
import styles from './PostFromToday.module.css';

/** To-dos shown before "Show all"; done rows shown under them. */
const TODO_MAX = 4;
const DONE_MAX = 2;

export function PostFromToday({ eventId, plan, className = '' }: { eventId: string; plan: PostPlan; className?: string }) {
    const [made, setMade] = useState<Set<string>>(new Set());
    const [busy, setBusy] = useState<string | null>(null);
    const [all, setAll] = useState(false);
    const [hold, setHold] = useState<{ url: string; label: string } | null>(null);
    const toast = useToast();

    const rows = plan.rows.map((r) => (made.has(r.key) ? { ...r, done: true } : r));
    const todo = rows.filter((r) => !r.done);
    const done = rows.filter((r) => r.done);
    const shown = all ? [...todo, ...done] : [...todo.slice(0, TODO_MAX), ...(todo.length ? done.slice(0, DONE_MAX) : [])];
    const hidden = rows.length - shown.length;

    async function make(row: Extract<PostRow, { kind: 'story' | 'update' }>) {
        const label = row.kind === 'story' ? 'Stack story' : 'Stack update';
        const kind = row.kind === 'story' ? 'stack_story' : 'stack_update';
        setBusy(row.key);
        let blob: Blob;
        try {
            blob = row.kind === 'story' ? await drawStackStory(row.story) : await drawStackUpdate(row.update);
            const saved = await saveImage(blob, row.kind === 'story' ? row.story.fileName : row.update.fileName);
            if (saved.how === 'cancelled') return;
            if (saved.how === 'hold') setHold({ url: saved.url, label });
            else toast({ kind: 'success', message: `${label} saved` });
            setMade((prev) => new Set(prev).add(row.key));
        } catch (e) {
            console.error(`[web] ${label} failed`, e);
            toast({ kind: 'error', message: `Couldn’t make the ${label.toLowerCase()}. Try again.` });
            return;
        } finally {
            setBusy(null);
        }
        // Then, behind the tick: a copy for the Reels library, and the row that keeps it ticked.
        const stillId = crypto.randomUUID();
        const path = await uploadStill(blob, eventId, stillId);
        const res = await attempt(() => recordStill(eventId, kind, row.snapshotId, stillId, path));
        if (res.error) console.warn('[web] still not recorded', res.error);
    }

    function closeHold() {
        if (hold) URL.revokeObjectURL(hold.url);
        setHold(null);
    }

    if (plan.capture) {
        return (
            <section id="post" className={`card ${styles.card} ${className}`} aria-labelledby="post-title">
                <h2 id="post-title" className="h-4">{plan.title}</h2>
                <p className={styles.lede}>{plan.captureLede}</p>
                <ul className={styles.steps}>
                    {plan.capture.map((s) => <Step key={s.key} eventId={eventId} step={s} />)}
                </ul>
            </section>
        );
    }

    const allDone = todo.length === 0;
    return (
        <section id="post" className={`card ${styles.card} ${className}`} aria-labelledby="post-title">
            <div className={styles.head}>
                <h2 id="post-title" className="h-4">{plan.title}</h2>
                <span className={`num ${styles.count}`}>{done.length} of {rows.length} posted</span>
            </div>
            <Progress done={done.length} total={rows.length} />
            {allDone ? (
                <p className={styles.lede}>
                    {rows.length === 1 ? 'It’s out.' : `All ${rows.length === 2 ? 'both' : rows.length} are out.`} Add stacks or clips and new ones show up here.
                </p>
            ) : (
                <p className={styles.lede}>Picked from your timeline. Each one opens ready to edit.</p>
            )}

            {shown.length ? (
                <ul className={styles.rows}>
                    {shown.map((r) => (
                        <li key={r.key} className={`${styles.row} ${r.done ? styles.done : ''}`}>
                            <Thumb row={r} />
                            <div className={styles.text}>
                                <span className={styles.meta}>{r.meta}</span>
                                <span className={styles.title}>{r.title}</span>
                                <span className={styles.why}>{r.why}</span>
                            </div>
                            {r.done ? (
                                <span className={styles.tick} role="img" aria-label="Done"><Icon name="check" size={16} /></span>
                            ) : r.kind === 'hand' ? (
                                <Link href={r.href} className={`btn btn-secondary btn-s ${styles.action}`}>{r.action}</Link>
                            ) : (
                                <button type="button" className={`btn btn-secondary btn-s ${styles.action}`} onClick={() => make(r)} disabled={busy !== null}>
                                    {busy === r.key ? <span className="spinner" /> : null} Make
                                </button>
                            )}
                        </li>
                    ))}
                </ul>
            ) : null}

            {hidden > 0 || (all && rows.length > TODO_MAX) ? (
                <button type="button" className={`link ${styles.more}`} onClick={() => setAll((v) => !v)} aria-expanded={all}>
                    {all ? 'Show less' : allDone ? `Show the ${rows.length} you posted` : `Show all ${rows.length}`}
                </button>
            ) : !allDone ? (
                <p className={styles.foot}>More show up as you add stacks, clips and photos.</p>
            ) : null}

            <Dialog open={hold !== null} onClose={closeHold} width={420} label={hold ? `Save the ${hold.label.toLowerCase()}` : 'Save'}>
                {hold ? (
                    <div className={styles.hold}>
                        {/* eslint-disable-next-line @next/next/no-img-element -- a blob URL drawn in this tab */}
                        <img src={hold.url} alt={hold.label} />
                        <p>Press and hold the image, then choose Save to Photos. Post it from there.</p>
                        <button type="button" className="btn btn-secondary btn-block" onClick={closeHold}>Done</button>
                    </div>
                ) : null}
            </Dialog>
        </section>
    );
}

/** Segments while there are few enough to count at a glance, one bar after that. */
function Progress({ done, total }: { done: number; total: number }) {
    if (total > 6) {
        return (
            <div className={styles.bar} role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label="Posted">
                <span style={{ width: `${(done / total) * 100}%` }} />
            </div>
        );
    }
    return (
        <div className={styles.segments} role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label="Posted">
            {Array.from({ length: total }, (_, i) => <span key={i} className={i < done ? styles.on : undefined} />)}
        </div>
    );
}

function Thumb({ row }: { row: PostRow }) {
    if (row.kind === 'story') {
        return (
            <span className={`${styles.thumb} ${styles.thumbStory}`} aria-hidden>
                <Sparkline values={row.story.values.length ? row.story.values : [0, 0]} className={styles.thumbLine} />
            </span>
        );
    }
    if (row.kind === 'update') {
        return (
            <span className={`${styles.thumb} ${row.photo ? '' : styles.thumbNight}`} aria-hidden>
                {/* eslint-disable-next-line @next/next/no-img-element -- a stack photo from Storage, shown small */}
                {row.photo ? <img src={row.photo} alt="" loading="lazy" decoding="async" /> : null}
                <span className={`num ${styles.thumbNum}`}>{abbreviate(row.stack)}</span>
            </span>
        );
    }
    return (
        <span className={`${styles.thumb} ${row.poster ? '' : styles.thumbFilm}`} aria-hidden>
            {/* eslint-disable-next-line @next/next/no-img-element -- the reel's own still */}
            {row.poster ? <img src={row.poster} alt="" loading="lazy" decoding="async" /> : <Icon name="film" />}
        </span>
    );
}

function Step({ eventId, step }: { eventId: string; step: CaptureStep }) {
    const action = step.done ? null
        : step.key === 'start' ? <Link href={`/tournaments/${eventId}/stack`} className="link">Add stack</Link>
        : step.key === 'photo' ? <OpenDialog which="count" className="link">Count</OpenDialog>
        : step.key === 'clip' ? <UploadButton className="link">Upload</UploadButton>
        : <Link href={`/tournaments/${eventId}/finish`} className="link">Finish</Link>;
    return (
        <li className={`${styles.step} ${step.done ? styles.done : ''}`}>
            <span className={`${styles.box} ${step.done ? styles.boxDone : ''}`} aria-hidden>{step.done ? <Icon name="check" size={14} /> : null}</span>
            <div className={styles.text}>
                <span className={styles.title}>{step.title}</span>
                <span className={styles.why}>{step.line}</span>
            </div>
            {action}
            <span className="sr-only">{step.done ? 'Done' : 'Not yet'}</span>
        </li>
    );
}
