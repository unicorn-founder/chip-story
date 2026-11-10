// src/components/settings/ConnectedAccounts.tsx
//
// Settings → Connected accounts, shown only with the directPosting flag on
// (lib/flags.ts). Connecting needs each platform's developer app and OAuth,
// which don't exist yet, so the buttons are here and switched off; when the
// OAuth routes land, each row's button goes to its platform's connect flow.

import { PlatformLogo, PLATFORM_NAME, type Platform } from '@/components/ui/primitives';
import s from './Settings.module.css';

const ROWS: { platform: Platform; detail: string }[] = [
    { platform: 'tiktok', detail: 'Reels land in your TikTok inbox to post' },
    { platform: 'youtube', detail: 'Uploads as public Shorts' },
    { platform: 'instagram', detail: 'Needs a professional (creator or business) account' },
];

export function ConnectedAccounts() {
    return (
        <section id="accounts" className={`card ${s.section}`} aria-labelledby="accounts-title">
            <header className={s.head}>
                <div className="grow">
                    <h2 id="accounts-title">Connected accounts</h2>
                    <p className="body-s">Where Ready to post can send your reels directly.</p>
                </div>
            </header>
            {ROWS.map((r) => (
                <div key={r.platform} className={s.row}>
                    <PlatformLogo platform={r.platform} />
                    <div className={s.rowText}>
                        <span className={s.rowTitle}>{PLATFORM_NAME[r.platform].replace(/ (Shorts|Reels)$/, '')}</span>
                        <span className={s.rowSub}>{r.detail}</span>
                    </div>
                    <button type="button" className="btn btn-primary btn-s" disabled title="Not set up yet">Connect</button>
                </div>
            ))}
        </section>
    );
}
