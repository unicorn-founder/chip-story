'use client';

// src/components/editor/ExportDialog.tsx
//
// Export (Figma 234:650 → Rendering 248:2390 → Ready 233:512, or The render
// stopped 248:3021). Before: the checks — cards, safe area (with Fix it), the
// clip's sound — and the quality (1080p; 4K later). Then the render: on the backend, to MP4 whatever the
// browser (./export.ts renderOnServer), or in this tab in real time in demo
// mode, which has no backend; the dialog can close while it runs ("Keep
// editing") and the top bar's Export shows the progress. The file goes to
// reel-exports (the backend stores it itself), the row gets export_path and
// exported_at, and the Ready page opens with the download. A failure keeps the reel and every edit and gives a report id.
//
// The Free plan gets one export, with the watermark: the dialog says so before
// it starts, and once it's used (the backend's usage, asked each time the
// dialog opens, or the render's own 429) Export gives way to Go Pro.
//
// A guest (app/try) can't export: the dialog asks for a free account instead,
// which keeps this reel and every edit (app/signup, guest mode) and comes back
// here to export it.

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Dialog, useCopy, useToast } from '@/components/ui/client';
import { Icon } from '@/components/ui/Icon';
import { clock } from '@/lib/reel/hand';
import { cardDesign, drawFrame, onImageLoad, reelLength, type RenderDraft } from '@/lib/reel/render';
import { cardAudio } from '@/lib/reel/end-card';
import { ALL_ZONE_PLATFORMS, hitText, platformList } from '@/lib/reel/platforms';
import { markExported } from '@/app/(editor)/actions';
import { BackendCallError } from '@/lib/backend';
import { forgetUsage, usedUp, useUsage } from '@/lib/usage';
import { GoProLink, UpgradeNote, UpgradePanel } from '@/components/ui/Upgrade';
import { Cancelled, probeSound, renderOnServer, renderReel, sizeMb } from './export';
import { layerName, type SafeIssue } from './safe';
import { saveBlob } from './SaveVideo';
import { targetLabel, type CardTarget } from './HandPanel';
import type { EditorProfile } from './Editor';
import type { Player } from './player';
import styles from './editor.module.css';

type Stage = 'prepare' | 'encode' | 'save';
const STAGE_NAME: Record<Stage, string> = { prepare: 'preparing', encode: 'encoding', save: 'saving' };

interface Failure { id: string; at: number; percent: number; stage: Stage; message: string }

export function ExportDialog({ open, onClose, reelId, title, demo, pro, guest = false, online, draft, profile, player, clipUrl, issues, unsure, onFix, onCheckCard, onProgress }: {
    open: boolean;
    onClose: () => void;
    reelId: string;
    viewerId: string;
    title: string;
    demo: boolean;
    /** Pro (paid); false is the Free plan and its one export. */
    pro: boolean;
    /** Trying the studio without an account: exporting needs one. */
    guest?: boolean;
    online: boolean;
    draft: RenderDraft;
    profile: EditorProfile;
    player: Player;
    clipUrl: string | null;
    issues: SafeIssue[];
    unsure: { where: 'near' | 'far' | 'board'; index: number; guess: string | null }[];
    onFix: (i: SafeIssue) => void;
    onCheckCard: (t: CardTarget) => void;
    onProgress: (f: number | null) => void;
}) {
    const router = useRouter();
    const toast = useToast();
    const copy = useCopy();
    const [phase, setPhase] = useState<'check' | 'rendering' | 'failed'>('check');
    const [stage, setStage] = useState<Stage>('prepare');
    const [percent, setPercent] = useState(0);
    const [startedAt, setStartedAt] = useState(0);
    /** Seconds left by how fast the server has gone so far; null until there's enough to tell (and in demo mode, which runs in real time). */
    const [eta, setEta] = useState<number | null>(null);
    const [failure, setFailure] = useState<Failure | null>(null);
    const [sound, setSound] = useState<{ src: string; has: boolean | null } | null>(null);
    const job = useRef<{ cancel: () => void } | null>(null);
    const progress = useRef({ percent: 0, stage: 'prepare' as Stage });
    const total = reelLength(draft, draft.clipDuration ?? 20, profile);
    // The Free plan's one export: asked again each time the dialog opens. The backend has the last word either way.
    const usage = useUsage(!pro && !demo && !guest, open);
    const free = !pro && !demo && usage?.plan !== 'pro';
    /** The render was turned down because the free export is used: the backend's words. */
    const [limitHit, setLimitHit] = useState<string | null>(null);
    const spent = limitHit != null || (free && usedUp(usage, 'export'));

    // Whether the clip has sound, once per clip, when the dialog first opens.
    useEffect(() => {
        if (!open || !clipUrl || sound?.src === clipUrl) return;
        let gone = false;
        void probeSound(clipUrl).then((has) => { if (!gone) setSound({ src: clipUrl, has }); });
        return () => { gone = true; };
    }, [open, clipUrl, sound]);

    // Leaving the editor stops a render that's still running, and closing the tab asks first.
    useEffect(() => {
        const running = job;
        return () => running.current?.cancel();
    }, []);
    useEffect(() => {
        if (phase !== 'rendering') return;
        const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [phase]);

    const start = async () => {
        if (!online) { toast({ kind: 'error', message: 'You’re offline. Export waits until you’re back.' }); return; }
        if (spent) return;
        // Demo mode renders in this tab. Sound can only start from a click, so its audio graph is made here, before anything async: the clip's sound and the end card's music both go through it.
        const audio = demo && typeof AudioContext !== 'undefined' ? new AudioContext() : null;
        const snapshot = { draft, profile, title };
        setPhase('rendering');
        setFailure(null);
        setPercent(0);
        const began = Date.now();
        setStartedAt(began);
        setEta(null);
        progress.current = { percent: 0, stage: 'prepare' };
        const report = (p: number) => {
            const pct = Math.floor(p * 100);
            if (pct === progress.current.percent) return;
            progress.current.percent = pct;
            setPercent(pct);
            if (!demo && pct >= 3) setEta(Math.round((((Date.now() - began) / 1000) * (100 - pct)) / pct));
            onProgress(p);
        };
        const enter = (s: Stage) => { progress.current.stage = s; setStage(s); };
        try {
            if (!demo) {
                const j = renderOnServer({ reelId, draft: snapshot.draft, profile: snapshot.profile, clipUrl, onProgress: report, onStage: enter });
                job.current = j;
                const { path } = await j.done;
                if (!pro) forgetUsage();
                enter('save');
                const res = await markExported(reelId, path, null);
                if (!res.ok) throw new Error(res.error);
                router.push(`/reels/${reelId}/ready`);
                return;
            }
            const j = renderReel({ draft: snapshot.draft, profile: snapshot.profile, src: clipUrl, audio, onProgress: report, onStage: enter });
            job.current = j;
            const rendered = await j.done;
            {
                // On a phone Save opens the share sheet (Save Video, or straight into TikTok); elsewhere it downloads.
                toast({
                    kind: 'success', message: 'Rendered. Demo mode doesn’t save exports.',
                    action: { label: 'Download', run: () => { void saveBlob(rendered.blob, `reel.${rendered.format.ext}`); } },
                });
                setPhase('check');
                onClose();
            }
        } catch (e) {
            if (e instanceof Cancelled) { setPhase('check'); return; }
            // Out of free exports: not a failure, the way to Pro.
            if (e instanceof BackendCallError && e.upgrade) { forgetUsage(); setLimitHit(e.message); setPhase('check'); return; }
            console.error('[web] export failed', e);
            const at = Date.now();
            setFailure({ id: `render-${(at % 0xffffff).toString(16).padStart(6, '0')}`, at, percent: progress.current.percent, stage: progress.current.stage, message: e instanceof Error ? e.message : 'Something went wrong.' });
            setPhase('failed');
        } finally {
            job.current = null;
            onProgress(null);
            void audio?.close().catch(() => {});
        }
    };

    const cancel = () => { job.current?.cancel(); };
    const close = () => { if (phase === 'failed') setPhase('check'); onClose(); };

    // The checks.
    const told = draft.read?.flags.includes('told');
    // The end card's music and sounds go in after the clip, whatever the clip has.
    const cardSound = draft.doc.endCard && cardAudio(cardDesign(draft.doc, profile)).length > 0;
    const bad = [...new Set(issues.flatMap((i) => i.platforms))];
    const fits = ALL_ZONE_PLATFORMS.filter((p) => !bad.includes(p));
    const first = issues[0];
    const left = Math.max(1, eta ?? Math.round(total * (1 - percent / 100)));

    return (
        <Dialog open={open} onClose={phase === 'rendering' ? onClose : close} width={700} label="Export reel">
            <div className="dialog-head">
                <div className="grow stack gap-4">
                    <h2 className="h-2">{phase === 'check' ? 'Export reel' : phase === 'rendering' ? 'Rendering your reel' : 'The render stopped'}</h2>
                    <span className="body-s">{title} · {clock(total)}</span>
                </div>
                <button type="button" className="icon-btn" aria-label={phase === 'rendering' ? 'Keep editing' : 'Close'} onClick={phase === 'rendering' ? onClose : close}><Icon name="x" /></button>
            </div>
            <div className={styles.exportBody}>
                <Thumb draft={draft} profile={profile} player={player} total={total} />
                {phase === 'check' && guest ? (
                    <div className="stack gap-16 grow">
                        <UpgradePanel title="Create a free account to export" points={['Your reel and every edit come with you', 'Your first export is free', 'Takes a few seconds: Apple, Google or email']}>
                            You’re trying PokerCreator.ai as a guest. Make it yours to export this reel.
                        </UpgradePanel>
                    </div>
                ) : phase === 'check' && spent ? (
                    <div className="stack gap-16 grow">
                        <UpgradePanel title="Your free reel is used">
                            {limitHit ?? 'Free comes with one exported reel. Go Pro to export this one, and every reel after it, without the watermark.'}
                        </UpgradePanel>
                        <span className="body-s">Your edits stay. Keep working on this reel; it exports as soon as you’re on Pro.</span>
                    </div>
                ) : phase === 'check' ? (
                    <div className="stack gap-16 grow">
                        {free ? <UpgradeNote>Your free reel — exported with the Poker Creator watermark.</UpgradeNote> : null}
                        <div className="stack gap-8">
                            <span className={styles.exportLabel}>Quality</span>
                            <div className="row gap-10">
                                <div className="seg">
                                    <button type="button" aria-pressed>1080p</button>
                                    <button type="button" disabled title="4K export comes later">4K <span className="badge">Later</span></button>
                                </div>
                            </div>
                            <span className="num body-s">9:16 · 1080×1920 · 30 fps · about {sizeMb(total)} MB</span>
                        </div>
                        <div className="stack gap-8">
                            <span className={styles.exportLabel}>Before you export</span>
                            <div className={styles.checks}>
                                {unsure.length ? (
                                    <Check tone="amber" title={`${unsure.length === 1 ? 'One card isn’t' : `${unsure.length} cards aren’t`} checked`} detail={`Is ${targetLabel(draft.read!, unsure[0])} the ${unsure[0].guess ?? '?'}? The read wasn’t sure.`}
                                        action={<button type="button" className="btn btn-secondary btn-s" onClick={() => onCheckCard(unsure[0])}>Check it</button>} />
                                ) : (
                                    <Check tone="ok" title="Cards checked" detail={told ? 'From what you told us' : 'Both hands and the board'} />
                                )}
                                {issues.length ? (
                                    <Check tone="amber" title={fits.length ? `Fits ${platformList(fits)}, not ${platformList(bad)}` : `Covered on ${platformList(bad)}`}
                                        detail={`${layerName(first.layer)} sits under the ${hitText(first.hits)} at ${clock(first.layer.from)}.${issues.length > 1 ? ` And ${issues.length - 1} more.` : ''}`}
                                        action={<button type="button" className="btn btn-secondary btn-s" onClick={() => issues.forEach(onFix)}>Fix it</button>} />
                                ) : (
                                    <Check tone="ok" title="Fits TikTok, Reels and Shorts" detail="Text and the hand are clear of every app’s buttons" />
                                )}
                                {!clipUrl ? (
                                    cardSound
                                        ? <Check tone="ok" title="End card music goes in" detail="There’s no clip sound; your end card’s music and sounds play at the end." />
                                        : <Check tone="info" title="No clip sound" detail="There’s no clip on this reel, so it renders silent." />
                                ) : sound?.src === clipUrl && sound.has === false ? (
                                    <Check tone="amber" title="The clip has no sound" detail={cardSound ? 'Only your end card’s music and sounds are heard, at the end.' : 'The reel will be silent. Add a sound in the app when you post.'} />
                                ) : (
                                    <Check tone="ok" title={sound?.has ? 'The clip has sound' : 'Clip sound goes in'} detail={cardSound ? 'The clip’s own audio, then your end card’s music' : 'The clip’s own audio, as filmed'} />
                                )}
                            </div>
                        </div>
                    </div>
                ) : phase === 'rendering' ? (
                    <div className="stack gap-14 grow">
                        <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
                            <div className="row gap-8">
                                <span className="grow" style={{ fontSize: 14, fontWeight: 600 }}>{stage === 'prepare' ? 'Preparing the clip' : stage === 'encode' ? 'Encoding 1080p' : 'Saving to your library'}</span>
                                <span className="num text-3" style={{ fontSize: 12 }}>{percent}%</span>
                            </div>
                            <div className="track"><div className="bar" style={{ width: `${percent}%` }} /></div>
                        </div>
                        <span className="body-s">{stage === 'encode' ? `About ${left} second${left === 1 ? '' : 's'} left` : stage === 'prepare' ? 'Loading the clip…' : 'Almost there'}</span>
                        <ol className={styles.steps}>
                            <Step state={stage === 'prepare' ? 'active' : 'done'} title="Clip loaded" />
                            <Step state={stage === 'prepare' ? 'todo' : stage === 'encode' ? 'active' : 'done'} title="Drawing overlays and encoding 1080p" />
                            <Step state={stage === 'prepare' ? 'todo' : 'done'} title={clipUrl ? (cardSound ? 'Clip sound and end card music mixed in' : 'Clip sound mixed in') : (cardSound ? 'End card music mixed in' : 'No clip sound')} />
                            <Step state={stage === 'save' ? 'active' : 'todo'} title="Saving to your library" />
                        </ol>
                        <div className={styles.infoBox}>
                            <Icon name="info" />
                            <div className="stack">
                                <b>Keep this tab open</b>
                                {demo
                                    ? <span>Demo mode renders here in your browser, in real time, and pauses while the tab is in the background. You can keep editing; changes go into your next export.</span>
                                    : <span>It renders as MP4 on our servers, faster than the reel runs. The tab can sit in the background, and you can keep editing; changes go into your next export.</span>}
                            </div>
                        </div>
                    </div>
                ) : failure ? (
                    <div className="stack gap-14 grow">
                        <div className={styles.failBox} role="alert">
                            <Icon name="alert-circle" />
                            <div className="stack">
                                <b>Stopped at {failure.percent}% · {STAGE_NAME[failure.stage]}</b>
                                <span>{failure.message} Your reel and every edit are safe.</span>
                            </div>
                        </div>
                        <p className="body-s">Trying again usually works. If it stops twice, send us the report id and we’ll look at this reel ourselves.</p>
                        <div className={styles.reportLine}>
                            <span className="text-3">Report ID</span>
                            <span className="num grow">{failure.id} · {new Date(failure.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })}</span>
                            <button type="button" className="link" onClick={() => void copy(`${failure.id} · reel ${reelId} · ${new Date(failure.at).toISOString()} · ${failure.stage} at ${failure.percent}% · ${failure.message}`, 'Report copied')}>Copy</button>
                        </div>
                    </div>
                ) : null}
            </div>
            <div className="dialog-foot">
                {phase === 'check' && guest ? (
                    <>
                        <span className="grow" />
                        <button type="button" className="btn btn-secondary" onClick={close}>Not now</button>
                        <Link className="btn btn-primary" href={`/signup?next=${encodeURIComponent(`/reels/${reelId}/edit`)}`}>Create free account</Link>
                    </>
                ) : phase === 'check' && spent ? (
                    <>
                        <span className="grow" />
                        <button type="button" className="btn btn-secondary" onClick={close}>Not now</button>
                        <GoProLink className="btn btn-primary">Go Pro</GoProLink>
                    </>
                ) : phase === 'check' ? (
                    <>
                        <span className="body-s grow">{demo ? `Renders in real time — about ${clock(total)}. Keep this tab open.` : 'Renders as MP4, faster than the reel runs. Keep this tab open.'}</span>
                        <button type="button" className="btn btn-secondary" onClick={close}>Cancel</button>
                        <button type="button" className="btn btn-primary" onClick={() => void start()} disabled={!online}><Icon name="download" />Export reel</button>
                    </>
                ) : phase === 'rendering' ? (
                    <>
                        <span className="body-s grow">Started <Elapsed since={startedAt} /> ago</span>
                        <button type="button" className="btn btn-secondary" onClick={cancel}>Cancel export</button>
                        <button type="button" className="btn btn-primary" onClick={onClose}>Keep editing</button>
                    </>
                ) : (
                    <>
                        <span className="grow" />
                        <button type="button" className="btn btn-secondary" onClick={close}>Back to editor</button>
                        <button type="button" className="btn btn-primary" onClick={() => void start()}><Icon name="refresh" />Try again</button>
                    </>
                )}
            </div>
        </Dialog>
    );
}

function Elapsed({ since }: { since: number }) {
    const now = useSyncExternalStore(
        (fn) => { const id = setInterval(fn, 1000); return () => clearInterval(id); },
        () => Math.floor(Date.now() / 1000),
        () => 0,
    );
    return <>{clock(since && now ? Math.max(0, now - since / 1000) : 0)}</>;
}

function Check({ tone, title, detail, action }: { tone: 'ok' | 'amber' | 'info'; title: string; detail: string; action?: ReactNode }) {
    return (
        <div className={styles.check} data-tone={tone}>
            <span className={styles.checkMark}>{tone === 'ok' ? <Icon name="check" /> : tone === 'amber' ? '!' : <Icon name="info" />}</span>
            <div className="grow stack">
                <b>{title}</b>
                <span>{detail}</span>
            </div>
            {action}
        </div>
    );
}

function Step({ state, title }: { state: 'done' | 'active' | 'todo'; title: string }) {
    return (
        <li className={styles.step} data-state={state}>
            <span className={styles.stepDot}>{state === 'done' ? <Icon name="check" /> : state === 'active' ? <span className="spinner" /> : null}</span>
            <span className={styles.stepTitle}>{title}</span>
        </li>
    );
}

/** The reel at the playhead, small. */
function Thumb({ draft, profile, player, total }: { draft: RenderDraft; profile: EditorProfile; player: Player; total: number }) {
    const canvas = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const c = canvas.current;
        const ctx = c?.getContext('2d');
        if (!c || !ctx) return;
        const t = player.t < player.clip ? player.t : Math.min(1.2, player.clip / 2);
        const draw = () => drawFrame(ctx, { draft, profile, t, video: player.frame(), scale: c.width / 1080 });
        draw();
        return onImageLoad(draw);
    }, [draft, profile, player]);
    return (
        <div className={styles.thumb}>
            <canvas ref={canvas} width={344} height={612} aria-hidden />
            <span className="num">{clock(total)}</span>
        </div>
    );
}
