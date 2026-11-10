'use client';

// src/components/settings/ReelsSection.tsx
//
// Settings → Reels: defaults for new reels, saved to creator_profiles — the
// language hooks and captions are written in (English only until the web app
// has the phone's other languages, lib/format.ts), the currency results show
// in, and a pointer to the brand kit, where the look lives.

import { useState } from 'react';
import Link from 'next/link';
import { CURRENCIES, money } from '@/lib/format';
import { MissingTableBanner, SaveStatus, useProfileSave } from '@/components/brand/save';
import s from './Settings.module.css';

const symbolOf = (c: string) => money(0, c).replace(/0$/, '').trim();

export function ReelsSection({ currency: savedCurrency, look }: { currency: string; look: string }) {
    const saver = useProfileSave(0);
    const [currency, setCurrency] = useState(CURRENCIES.includes(savedCurrency) ? savedCurrency : 'USD');

    return (
        <section id="reels" className={`card ${s.section}`} aria-labelledby="reels-title">
            <header className={s.head}>
                <div className="grow">
                    <h2 id="reels-title">Reels</h2>
                    <p className="body-s">Defaults for new reels. Your look lives in the brand kit.</p>
                </div>
                {saver.state !== 'idle' ? <SaveStatus state={saver.state} onRetry={saver.retry} /> : null}
            </header>
            <MissingTableBanner show={saver.missingTable} />
            <div className={s.row}>
                <div className={s.rowText}>
                    <span className={s.rowTitle}>Language of reels and captions</span>
                    <span className={s.rowSub}>Hooks, callouts and captions are written in it</span>
                </div>
                <select className={`input ${s.select}`} defaultValue="en" onChange={(e) => saver.save({ reelLang: e.target.value })} aria-label="Language of reels and captions">
                    <option value="en">English</option>
                </select>
            </div>
            <div className={s.row}>
                <div className={s.rowText}>
                    <span className={s.rowTitle}>Currency for results</span>
                    <span className={s.rowSub}>Buy-ins, payouts and lifetime net</span>
                </div>
                <select
                    className={`input ${s.select}`}
                    value={currency}
                    aria-label="Currency for results"
                    onChange={(e) => { setCurrency(e.target.value); saver.save({ currency: e.target.value }); }}
                >
                    {CURRENCIES.map((c) => <option key={c} value={c}>{symbolOf(c) === c ? c : `${c} · ${symbolOf(c)}`}</option>)}
                </select>
            </div>
            <div className={s.row}>
                <div className={s.rowText}>
                    <span className={s.rowTitle}>Look</span>
                    <span className={s.rowSub}>{look}</span>
                </div>
                <Link href="/brand" className="link">Open brand kit</Link>
            </div>
        </section>
    );
}
