// src/components/auth/FlowHeader.tsx
//
// The top bar of going Pro (Figma "Web · Checkout" 238:857 and "Welcome to
// Pro" 239:908): wordmark, the three steps Account → Plan & payment → Start,
// and who's signed in with a way out. A guest (app/try) starts at Account,
// checkout's first step for them, and has no email or sign-out to show.

import { signOut } from '@/app/auth/actions';
import { Icon } from '@/components/ui/Icon';
import { Wordmark } from '@/components/ui/primitives';
import s from './FlowHeader.module.css';

const STEPS = ['Account', 'Plan & payment', 'Start'] as const;

/** `current` is the step being worked on (1-based); 4 means all three are done. */
export function FlowHeader({ current, email }: { current: 1 | 2 | 4; email: string }) {
    return (
        <header className={s.bar}>
            <Wordmark />
            <ol className={s.steps} aria-label="Progress">
                {STEPS.map((label, i) => {
                    const n = i + 1;
                    const state = n < current ? 'done' : n === current ? 'current' : 'todo';
                    return (
                        <li key={label} className={s.step} data-state={state} aria-current={state === 'current' ? 'step' : undefined}>
                            <span className={s.dot}>{state === 'done' ? <Icon name="check" /> : n}</span>
                            <span>{label}</span>
                        </li>
                    );
                })}
            </ol>
            {email ? (
                <div className={s.who}>
                    <span className={s.email}>{email}</span>
                    <form action={signOut}>
                        <button type="submit" className="link" style={{ fontSize: 14 }}>Sign out</button>
                    </form>
                </div>
            ) : null}
        </header>
    );
}
