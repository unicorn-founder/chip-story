'use client';

// src/components/studio/DropZone.tsx
//
// The Studio home's "Drop a hand clip here" card (Figma 224:26 and the upload
// states in 245:1746). Dropping works anywhere in the window (the uploader
// handles it); this card is the invitation, and while it's on screen it shows
// the uploads in place of the uploader's floating panel.
//
// `autoOpen` is /?upload=1, where Welcome's "Drop your first hand clip" lands:
// it opens the picker once, then drops the param. A browser may refuse a
// picker no click opened, so the zone also scrolls into view and flashes.
//
// A phone can't drag a file in, so there the title asks for an upload instead.
//
// "Tell the hand" (Figma "Web 1 · Studio home — Tell the hand", 341:399) is the
// card's second source: no clip, just the hand in the player's words. The
// backend reads it (hand/replay), it becomes a table replay reel
// (replay-actions.ts) and the editor opens on it. In demo mode there is no
// backend, so the example hand is used whatever was typed.

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Icon } from '@/components/ui/Icon';
import { fire, SHELL_EVENTS } from '@/components/shell/events';
import { showInline, useUploads } from './upload-store';
import { UploadList, hasActiveJobs, uploadsHeading } from './UploadStatus';
import { useToast } from '@/components/ui/client';
import { readTold } from '@/lib/reel/replay-client';
import { createReplayReel } from '@/app/(studio)/replay-actions';
import { DEMO_TOLD } from '@/lib/demo';
import styles from './Uploader.module.css';

const EXAMPLE = 'Tournament hand: HJ opens at 15bb effective and I call 66 in the BB. Flop A72 rainbow, I check, HJ bets 3/4 pot, I call. Turn J, I check, HJ jams and I call. River is Q.';

export function DropZone({ autoOpen = false, demo = false }: { autoOpen?: boolean; demo?: boolean }) {
    const [source, setSource] = useState<'clip' | 'tell'>('clip');
    return source === 'tell' ? <TellCard demo={demo} onSource={setSource} /> : <ClipCard autoOpen={autoOpen} onSource={setSource} />;
}

function SourceTabs({ source, onSource }: { source: 'clip' | 'tell'; onSource: (s: 'clip' | 'tell') => void }) {
    return (
        <div className={`seg ${styles.source}`} role="group" aria-label="Make a reel from">
            <button type="button" aria-pressed={source === 'clip'} onClick={() => onSource('clip')}><Icon name="upload" />Drop a clip</button>
            <button type="button" aria-pressed={source === 'tell'} onClick={() => onSource('tell')}><Icon name="sparkles" />Tell the hand <span className="badge solid">New</span></button>
        </div>
    );
}

function TellCard({ demo, onSource }: { demo: boolean; onSource: (s: 'clip' | 'tell') => void }) {
    const router = useRouter();
    const toast = useToast();
    const [text, setText] = useState('');
    const [busy, setBusy] = useState(false);
    const ready = text.trim().length >= 12;

    const build = async () => {
        if (!ready || busy) return;
        setBusy(true);
        try {
            const told = demo ? DEMO_TOLD : (await readTold(text.trim())).told;
            const res = await createReplayReel(told);
            if (!res.id) throw new Error(res.error ?? 'Couldn’t make the replay.');
            router.push(`/reels/${res.id}/edit`);
        } catch (e) {
            toast({ kind: 'error', message: e instanceof Error ? e.message : 'Couldn’t read the hand.' });
            setBusy(false);
        }
    };

    return (
        <section className={`${styles.zone} ${styles.tellZone}`} aria-label="New hand reel">
            <SourceTabs source="tell" onSource={onSource} />
            <div className="stack gap-6">
                <h2 className={styles.zoneTitle}>Tell the hand</h2>
                <p className={styles.zoneText}>Type it or paste a hand history. We build the table and replay every action, and show you anything we had to assume.</p>
            </div>
            <textarea
                className={`input ${styles.tellText}`} value={text} onChange={(e) => setText(e.target.value)} maxLength={2000}
                placeholder="HJ opens, I call 66 in the BB. Flop A72 rainbow, I check, HJ bets 3/4 pot…" aria-label="The hand, in your words"
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void build(); }}
            />
            <div className="row gap-10" style={{ flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-primary" disabled={!ready || busy} onClick={() => void build()}>
                    <Icon name="wand" />{busy ? 'Reading the hand…' : 'Build the replay'}
                </button>
                {!text ? <button type="button" className="btn btn-secondary" onClick={() => setText(EXAMPLE)}>Try an example</button> : null}
                <span className={styles.formats}>Positions, cards, the board and the betting · {text.length}/2,000</span>
            </div>
        </section>
    );
}

function ClipCard({ autoOpen, onSource }: { autoOpen: boolean; onSource: (s: 'clip' | 'tell') => void }) {
    const uploads = useUploads();
    const router = useRouter();
    const zone = useRef<HTMLElement>(null);
    useEffect(() => showInline(), []);

    useEffect(() => {
        if (!autoOpen) return;
        // After this commit's effects: the uploader, mounted after the page, listens from then on.
        const t = setTimeout(() => {
            fire(SHELL_EVENTS.upload);
            const el = zone.current;
            el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            if (el) el.dataset.flash = 'on';
            router.replace('/', { scroll: false });
        }, 0);
        return () => clearTimeout(t);
    }, [autoOpen, router]);

    const busy = uploads.jobs.length > 0;
    const heading = busy ? uploadsHeading(uploads.jobs) : null;
    const active = hasActiveJobs(uploads.jobs);

    return (
        <section ref={zone} className={styles.zone} aria-label="New hand reel">
            {uploads.notices.length ? <UploadList jobs={[]} notices={uploads.notices} /> : null}
            {busy ? null : <SourceTabs source="clip" onSource={onSource} />}
            <div className={styles.zoneBody}>
                <span className={styles.zoneTile}><Icon name="upload" /></span>
                <div className="grow stack gap-12" style={{ minWidth: 0 }}>
                    <div className="stack gap-6">
                        <span className="overline">{heading?.overline ?? 'New hand reel'}</span>
                        <h2 className={styles.zoneTitle}>{heading?.title ?? <><span className="hide-phone">Drop a hand clip here</span><span className={styles.onPhone}>Upload a hand clip</span></>}</h2>
                        <p className={styles.zoneText}>
                            {heading?.body ?? 'We read both hands, the board and the equity on every street. You check the cards, we cut the reel for Reels, Shorts and TikTok.'}
                        </p>
                    </div>
                    {busy ? <UploadList jobs={uploads.jobs} notices={[]} /> : null}
                    {active ? null : (
                        <>
                            <div className="row gap-10" style={{ flexWrap: 'wrap' }}>
                                <button type="button" className={`btn btn-primary ${styles.choose}`} onClick={() => fire(SHELL_EVENTS.upload)}>
                                    <Icon name="upload" /> {busy ? 'Choose another video' : 'Choose a video'}
                                </button>
                            </div>
                            <div className={styles.steps}>
                                <span className={styles.step}><b>1</b> Upload</span>
                                <span className={styles.step}><b>2</b> Check cards</span>
                                <span className={styles.step}><b>3</b> Post</span>
                                <span className={styles.formats}>MP4, MOV or WebM · up to 5 min · 250 MB</span>
                            </div>
                        </>
                    )}
                </div>
            </div>
        </section>
    );
}
