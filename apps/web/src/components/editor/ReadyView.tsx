'use client';

// src/components/editor/ReadyView.tsx
//
// Ready (Figma 233:512): the export plays on the left with its file facts and
// two switches — the watermark (it applies to the next export; this file is
// already rendered) and "Let Poker Creator feature this hand" (doc.featureOk).
// On the right, one thing to do: download the file. Posting happens in each
// platform's own app; the page no longer offers captions, share links or
// buttons into TikTok, YouTube or Instagram.
//
// On the Free plan the watermark switch is on and locked (Free exports always
// carry it), and one line under Download offers Pro.

import Link from 'next/link';
import { track } from '@/lib/analytics';
import { useState } from 'react';
import { Switch, useToast } from '@/components/ui/client';
import { Icon } from '@/components/ui/Icon';
import { clock } from '@/lib/reel/hand';
import { saveDocFlags } from '@/app/(editor)/actions';
import { CHECKOUT, ProLock } from '@/components/ui/Upgrade';
import styles from './ready.module.css';

function megabytes(bytes: number | null): string | null {
    return bytes == null ? null : `${(bytes / 1_000_000).toFixed(1)} MB`;
}

export function ReadyView(p: {
    reelId: string;
    title: string;
    playUrl: string | null;
    downloadUrl: string | null;
    format: 'MP4' | 'WebM';
    duration: number;
    size: number | null;
    watermark: boolean;
    featureOk: boolean;
    demo: boolean;
    /** Pro (paid); false is the Free plan, whose exports keep the watermark. */
    pro: boolean;
}) {
    const toast = useToast();
    const [watermark, setWatermark] = useState(p.watermark);
    const [featureOk, setFeatureOk] = useState(p.featureOk);

    const setFlag = async (key: 'watermark' | 'featureOk', value: boolean) => {
        const set = key === 'watermark' ? setWatermark : setFeatureOk;
        set(value);
        const res = await saveDocFlags(p.reelId, { [key]: value }).catch(() => ({ ok: false as const, error: 'Couldn’t save.' }));
        if (!res.ok) {
            set(!value);
            toast({ kind: 'error', message: res.error });
        } else if (key === 'watermark') {
            toast({ kind: 'success', message: value ? 'Watermark on for your next export' : 'No watermark on your next export' });
        }
    };

    const facts = [p.format, '1080×1920', clock(p.duration), megabytes(p.size)].filter(Boolean).join(' · ');

    return (
        <div className={styles.page}>
            <header className={styles.top}>
                <Link href={`/reels/${p.reelId}/edit`} className="icon-btn outlined" aria-label="Back to the editor"><Icon name="chevron-left" /></Link>
                <Link href={`/reels/${p.reelId}/edit`} className={styles.crumb}>Editor</Link>
                <span className={styles.crumbSep}>/</span>
                <span className={styles.title}>{p.title}</span>
                <span className="grow" />
                <span className={`num ${styles.library}`}><Icon name="check" />In your library</span>
                <Link href="/" className="btn btn-secondary"><Icon name="plus" />Make another</Link>
                <Link href="/" className="btn btn-primary">Done</Link>
            </header>

            <main className={styles.main}>
                <div className={styles.left}>
                    <div className={styles.player}>
                        {p.playUrl ? (
                            <video src={p.playUrl} controls playsInline preload="metadata" />
                        ) : (
                            <div className={styles.noPlayer}><Icon name="film" /><span>{p.demo ? 'Demo mode has no export to play' : 'The export didn’t load. Refresh to try again.'}</span></div>
                        )}
                    </div>
                    <span className={`num ${styles.facts}`}>{facts}</span>
                    <div className={`card ${styles.switches}`}>
                        {p.pro ? (
                            <label className={styles.switchRow}>
                                <span className="grow stack"><b>Poker Creator watermark</b><span>Small, bottom right. Changing it applies to your next export.</span></span>
                                <Switch checked={watermark} onChange={(v) => void setFlag('watermark', v)} label="Poker Creator watermark" />
                            </label>
                        ) : (
                            <div className={styles.switchRow} style={{ cursor: 'default' }}>
                                <span className="grow stack"><b>Poker Creator watermark</b><span>Small, bottom right. Free reels always carry it.</span></span>
                                <ProLock />
                                <Switch checked disabled label="Poker Creator watermark (on for Free reels)" />
                            </div>
                        )}
                        <label className={styles.switchRow}>
                            <span className="grow stack"><b>Let Poker Creator feature this hand</b><span>We may use your clip and this reel in our posts and ads. Change it any time.</span></span>
                            <Switch checked={featureOk} onChange={(v) => void setFlag('featureOk', v)} label="Let Poker Creator feature this hand" />
                        </label>
                    </div>
                </div>

                <div className={styles.right}>
                    <div className="stack gap-10">
                        <span className={`overline ${styles.readyOverline}`}><Icon name="check" />Exported</span>
                        <h1 className="h-display">Your reel is ready</h1>
                        <p className="body-l">Download the {p.format} and post it wherever you like.</p>
                    </div>
                    <div className="row gap-10">
                        {p.downloadUrl ? (
                            <a href={p.downloadUrl} className="btn btn-primary" download><Icon name="download" />Download {p.format}</a>
                        ) : (
                            <button type="button" className="btn btn-primary" disabled><Icon name="download" />Download {p.format}</button>
                        )}
                    </div>
                    {p.demo ? <span className="body-s">Demo mode has no export to download.</span> : null}
                    {!p.pro ? <p className="body-s"><Link href={CHECKOUT} onClick={() => track('Go Pro Click', { from: 'ready page' })} className="link" style={{ fontSize: 14 }}>Go Pro</Link> for unlimited reels without the watermark.</p> : null}
                </div>
            </main>
        </div>
    );
}
