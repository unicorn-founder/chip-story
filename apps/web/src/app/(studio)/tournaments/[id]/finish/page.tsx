// src/app/(studio)/tournaments/[id]/finish/page.tsx
//
// Finish a tournament, or change how it ended: result, place and payout, or a
// cash game's cash-out. The write is finishEvent in ../../actions.ts. A past
// result added from Tournaments lands here straight after it's created.

import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { getEvent } from '@/lib/data/events';
import { isLive, latestSnapshot } from '@/lib/events';
import { formatNumber, money } from '@/lib/format';
import { Icon } from '@/components/ui/Icon';
import { FinishForm } from '@/components/tournaments/FinishForm';
import { formatDuration, playedMs, plural } from '@/components/tournaments/lib';
import styles from '@/components/tournaments/forms.module.css';
import { finishEvent } from '../../actions';

export const metadata: Metadata = { title: 'Finish' };

export default async function FinishPage({ params }: PageProps<'/tournaments/[id]/finish'>) {
    const { id } = await params;
    const event = await getEvent(id);
    if (!event) notFound();

    const cash = event.game_type === 'cash';
    const last = latestSnapshot(event);
    const played = playedMs(event, isLive(event));
    const field = last?.total_players ?? event.field_size;
    const back = `/tournaments/${event.id}`;

    return (
        <>
            <div className="stack gap-16">
                <Link href={back} className={styles.back}><Icon name="chevron-left" size={16} /> {event.name}</Link>
                <header className="page-head">
                    <div className="titles">
                        <span className="overline">{event.result ? 'Edit result' : cash ? 'Finish session' : 'Finish tournament'}</span>
                        <h1 className="h-1">{cash ? 'How did the session go?' : 'How did it end?'}</h1>
                        <p className={styles.lede}>Your result feeds lifetime profit, ROI and cashes.</p>
                    </div>
                </header>
            </div>

            <div className={styles.single}>
                <FinishForm
                    action={finishEvent.bind(null, event.id)}
                    gameType={event.game_type}
                    currency={event.currency}
                    buyIn={event.buy_in}
                    initial={{
                        result: event.result ?? 'cashed',
                        place: event.finish_place ? String(event.finish_place) : '',
                        field: field ? String(field) : '',
                        payout: event.payout != null && event.result ? String(event.payout) : '',
                    }}
                    placeHint={last?.players_remaining ?? null}
                    backHref={back}
                />

                <aside className={`card ${styles.facts}`} aria-label="The tournament">
                    <span className="overline muted">{event.name}</span>
                    <div className={styles.fact}>
                        <span className="num">{event.buy_in != null ? money(event.buy_in, event.currency) : '—'}</span>
                        <span>Buy-in</span>
                    </div>
                    {last ? (
                        <div className={styles.fact}>
                            <span className="num">{formatNumber(last.total_value)}</span>
                            <span>Last stack · {plural(event.stack_snapshots.length, 'stack')} logged</span>
                        </div>
                    ) : null}
                    {played ? (
                        <div className={styles.fact}><span className="num">{formatDuration(played)}</span><span>Played</span></div>
                    ) : null}
                    {!cash && field ? (
                        <div className={styles.fact}><span className="num">{formatNumber(field)}</span><span>Entries</span></div>
                    ) : null}
                </aside>
            </div>
        </>
    );
}
