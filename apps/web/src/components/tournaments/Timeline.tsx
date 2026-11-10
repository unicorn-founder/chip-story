'use client';

// src/components/tournaments/Timeline.tsx
//
// A tournament's timeline (Figma 254:4646 → Timeline): every stack, hand reel,
// photo and note, newest first, with filter pills and a box to add a note
// (event_moments, kind 'note', as the phone's + sheet adds them). The page
// builds the items; this filters them and posts notes.

import { useState, useTransition, type FormEvent } from 'react';
import Link from 'next/link';
import { addNote } from '@/app/(studio)/tournaments/actions';
import { Icon, type IconName } from '@/components/ui/Icon';
import { useToast } from '@/components/ui/client';
import { LocalTime } from '@/components/LocalTime';
import { attempt } from './guarded';
import styles from './Timeline.module.css';

export interface TimelineItem {
    id: string;
    kind: 'stack' | 'reel' | 'photo' | 'note';
    at: string;
    /** "BB 2,000": the blind in force then. */
    blind: string | null;
    title: string;
    detail: string;
    image: string | null;
    href: string | null;
}

type Filter = 'all' | 'stack' | 'reel' | 'photo' | 'note';

const FILTERS: { key: Filter; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'stack', label: 'Stacks' },
    { key: 'reel', label: 'Reels' },
    { key: 'photo', label: 'Photos' },
    { key: 'note', label: 'Notes' },
];

const ICON: Record<TimelineItem['kind'], { name: IconName; tile: string }> = {
    stack: { name: 'chart-line', tile: 'tile accent' },
    reel: { name: 'film', tile: 'tile solid' },
    photo: { name: 'image', tile: 'tile' },
    note: { name: 'type', tile: 'tile' },
};

// A scanned stack is a photo too.
const matches = (f: Filter, i: TimelineItem) => f === 'all' || i.kind === f || (f === 'photo' && i.kind === 'stack' && !!i.image);

export function Timeline({ eventId, items, multiDay }: { eventId: string; items: TimelineItem[]; multiDay: boolean }) {
    const [filter, setFilter] = useState<Filter>('all');
    const [note, setNote] = useState('');
    const [saving, startSaving] = useTransition();
    const toast = useToast();
    const shown = items.filter((i) => matches(filter, i));

    function add(e: FormEvent) {
        e.preventDefault();
        const body = note.trim();
        if (!body) return;
        startSaving(async () => {
            const res = await attempt(() => addNote(eventId, body));
            if (res.error) toast({ kind: 'error', message: res.error });
            else {
                setNote('');
                setFilter((f) => (f === 'all' || f === 'note' ? f : 'all'));
                toast({ kind: 'success', message: 'Note added' });
            }
        });
    }

    return (
        <section className={`card ${styles.card}`} aria-label="Timeline">
            <div className={styles.head}>
                <h2 className="h-2 grow">Timeline</h2>
                <div className="row gap-6" role="group" aria-label="Show">
                    {FILTERS.map((f) => (
                        <button key={f.key} type="button" className={`pill ${styles.pill}`} aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
                            {f.label}
                        </button>
                    ))}
                </div>
            </div>

            <form className={styles.add} onSubmit={add}>
                <span className="tile"><Icon name="type" /></span>
                <input
                    className="input"
                    placeholder="Add a note — “moved tables, two pros on my left”"
                    aria-label="Add a note"
                    value={note}
                    maxLength={2000}
                    onChange={(e) => setNote(e.target.value)}
                />
                <button type="submit" className="btn btn-secondary btn-s" disabled={saving || !note.trim()}>
                    {saving ? <span className="spinner" /> : null} Add note
                </button>
            </form>

            {shown.length === 0 ? (
                <p className={styles.none}>{items.length === 0 ? 'Nothing yet. Stacks, reels and notes from this tournament line up here.' : 'Nothing of that kind yet.'}</p>
            ) : (
                <ol className={styles.list}>
                    {shown.map((i) => (
                        <li key={`${i.kind}-${i.id}`} className={styles.item}>
                            <div className={styles.when}>
                                <span className="num"><LocalTime iso={i.at} format={multiDay ? 'dateTime' : 'time'} /></span>
                                {i.blind ? <span>{i.blind}</span> : null}
                            </div>
                            <span className={ICON[i.kind].tile}><Icon name={ICON[i.kind].name} /></span>
                            <div className={styles.what}>
                                {i.href ? (
                                    <Link href={i.href} className={styles.title} {...(i.kind === 'photo' ? { target: '_blank', rel: 'noreferrer' } : {})}>{i.title}</Link>
                                ) : (
                                    <span className={styles.title}>{i.title}</span>
                                )}
                                <span className={styles.detail}>{i.detail}</span>
                            </div>
                            {i.image ? (
                                // eslint-disable-next-line @next/next/no-img-element -- public Storage photos of any size
                                <img src={i.image} alt="" className={styles.thumb} loading="lazy" />
                            ) : i.kind === 'reel' ? (
                                <span className={styles.clip} aria-hidden><Icon name="play" /></span>
                            ) : null}
                        </li>
                    ))}
                </ol>
            )}
        </section>
    );
}
