// src/app/(studio)/templates/page.tsx
//
// Templates (Figma "Web · Templates", 255:4756), behind the `templates` flag
// (./layout.tsx). A static gallery of the formats the Studio can make today:
// hand reels start from a clip, so "Use template" opens the uploader and keeps
// the template's hook for that clip's first draft; the stack formats live on a
// tournament. The tournament recaps need the montage renderer and only show
// with the `tournamentRecaps` flag. Saved and described templates have no
// backend yet, so they aren't offered.

import Link from 'next/link';
import { isEnabled } from '@/lib/flags';
import { listEvents } from '@/lib/data/events';
import { pickLiveEvent } from '@/lib/events';
import type { TemplateHook } from '@/lib/reel/read-pipeline';
import { UploadButton } from '@/components/studio/UploadButton';
import styles from '@/components/studio/Templates.module.css';

export const metadata = { title: 'Templates' };

type Kind = 'hand' | 'tournament' | 'stacks';

interface Template {
    id: string;
    kind: Kind;
    name: string;
    detail: string;
    /** The line on the preview: the template's hook, or what it shows. */
    preview: string;
    badge?: 'Popular' | 'New';
    /** Hand reels: the hook the first draft opens with. */
    hook?: TemplateHook;
    /** Tournament formats: where on the tournament it's made. */
    on?: 'event' | 'count';
    look?: 'felt' | 'night' | 'green';
    recapsOnly?: boolean;
}

const TEMPLATES: Template[] = [
    { id: 'runout', kind: 'hand', name: 'Runout reel', badge: 'Popular', detail: 'Hook, then every street', preview: 'And then the river…', hook: { prefer: '… and then the' } },
    { id: 'hook-first', kind: 'hand', name: 'Hook first', detail: 'A question, then the hand', preview: 'Would you call here?', hook: { hook: 'Would you call here?' } },
    { id: 'slow-roll', kind: 'hand', name: 'Slow roll', detail: 'Equity on every card', preview: 'Every street, every swing', hook: { hook: 'Every street, every swing' } },
    { id: 'bad-beat', kind: 'hand', name: 'Bad beat', badge: 'New', detail: 'The river that hurt', preview: 'Ahead the whole way…', hook: { prefer: 'and I lost', hook: 'Ahead the whole way…' } },
    { id: 'hero-call', kind: 'hand', name: 'Hero call', detail: 'Pause, then the reveal', preview: 'Was this a call?', hook: { hook: 'Was this a call?' } },
    { id: 'day-recap', kind: 'tournament', name: 'Day recap', badge: 'Popular', detail: 'From your timeline', preview: 'The day in 30 seconds', on: 'event', recapsOnly: true },
    { id: 'stack-climb', kind: 'tournament', name: 'Stack climb', detail: 'Chart and your best hands', preview: 'From short to the chip lead', on: 'event', recapsOnly: true },
    { id: 'deep-run', kind: 'tournament', name: 'Deep run', detail: 'Result card and highlights', preview: 'How far it went', on: 'event', recapsOnly: true },
    { id: 'day-vlog', kind: 'tournament', name: 'Day vlog', badge: 'New', detail: 'Clips, stacks and photos', preview: 'Day vlog', on: 'event', recapsOnly: true },
    { id: 'stack-story', kind: 'stacks', name: 'Stack story', detail: 'Your stack over the day · 9:16', preview: 'Your stack', on: 'event', look: 'night' },
    { id: 'chip-count', kind: 'stacks', name: 'Chip count', detail: 'Straight from one photo', preview: 'Count from a photo', on: 'count', look: 'green' },
];

const SECTIONS: { kind: Kind; title: string; line: string }[] = [
    { kind: 'hand', title: 'Hand reels', line: 'From one hand clip. We read the cards; you pick the story.' },
    { kind: 'tournament', title: 'Tournament', line: 'Built from your tournament timeline: stacks, hands, photos and notes.' },
    { kind: 'stacks', title: 'Stacks & posters', line: 'From a stack photo or your stack updates. Stills for the feed, too.' },
];

const FILTER: Record<'all' | Kind, string> = { all: 'All', hand: 'Hand reels', tournament: 'Tournament', stacks: 'Stacks & posters' };

export default async function TemplatesPage({ searchParams }: PageProps<'/templates'>) {
    const { kind: kindParam } = await searchParams;
    const recaps = isEnabled('tournamentRecaps');
    const live = pickLiveEvent(await listEvents());
    const offered = TEMPLATES.filter((t) => recaps || !t.recapsOnly);
    const kinds = SECTIONS.map((s) => s.kind).filter((k) => offered.some((t) => t.kind === k));
    const kind = typeof kindParam === 'string' && (kinds as string[]).includes(kindParam) ? (kindParam as Kind) : null;
    const eventHref = live ? `/tournaments/${live.id}` : '/tournaments';

    return (
        <>
            <header className="page-head">
                <div className="titles">
                    <span className="overline">Templates</span>
                    <h1 className="h-display">Start from a format that works</h1>
                    <p className="body-l">Pick one, drop your clip, and change anything you like in the editor.</p>
                </div>
            </header>

            <nav className="row gap-8" aria-label="Show" style={{ flexWrap: 'wrap' }}>
                {(['all', ...kinds] as const).map((k) => (
                    <Link key={k} href={k === 'all' ? '/templates' : `/templates?kind=${k}`} scroll={false} className="pill" aria-current={(kind ?? 'all') === k ? 'true' : undefined}>
                        {FILTER[k]}
                    </Link>
                ))}
            </nav>

            {SECTIONS.filter((s) => kinds.includes(s.kind) && (!kind || kind === s.kind)).map((s) => (
                <section key={s.kind} className="stack gap-14" aria-labelledby={`t-${s.kind}`}>
                    <div className="stack gap-4">
                        <h2 id={`t-${s.kind}`} className="h-3">{s.title}</h2>
                        <p className="body-s">{s.line}</p>
                    </div>
                    <div className={styles.grid}>
                        {offered.filter((t) => t.kind === s.kind).map((t) => {
                            const card = (
                                <>
                                    <span className={styles.preview} data-look={t.look ?? 'felt'}>
                                        <span className={t.kind === 'stacks' ? styles.figure : styles.hook}>{t.preview}</span>
                                        <span className={styles.use}>{t.kind === 'hand' ? 'Use template' : t.on === 'count' ? 'Count chips' : 'Open tournament'}</span>
                                    </span>
                                    <span className="stack gap-4" style={{ textAlign: 'left' }}>
                                        <span className="row gap-6">
                                            <span className={styles.name}>{t.name}</span>
                                            {t.badge ? <span className="badge">{t.badge}</span> : null}
                                        </span>
                                        <span className={styles.detail}>{t.detail}</span>
                                    </span>
                                </>
                            );
                            if (t.kind === 'hand') {
                                return <UploadButton key={t.id} className={styles.card} template={t.hook} label={`Use ${t.name}: choose a clip`}>{card}</UploadButton>;
                            }
                            const href = t.on === 'count' && live ? `/tournaments/${live.id}?count=1` : eventHref;
                            return <Link key={t.id} href={href} className={styles.card}>{card}</Link>;
                        })}
                    </div>
                </section>
            ))}
        </>
    );
}
