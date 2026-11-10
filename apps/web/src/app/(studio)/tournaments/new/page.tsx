// src/app/(studio)/tournaments/new/page.tsx
//
// Start a tournament, or Add a past result (?past=1: no "I'm playing it now",
// and Create goes on to the finish form). No web design of its own; it follows
// the Studio's cards and fields. The currency defaults to the one the player
// uses most, as lifetimeStats picks it.

import Link from 'next/link';
import type { Metadata } from 'next';
import { listEvents } from '@/lib/data/events';
import { lifetimeStats } from '@/lib/events';
import { Icon } from '@/components/ui/Icon';
import { NewTournamentForm } from '@/components/tournaments/NewTournamentForm';
import styles from '@/components/tournaments/forms.module.css';

export const metadata: Metadata = { title: 'New tournament' };

export default async function NewTournamentPage({ searchParams }: PageProps<'/tournaments/new'>) {
    const past = (await searchParams).past === '1';
    const events = await listEvents().catch(() => []);
    const currency = events.length ? lifetimeStats(events).currency : 'USD';

    return (
        <>
            <div className="stack gap-16">
                <Link href="/tournaments" className={styles.back}><Icon name="chevron-left" size={16} /> Tournaments</Link>
                <header className="page-head">
                    <div className="titles">
                        <span className="overline">{past ? 'Past result' : 'New tournament'}</span>
                        <h1 className="h-1">{past ? 'Add a past result' : 'Start a tournament'}</h1>
                        <p className={styles.lede}>
                            {past
                                ? 'An event you’ve already played. Its result counts toward your lifetime numbers.'
                                : 'Set it up once, then log stacks and count chip photos as you play.'}
                        </p>
                    </div>
                </header>
            </div>
            <NewTournamentForm past={past} defaultCurrency={currency} />
        </>
    );
}
