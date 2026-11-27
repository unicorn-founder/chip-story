// src/components/settings/GuestAccountSection.tsx
//
// Settings → Account for a guest (app/try): the Free plan has no account, so
// there's nothing to name, link or sign out of. The account comes with Pro,
// made as checkout's first step, and everything here comes along. Someone who
// already has Pro signs in instead.

import Link from 'next/link';
import { GoProLink } from '@/components/ui/Upgrade';
import s from './Settings.module.css';

export function GuestAccountSection() {
    return (
        <section id="account" className={`card ${s.section}`} aria-labelledby="account-title">
            <header className={s.head}>
                <div className="grow">
                    <h2 id="account-title">Account</h2>
                    <p className="body-s">Free works without one. Your account comes with Pro, and everything you’ve made here comes along.</p>
                </div>
            </header>
            <div className={s.row}>
                <div className={s.rowText}>
                    <span className={s.rowTitle}>No account on Free</span>
                    <span className={s.rowSub}>What you make is kept in this browser. With Pro it’s on every device and in the iPhone app.</span>
                </div>
                <GoProLink from="settings account">Go Pro</GoProLink>
            </div>
            <div className={s.row}>
                <div className={s.rowText}>
                    <span className={s.rowTitle}>Already have Pro?</span>
                    <span className={s.rowSub}>Sign in to your account. What you made here doesn’t come along.</span>
                </div>
                <Link className="btn btn-secondary btn-s" href="/login?next=%2Fsettings">Sign in</Link>
            </div>
        </section>
    );
}
