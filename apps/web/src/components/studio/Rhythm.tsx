'use client';

// src/components/studio/Rhythm.tsx
//
// The Studio home's posting rhythm (Figma 224:26 "Last 7 days", counting
// posts since 380:6013): posts made on each of the last seven days, and a
// streak of weeks with three or more. A post is a reel exported (its
// exportedAt) or a Stack story or Stack update saved (event_stills) — the
// things we know for sure; a reel posted by hand from a download leaves no
// trace here.
//
// Days are the viewer's. The server renders them in UTC and the browser
// redraws them in its own time zone once it hydrates.

import { useSyncExternalStore } from 'react';
import { Icon } from '@/components/ui/Icon';
import styles from './Home.module.css';

/** Posts a week needs to count toward the streak. */
const WEEKLY = 3;

export interface Post { at: string; kind: 'reel' | 'stack_story' | 'stack_update' }

const NOUN: Record<Post['kind'], [string, string]> = { reel: ['reel', 'reels'], stack_story: ['stack story', 'stack stories'], stack_update: ['stack update', 'stack updates'] };

/** "4 reels and a stack update", "2 reels, a stack story and 3 stack updates". */
function breakdown(posts: Post[]): string {
    const parts = (['reel', 'stack_story', 'stack_update'] as const).flatMap((k) => {
        const n = posts.filter((p) => p.kind === k).length;
        return n ? [n === 1 ? `a ${NOUN[k][0]}` : `${n} ${NOUN[k][1]}`] : [];
    });
    if (parts.length < 2) return '';
    return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}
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

export function Rhythm({ posts }: { posts: Post[] }) {
    const stamp = useSyncExternalStore(everyMinute, localToday, utcToday);
    const { day, weekday } = calendar(stamp);
    const times = posts.map((p) => new Date(p.at).getTime());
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

    const week7 = posts.filter((_, i) => times[i] >= day(-6) && times[i] < day(1));
    const split = breakdown(week7);
    const title = total > 0 ? `${total} post${total === 1 ? '' : 's'}` : times.length ? 'Nothing posted this week' : 'No posts yet';
    const streakNote = !times.length
        ? `Post ${WEEKLY} times in a week and your streak starts here.`
        : toGo === 0
            ? 'This week counts toward your streak. Keep going.'
            : `Post ${toGo === 1 ? 'one' : toGo} more by Sunday to ${streak > 0 ? 'keep the streak going' : 'start a streak'}.`;
    const note = split ? `${split[0].toUpperCase()}${split.slice(1)}. ${streakNote}` : streakNote;

    return (
        <section className={`card ${styles.rhythm}`} aria-label="Posting rhythm">
            <span className="overline muted">Last 7 days</span>
            <div className="row gap-10" style={{ flexWrap: 'wrap' }}>
                <h2 className="h-2" style={{ fontSize: 24, lineHeight: '30px' }}>{title}</h2>
                {streak > 0 ? <span className="badge amber"><Icon name="zap" /> {streak}-week streak</span> : null}
            </div>
            <div className={styles.bars} role="img" aria-label={days.map((x) => `${x.count}`).join(', ') + ' posts, oldest to newest'}>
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
