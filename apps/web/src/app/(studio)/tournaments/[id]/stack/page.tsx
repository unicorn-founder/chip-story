// src/app/(studio)/tournaments/[id]/stack/page.tsx
//
// Log a stack by typing it, or edit a saved one (?snapshot=<id>), with Delete.
// The write is saveStack / deleteStack in ../../actions.ts, the phone's rules.
// Beside the form: where the tournament stands, so the new number has context.

import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { getEvent } from '@/lib/data/events';
import { latestSnapshot, stackStats } from '@/lib/events';
import { formatNumber, inBlinds } from '@/lib/format';
import { Icon } from '@/components/ui/Icon';
import { LocalTime } from '@/components/LocalTime';
import { StackForm } from '@/components/tournaments/StackForm';
import styles from '@/components/tournaments/forms.module.css';
import { deleteStack, saveStack } from '../../actions';

export const metadata: Metadata = { title: 'Log a stack' };

export default async function StackPage({ params, searchParams }: PageProps<'/tournaments/[id]/stack'>) {
    const [{ id }, sp] = await Promise.all([params, searchParams]);
    const event = await getEvent(id);
    if (!event) notFound();

    const snapshotId = typeof sp.snapshot === 'string' ? sp.snapshot : null;
    const index = snapshotId ? event.stack_snapshots.findIndex((s) => s.id === snapshotId) : -1;
    if (snapshotId && index < 0) notFound();
    const snapshot = index >= 0 ? event.stack_snapshots[index] : null;

    const last = latestSnapshot(event);
    const before = snapshot ? event.stack_snapshots[index - 1] ?? null : last;
    const stats = stackStats(event);
    const back = `/tournaments/${event.id}`;
    const tournament = event.game_type === 'tournament';

    // Editing shows the stack as saved; a new one carries the blinds and the field over.
    const defaults = snapshot
        ? {
            total: String(snapshot.total_value),
            bigBlind: snapshot.big_blind ? String(snapshot.big_blind) : '',
            playersRemaining: snapshot.players_remaining ? String(snapshot.players_remaining) : '',
            totalPlayers: snapshot.total_players ? String(snapshot.total_players) : '',
            notes: snapshot.notes ?? '',
        }
        : {
            total: '',
            bigBlind: last?.big_blind ? String(last.big_blind) : '',
            playersRemaining: last?.players_remaining ? String(last.players_remaining) : '',
            totalPlayers: String(last?.total_players ?? event.field_size ?? ''),
            notes: '',
        };

    return (
        <>
            <div className="stack gap-16">
                <Link href={back} className={styles.back}><Icon name="chevron-left" size={16} /> {event.name}</Link>
                <header className="page-head">
                    <div className="titles">
                        <span className="overline">{event.name}</span>
                        <h1 className="h-1">{snapshot ? 'Edit stack' : 'Log a stack'}</h1>
                        <p className={styles.lede}>
                            {snapshot
                                ? <>Logged <LocalTime iso={snapshot.created_at} format="dateTime" />{snapshot.source === 'scan' ? ', counted from a photo' : ''}.</>
                                : 'Type your stack. Blinds and players carry over from your last update.'}
                        </p>
                    </div>
                </header>
            </div>

            <div className={styles.single}>
                <StackForm
                    action={saveStack.bind(null, event.id, snapshot?.id ?? null)}
                    remove={snapshot ? deleteStack.bind(null, event.id, snapshot.id) : null}
                    defaults={defaults}
                    lastTotal={before?.total_value ?? (snapshot ? null : event.starting_stack)}
                    tournament={tournament}
                    backHref={back}
                />

                <aside className={`card ${styles.facts}`} aria-label="Where it stands">
                    <span className="overline muted">{snapshot ? 'This stack' : 'Last update'}</span>
                    {snapshot?.photo_url ? (
                        // eslint-disable-next-line @next/next/no-img-element -- a public Storage photo, any size
                        <img src={snapshot.photo_url} alt="The counted stack photo" style={{ width: '100%', borderRadius: 'var(--r-sm)', objectFit: 'cover', maxHeight: 220 }} />
                    ) : null}
                    {(snapshot ?? last) ? (
                        <>
                            <div className={styles.fact}>
                                <span className="num">{formatNumber((snapshot ?? last)!.total_value)}</span>
                                <span>{snapshot ? 'As saved' : <>Logged <LocalTime iso={last!.created_at} format="dateTime" /></>}</span>
                            </div>
                            {!snapshot && stats.bigBlind ? (
                                <div className={styles.fact}><span className="num">{inBlinds(stats.stack, stats.bigBlind)}</span><span>Big blinds</span></div>
                            ) : null}
                            {!snapshot && stats.players ? (
                                <div className={styles.fact}><span className="num">{formatNumber(stats.players)}{stats.field ? ` / ${formatNumber(stats.field)}` : ''}</span><span>Players left</span></div>
                            ) : null}
                        </>
                    ) : (
                        <div className={styles.fact}>
                            <span className="num">{event.starting_stack != null ? formatNumber(event.starting_stack) : '—'}</span>
                            <span>{event.starting_stack != null ? 'Starting stack' : 'No stacks logged yet'}</span>
                        </div>
                    )}
                    <span className="body-s">{formatNumber(event.stack_snapshots.length)} stack{event.stack_snapshots.length === 1 ? '' : 's'} logged so far.</span>
                </aside>
            </div>
        </>
    );
}
