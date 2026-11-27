'use client';

// src/components/shell/GuestBar.tsx
//
// Above every Studio page while someone is trying it as a guest (app/try): what
// they're doing, and the two ways on. "Create free account" keeps everything
// they made (app/signup in guest mode) and comes back to this page; "Sign in"
// is for someone who already has one, and leaves the guest's work behind.

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Icon } from '@/components/ui/Icon';
import s from './GuestBar.module.css';

export function GuestBar() {
    const pathname = usePathname();
    const next = pathname && pathname !== '/' ? `?next=${encodeURIComponent(pathname)}` : '';
    return (
        <div className={s.bar} role="status">
            <Icon name="user" />
            <p className={s.text}>
                <strong>You’re trying PokerCreator.ai as a guest.</strong>
                <span className={s.more}> Create a free account to export your reel and keep what you make.</span>
            </p>
            <div className={s.actions}>
                <Link className="btn btn-primary btn-s" href={`/signup${next}`}>Create free account</Link>
                <Link className={`link ${s.signIn}`} href={`/login${next}`}>Sign in</Link>
            </div>
        </div>
    );
}
