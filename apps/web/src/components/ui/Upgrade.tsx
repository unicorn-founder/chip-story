// src/components/ui/Upgrade.tsx
//
// The Free plan's way to Pro, the same everywhere it shows: a one-line note
// with "Go Pro" (a limit reached in Ask, a drawing, a read, a new style), the
// bigger panel the export dialog shows once the free reel is used, and the
// small "Pro" lock beside a switch Free can't change (the watermark). Every
// one of them goes to /checkout and counts a Go Pro Click (lib/analytics.ts).
// Server-safe: no state of its own.

import { TrackedLink } from './TrackedLink';
import type { ReactNode } from 'react';
import { Icon } from './Icon';
import s from './Upgrade.module.css';

export const CHECKOUT = '/checkout';

/** Hand reels (reads) a month on Pro, for the copy. The backend's LIMIT_REELS_PER_MONTH sets and enforces it; change both together. */
export const PRO_REELS_PER_MONTH = 20;

/** What Pro adds over Free on the web, for the export dialog's panel and Settings. */
export const PRO_POINTS = [`${PRO_REELS_PER_MONTH} hand reels a month, no watermark`, 'Export as often as you like, and Ask as much as you like', 'New style kits, drawings and animated backgrounds'];

/** `from` names the place in the Go Pro Click event (the page comes with it). */
export function GoProLink({ className = 'btn btn-primary btn-s', children = 'Go Pro', from = 'button' }: { className?: string; children?: ReactNode; from?: string }) {
    return <TrackedLink href={CHECKOUT} className={className} event="Go Pro Click" data={{ from }}><Icon name="sparkles" />{children}</TrackedLink>;
}

/** One line: what Free can't do (or just ran out of) and "Go Pro". */
export function UpgradeNote({ children, action = 'Go Pro', role }: { children: ReactNode; action?: string; role?: 'alert' | 'status' }) {
    return (
        <div className={s.note} role={role}>
            <Icon name="sparkles" />
            <span className="grow">{children}</span>
            <GoProLink className="btn btn-secondary btn-s" from="limit note">{action}</GoProLink>
        </div>
    );
}

/** The bigger ask, where Free has nothing left to do here (the export dialog once the free reel is used). */
export function UpgradePanel({ title, children, points = PRO_POINTS }: { title: string; children?: ReactNode; points?: string[] }) {
    return (
        <div className={s.panel} role="status">
            <h3><Icon name="sparkles" />{title}</h3>
            {children ? <p>{children}</p> : null}
            {points.length ? <ul>{points.map((p) => <li key={p}><Icon name="check" />{p}</li>)}</ul> : null}
        </div>
    );
}

/** "Pro" with a lock, beside a control that's set for Free; links to /checkout. */
export function ProLock({ label = 'Pro removes it' }: { label?: string }) {
    return <TrackedLink href={CHECKOUT} className={s.locked} event="Go Pro Click" data={{ from: 'pro lock' }}><Icon name="lock" />{label}</TrackedLink>;
}
