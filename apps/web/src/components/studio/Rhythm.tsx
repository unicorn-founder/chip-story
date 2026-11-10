'use client';

// src/components/studio/Rhythm.tsx
//
// The Studio home's posting rhythm (Figma 224:26 "Last 7 days"): reels
// exported on each of the last seven days, and a streak of weeks with three
// or more. Counted from each reel's exportedAt — the only thing we know for
// sure; a reel posted by hand from a download leaves no trace here.
//
// Days are the viewer's. The server renders them in UTC and the browser
// redraws them in its own time zone once it hydrates.

import { useSyncExternalStore } from 'react';
import { Icon } from '@/components/ui/Icon';
import styles from './Home.module.css';

/** Exports a week needs to count toward the streak. */
const WEEKLY = 3;
const LETTER = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

const everyMinute = (onChange: () => void) => {
    const t = setInterval(onChange, 60_000);
    return () => clearInterval(t);
};
const ymd = (y: number, m: number, d: number) => `${y}-${m}-${d}`;
const localToday = () => { const d = new Date(); return `L:${ymd(d.getFullYear(), d.getMonth(), d.getDate())}`; };
const utcToday = () => { const d = new Date(); return `U:${ymd(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())}`; };

function calendar(stamp: string) {
    const local = stamp.startsWith('L:');
    const [y, m, d] = stamp.slice(2).split('-').map(Number);
    /** Midnight `offset` days from today, in ms. */
    const day = (offset: number) => (local ? new Date(y, m, d + offset).getTime() : Date.UTC(y, m, d + offset));
    const weekday = (t: number) => (local ? new Date(t).getDay() : new Date(t).getUTCDay());
    return { day, weekday };
}

export function Rhythm({ exports }: { exports: string[] }) {
    const stamp = useSyncExternalStore(everyMinute, localToday, utcToday);
    const { day, weekday } = calendar(stamp);
    const times = exports.map((iso) => new Date(iso).getTime());
    const between = (from: number, to: number) => times.filter((t) => t >= from && t < to).length;

    const days = Array.from({ length: 7 }, (_, i) => {
        const offset = i - 6;
        const start = day(offset);
        return { key: start, count: between(start, day(offset + 1)), letter: LETTER[weekday(start)], today: offset === 0 };
    });
    const total = days.reduce((s, x) => s + x.count, 0);
    const top = Math.max(1, ...days.map((x) => x.count));

    // Weeks run Monday to Sunday, so "by Sunday" means this week.
    const sinceMonday = (weekday(day(0)) + 6) % 7;
    const week = (n: number) => between(day(-sinceMonday - 7 * n), day(-sinceMonday - 7 * n + 7));
    const thisWeek = week(0);
    let streak = thisWeek >= WEEKLY ? 1 : 0;
    for (let n = 1; week(n) >= WEEKLY; n++) streak++;
    const toGo = Math.max(0, WEEKLY - thisWeek);

    const title = total > 0 ? `${total} reel${total === 1 ? '' : 's'} exported` : times.length ? 'Nothing exported this week' : 'No reels yet';
    const note = !times.length
        ? `Export ${WEEKLY} reels in a week and your streak starts here.`
        : toGo === 0
            ? 'This week counts toward your streak. Keep going.'
            : `Export ${toGo} more by Sunday to ${streak > 0 ? 'keep the streak going' : 'start a streak'}.`;

    return (
        <section className={`card ${styles.rhythm}`} aria-label="Posting rhythm">
            <span className="overline muted">Last 7 days</span>
            <div className="row gap-10" style={{ flexWrap: 'wrap' }}>
                <h2 className="h-2" style={{ fontSize: 24, lineHeight: '30px' }}>{title}</h2>
                {streak > 0 ? <span className="badge amber"><Icon name="zap" /> {streak}-week streak</span> : null}
            </div>
            <div className={styles.bars} role="img" aria-label={days.map((x) => `${x.count}`).join(', ') + ' reels exported, oldest to newest'}>
                {days.map((x) => (
                    <div key={x.key} className={styles.barCol}>
                        <div className={styles.barSlot}>
                            <span className={styles.barFill} data-empty={x.count === 0 || undefined} style={x.count ? { height: `${(x.count / top) * 100}%` } : undefined} />
                        </div>
                        <span className={styles.barDay} data-today={x.today || undefined}>{x.letter}</span>
                    </div>
                ))}
            </div>
            <p className="body-s" style={{ color: 'var(--text-2)', fontSize: 14, lineHeight: '20px' }}>{note}</p>
        </section>
    );
}
