'use client';

// The waitlist sign-up. The page shows it more than once (hero and the end), so
// each copy gets its own ids and says where it was used (`source`).

import { track } from '@vercel/analytics';
import Link from 'next/link';
import { useActionState, useId } from 'react';
import { joinWaitlist, type WaitlistState } from './actions';
import styles from './waitlist.module.css';

const initial: WaitlistState = { status: 'idle', message: '' };

export function WaitlistForm({ source, align = 'start' }: { source: string; align?: 'start' | 'center' }) {
    const [state, action, pending] = useActionState(async (previous: WaitlistState, formData: FormData) => {
        const next = await joinWaitlist(previous, formData);
        // A filled-in honeypot also comes back "joined"; only real sign-ups count.
        if (next.status === 'joined' && !formData.get('website')) track('Waitlist Signup', { source });
        return next;
    }, initial);
    const id = useId();

    if (state.status === 'joined') {
        return (
            <p className={`${styles.joined} ${align === 'center' ? styles.center : ''}`} role="status">
                {state.message}
            </p>
        );
    }

    return (
        <form action={action} className={`${styles.form} ${align === 'center' ? styles.center : ''}`}>
            <label htmlFor={`${id}-email`} className={styles.label}>Email address</label>
            <div className={styles.row}>
                <input
                    id={`${id}-email`}
                    name="email"
                    type="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    required
                    aria-describedby={`${id}-note`}
                    className={styles.input}
                />
                <button type="submit" disabled={pending} className={styles.button}>
                    {pending ? 'Joining…' : 'Join the waitlist'}
                </button>
            </div>
            <input type="hidden" name="source" value={source} />
            <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className={styles.trap} />
            {state.status === 'error' && (
                <p className={styles.error} role="alert">{state.message}</p>
            )}
            <p id={`${id}-note`} className={styles.note}>
                We’ll only email you about the launch. <Link href="/privacy#waitlist">How we use your email</Link>
            </p>
        </form>
    );
}
