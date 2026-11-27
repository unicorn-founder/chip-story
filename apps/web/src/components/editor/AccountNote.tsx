// src/components/editor/AccountNote.tsx
//
// Where a guest (app/try) meets something that needs an account — their own
// pictures, sounds and voice-overs — in place of the control: what it is, and
// a free account that keeps this reel and comes back to it.

import Link from 'next/link';
import { Icon } from '@/components/ui/Icon';
import styles from './editor.module.css';

export function AccountNote({ reelId, children }: { reelId: string; children: string }) {
    return (
        <p className={styles.warnLine} style={{ color: 'var(--text-2)' }}>
            <Icon name="lock" />
            <span>
                {children}{' '}
                <Link className="link" href={`/signup?next=${encodeURIComponent(`/reels/${reelId}/edit`)}`}>Create a free account</Link>; this reel comes with you.
            </span>
        </p>
    );
}
