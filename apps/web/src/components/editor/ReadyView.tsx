'use client';

// src/components/editor/ReadyView.tsx
//
// Ready to post (Figma 233:512, posting states 248:3634). The export plays on
// the left with its file facts and two switches — the watermark (it applies to
// the next export; this file is already rendered) and "Let Poker Creator
// feature this hand" (doc.featureOk). On the right: Download, Copy share link
// (a signed URL good for 7 days), Send to my phone behind its flag, and a card
// per platform with an editable caption, saved as you type.
//
// Posting: with the directPosting flag off (today) each card copies its
// caption and opens the platform's own upload page in a new tab. With it on,
// Send / Upload / Connect call the post route, which answers 501 until the
// platforms' OAuth exists — the error is shown, never a fake success.

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Switch, useCopy, useToast } from '@/components/ui/client';
import { Icon } from '@/components/ui/Icon';
import { PLATFORM_NAME, PlatformLogo, type Platform } from '@/components/ui/primitives';
import { captionLimit, clock } from '@/lib/reel/hand';
import type { PostState } from '@/lib/reel/types';
import { saveCaptions, saveDocFlags } from '@/app/(editor)/actions';
import styles from './ready.module.css';

const PLATFORMS: Platform[] = ['tiktok', 'youtube', 'instagram'];

const OPEN: Record<Platform, { label: string; url: string; line: string }> = {
    tiktok: { label: 'Open TikTok', url: 'https://www.tiktok.com/upload', line: 'Upload on tiktok.com' },
    youtube: { label: 'Open YouTube Studio', url: 'https://studio.youtube.com', line: 'Upload in YouTube Studio' },
    instagram: { label: 'Open Instagram', url: 'https://www.instagram.com', line: 'Post on the web or from your phone' },
};

const DIRECT: Record<Platform, string> = { tiktok: 'Send to TikTok', youtube: 'Upload as a Short', instagram: 'Connect Instagram' };

function megabytes(bytes: number | null): string | null {
    return bytes == null ? null : `${(bytes / 1_000_000).toFixed(1)} MB`;
}

export function ReadyView(p: {
    reelId: string;
    title: string;
    playUrl: string | null;
    downloadUrl: string | null;
    shareUrl: string | null;
    format: 'MP4' | 'WebM';
    duration: number;
    size: number | null;
    watermark: boolean;
    featureOk: boolean;
    captions: Record<Platform, string>;
    posts: Partial<Record<Platform, PostState>>;
    directPosting: boolean;
    sendToPhone: boolean;
    weekCount: number;
    demo: boolean;
}) {
    const toast = useToast();
    const copy = useCopy();
    const [watermark, setWatermark] = useState(p.watermark);
    const [featureOk, setFeatureOk] = useState(p.featureOk);
    const [captions, setCaptions] = useState(p.captions);
    const [savedCaptions, setSavedCaptions] = useState(JSON.stringify(p.captions));
    const [busy, setBusy] = useState<Platform | null>(null);
    const latest = useRef(captions);
    useEffect(() => { latest.current = captions; }, [captions]);

    // Captions save a moment after you stop typing.
    const json = JSON.stringify(captions);
    useEffect(() => {
        if (json === savedCaptions || p.demo) return;
        const timer = setTimeout(async () => {
            const res = await saveCaptions(p.reelId, latest.current).catch(() => ({ ok: false as const, error: 'Couldn’t save.' }));
            if (res.ok) setSavedCaptions(json);
            else toast({ kind: 'error', message: `Caption not saved: ${res.error}` });
        }, 800);
        return () => clearTimeout(timer);
    }, [json, savedCaptions, p.reelId, p.demo, toast]);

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

    const open = async (platform: Platform) => {
        await copy(captions[platform], 'Caption copied');
        window.open(OPEN[platform].url, '_blank', 'noopener,noreferrer');
    };

    const post = async (platform: Platform) => {
        setBusy(platform);
        try {
            const res = await fetch(`/reels/${p.reelId}/post/${platform}`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: platform === 'instagram' ? 'connect' : platform === 'youtube' ? 'upload' : 'send' }),
            });
            const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
            // Only an explicit yes counts: a redirect to sign-in or an HTML error page is not a post.
            if (!res.ok || body.ok !== true) throw new Error(body.error || `That didn’t go through (${res.status}).`);
            toast({ kind: 'success', message: `Sent to ${PLATFORM_NAME[platform]}` });
        } catch (e) {
            toast({ kind: 'error', message: e instanceof Error ? e.message : 'That didn’t go through.' });
        } finally {
            setBusy(null);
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
                        <label className={styles.switchRow}>
                            <span className="grow stack"><b>Poker Creator watermark</b><span>Small, bottom right. Changing it applies to your next export.</span></span>
                            <Switch checked={watermark} onChange={(v) => void setFlag('watermark', v)} label="Poker Creator watermark" />
                        </label>
                        <label className={styles.switchRow}>
                            <span className="grow stack"><b>Let Poker Creator feature this hand</b><span>We may use your clip and this reel in our posts and ads. Change it any time.</span></span>
                            <Switch checked={featureOk} onChange={(v) => void setFlag('featureOk', v)} label="Let Poker Creator feature this hand" />
                        </label>
                    </div>
                </div>

                <div className={styles.right}>
                    <div className="stack gap-10">
                        <span className={`overline ${styles.readyOverline}`}><Icon name="check" />Ready to post</span>
                        <h1 className="h-display">Your reel is ready</h1>
                        <p className="body-l">We wrote a caption for each platform from your hand. Edit anything, then post it wherever you like.</p>
                    </div>
                    <div className="stack gap-8">
                        <div className="row gap-10" style={{ flexWrap: 'wrap' }}>
                            {p.downloadUrl ? (
                                <a href={p.downloadUrl} className="btn btn-primary" download><Icon name="download" />Download {p.format}</a>
                            ) : (
                                <button type="button" className="btn btn-primary" disabled><Icon name="download" />Download {p.format}</button>
                            )}
                            {p.sendToPhone ? (
                                <button type="button" className="btn btn-secondary" onClick={() => toast({ kind: 'error', message: 'Sending to your phone isn’t ready yet. Download it instead.' })}><Icon name="smartphone" />Send to my phone</button>
                            ) : null}
                            <button type="button" className="btn btn-secondary" disabled={!p.shareUrl} onClick={() => p.shareUrl && void copy(p.shareUrl, 'Share link copied — it works for 7 days')}><Icon name="link" />Copy share link</button>
                        </div>
                        <span className="body-s">
                            {p.sendToPhone
                                ? 'Send to my phone: the Poker Creator app gets a notification, and the reel opens ready to post.'
                                : p.directPosting ? 'Anyone with the share link can watch the reel for 7 days.' : 'Download it first, then upload it in each app — the buttons below copy the caption for you.'}
                        </span>
                    </div>

                    <div className="stack gap-12">
                        {PLATFORMS.map((platform) => {
                            const text = captions[platform];
                            const limit = captionLimit(platform);
                            const state = p.posts[platform];
                            return (
                                <section key={platform} className={`card ${styles.platform}`}>
                                    <div className={styles.platformHead}>
                                        <PlatformLogo platform={platform} size={36} />
                                        <div className={styles.who}>
                                            <b className={styles.platformName}>{PLATFORM_NAME[platform]}</b>
                                            <span className="body-s">{p.directPosting ? 'Not connected yet' : OPEN[platform].line}</span>
                                        </div>
                                        {state ? <PostBadge state={state} /> : null}
                                        <button type="button" className="btn btn-secondary btn-s" onClick={() => void copy(text, 'Caption copied')}><Icon name="copy" />Copy caption</button>
                                        {p.directPosting ? (
                                            <button type="button" className={`btn btn-s ${platform === 'instagram' ? 'btn-secondary' : 'btn-primary'}`} disabled={busy === platform} onClick={() => void post(platform)}>
                                                {busy === platform ? <span className="spinner" /> : null}{DIRECT[platform]}
                                            </button>
                                        ) : (
                                            <button type="button" className="btn btn-primary btn-s" onClick={() => void open(platform)}>{OPEN[platform].label}<Icon name="external" /></button>
                                        )}
                                    </div>
                                    <div className={styles.caption}>
                                        <textarea
                                            value={text}
                                            rows={2}
                                            aria-label={`${PLATFORM_NAME[platform]} caption`}
                                            onChange={(e) => setCaptions((c) => ({ ...c, [platform]: e.target.value }))}
                                        />
                                        <span className={`num ${text.length > limit ? styles.over : ''}`}>{text.length.toLocaleString('en-US')} / {limit.toLocaleString('en-US')}{platform === 'youtube' ? ' · title' : ''}</span>
                                    </div>
                                </section>
                            );
                        })}
                    </div>

                    <p className={styles.streak}>
                        <Icon name="zap" />
                        {p.weekCount <= 1 ? 'Your first reel this week. Post one a day to start a streak.' : `That’s ${p.weekCount} reels this week — keep the streak alive.`}
                    </p>
                </div>
            </main>
        </div>
    );
}

function PostBadge({ state }: { state: PostState }) {
    if (state.status === 'posted') return <span className="badge positive"><Icon name="check" />Posted</span>;
    if (state.status === 'sent') return <span className="badge positive"><Icon name="check" />Sent</span>;
    if (state.status === 'sending') return <span className="badge"><span className="spinner" style={{ width: 10, height: 10 }} />Sending</span>;
    return <span className="badge negative" title={state.error}><Icon name="alert" />Failed</span>;
}
