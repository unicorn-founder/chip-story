'use client';

// src/components/settings/NotificationsSection.tsx
//
// Settings → Notifications: what we tell the creator about, by email and on
// the phone, saved to creator_profiles.notify as { kind: { email, phone } }.
// A kind with nothing saved uses its default below. Trial and billing emails
// (receipts, renewals, payment problems, sent by RevenueCat for web purchases)
// are always on and can't be turned off; Posting results
// only exists once reels can be posted directly (the directPosting flag).

import { useState } from 'react';
import { Switch } from '@/components/ui/client';
import { MissingTableBanner, SaveStatus, useProfileSave } from '@/components/brand/save';
import s from './Settings.module.css';

type Notify = Record<string, { email: boolean; phone: boolean }>;

const KINDS = [
    { id: 'ready', title: 'Your reel is ready', detail: 'When a render or a read finishes', fallback: { email: true, phone: true } },
    { id: 'check', title: 'A card needs a check', detail: 'When the read wasn’t sure', fallback: { email: true, phone: true } },
    { id: 'posting', title: 'Posting results', detail: 'Sent, posted, or a platform said no', fallback: { email: false, phone: true } },
    { id: 'billing', title: 'Trial and billing', detail: 'Receipts, renewals and payment problems, by email · always on', fallback: { email: true, phone: true }, locked: true },
    { id: 'tips', title: 'Tips and product news', detail: 'Now and then, never more than monthly', fallback: { email: false, phone: false } },
];

export function NotificationsSection({ notify: saved, posting }: { notify: Notify; posting: boolean }) {
    const saver = useProfileSave(0);
    const [notify, setNotify] = useState<Notify>(() => Object.fromEntries(KINDS.map((k) => [k.id, saved[k.id] ?? k.fallback])));

    function toggle(kind: string, channel: 'email' | 'phone', on: boolean) {
        const next = { ...notify, [kind]: { ...notify[kind], [channel]: on } };
        setNotify(next);
        saver.save({ notify: next });
    }

    return (
        <section id="notifications" className={`card ${s.section}`} aria-labelledby="notifications-title">
            <header className={s.head}>
                <div className="grow">
                    <h2 id="notifications-title">Notifications</h2>
                    <p className="body-s">What we tell you about, by email, and on your phone once the iPhone app is out.</p>
                </div>
                {saver.state !== 'idle' ? <SaveStatus state={saver.state} onRetry={saver.retry} /> : null}
            </header>
            <MissingTableBanner show={saver.missingTable} />
            <div className={s.colHead} aria-hidden><span>Email</span><span>Phone</span></div>
            {KINDS.filter((k) => posting || k.id !== 'posting').map((k) => (
                <div key={k.id} className={s.row}>
                    <div className={s.rowText}>
                        <span className={s.rowTitle}>{k.title}</span>
                        <span className={s.rowSub}>{k.detail}</span>
                    </div>
                    <div className={s.cells}>
                        {(['email', 'phone'] as const).map((ch) => (
                            <span key={ch} className={s.cell}>
                                <Switch checked={k.locked ? true : notify[k.id][ch]} disabled={k.locked} label={`${k.title} by ${ch}`} onChange={(v) => toggle(k.id, ch, v)} />
                            </span>
                        ))}
                    </div>
                </div>
            ))}
        </section>
    );
}
