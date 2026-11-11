'use client';

// src/components/studio/ReelsLibrary.tsx
//
// The Reels library's grid (Figma "Web · Reels", 252:4169): reel cards in
// their groups, each with hover actions (Open in editor, Duplicate, Download
// once exported, Delete), a select box, and the floating bar for what's
// selected (Download, Move to tournament, Duplicate, Delete). On a touch
// screen there's no hover: a tap on the preview opens the editor and the rest
// goes through the select box and the bar (Library.module.css). The writes are
// Server Actions in app/(studio)/reels/actions.ts; the page refreshes itself
// when they revalidate.

import Link from 'next/link';
import { useCallback, useEffect, useState, useTransition } from 'react';
import { Icon } from '@/components/ui/Icon';
import { Dialog, useToast } from '@/components/ui/client';
import type { ReelDraft } from '@/lib/reel/types';
import { deleteReels, downloadLinks, duplicateReels, moveReels, type ActionResult } from '@/app/(studio)/reels/actions';
import { ReelCard, type MetaTone } from './ReelCard';
import styles from './Library.module.css';

export interface LibraryGroup {
    label: string | null;
    items: { reel: ReelDraft; meta: { text: string; tone: MetaTone } }[];
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function ReelsLibrary({ groups, events }: { groups: LibraryGroup[]; events: { id: string; name: string }[] }) {
    const toast = useToast();
    const [picked, setPicked] = useState<string[]>([]);
    const [deleting, setDeleting] = useState<string[] | null>(null);
    const [moving, setMoving] = useState<string[] | null>(null);
    const [moveTo, setMoveTo] = useState('');
    const [pending, start] = useTransition();

    const listed = new Map(groups.flatMap((g) => g.items.map((i) => [i.reel.id, i.reel] as const)));
    // A reel deleted or filtered away drops out of the selection.
    const selected = picked.filter((id) => listed.has(id));
    const anyExported = selected.some((id) => listed.get(id)?.exportPath);

    const toggle = (id: string) => setPicked((all) => (all.includes(id) ? all.filter((x) => x !== id) : [...all, id]));
    const clear = useCallback(() => setPicked([]), []);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') clear(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [clear]);

    const run = (action: () => Promise<ActionResult>, ok: string) => start(async () => {
        const r = await action();
        if (r.error) { toast({ kind: 'error', message: r.error }); return; }
        toast({ kind: 'success', message: ok });
        clear();
    });

    const download = (reelIds: string[]) => start(async () => {
        const r = await downloadLinks(reelIds);
        if (r.error) { toast({ kind: 'error', message: r.error }); return; }
        // The links answer with Content-Disposition: attachment, so following one downloads without leaving the page.
        r.links.forEach((l, i) => setTimeout(() => {
            const a = document.createElement('a');
            a.href = l.url;
            a.rel = 'noopener';
            document.body.appendChild(a);
            a.click();
            a.remove();
        }, i * 400));
        toast({ kind: 'success', message: r.skipped ? `Downloading ${plural(r.links.length, 'reel')}. ${r.skipped} isn’t exported yet.` : `Downloading ${plural(r.links.length, 'reel')}` });
    });

    return (
        <>
            {groups.map((g) => (
                <section key={g.label ?? 'all'} className="stack gap-14" aria-label={g.label ?? 'Reels'}>
                    {g.label ? <h2 className="h-4" style={{ fontSize: 17 }}>{g.label}</h2> : null}
                    <div className={styles.grid}>
                        {g.items.map(({ reel, meta }) => {
                            const isPicked = selected.includes(reel.id);
                            const href = `/reels/${reel.id}/edit`;
                            return (
                                <div key={reel.id} className={styles.item} data-picking={selected.length > 0 || undefined}>
                                    <ReelCard
                                        reel={reel}
                                        meta={meta}
                                        href={href}
                                        selected={isPicked}
                                        corner={
                                            <button type="button" className={styles.check} aria-pressed={isPicked} aria-label={isPicked ? `Deselect ${reel.title}` : `Select ${reel.title}`} onClick={() => toggle(reel.id)}>
                                                {isPicked ? <Icon name="check" /> : null}
                                            </button>
                                        }
                                        actions={
                                            <div className={styles.actions}>
                                                <Link href={href} className={styles.open}><Icon name="type" /> Open in editor</Link>
                                                <div className="row gap-8">
                                                    <button type="button" className={styles.round} title="Duplicate" aria-label={`Duplicate ${reel.title}`} disabled={pending} onClick={() => run(() => duplicateReels([reel.id]), 'Duplicated')}><Icon name="copy" /></button>
                                                    {reel.exportPath ? <button type="button" className={styles.round} title="Download" aria-label={`Download ${reel.title}`} disabled={pending} onClick={() => download([reel.id])}><Icon name="download" /></button> : null}
                                                    <button type="button" className={styles.round} title="Delete" aria-label={`Delete ${reel.title}`} disabled={pending} onClick={() => setDeleting([reel.id])}><Icon name="trash" /></button>
                                                </div>
                                            </div>
                                        }
                                    />
                                </div>
                            );
                        })}
                    </div>
                </section>
            ))}

            {selected.length ? (
                <div className={styles.bulk} role="toolbar" aria-label="Selected reels">
                    <span className={styles.bulkCount}>{selected.length} selected</span>
                    <span className={styles.bulkRule} />
                    {anyExported ? <button type="button" className={styles.bulkBtn} aria-label="Download" disabled={pending} onClick={() => download(selected)}><Icon name="download" /><span className={styles.bulkLabel}>Download</span></button> : null}
                    <button type="button" className={styles.bulkBtn} aria-label="Move to tournament" disabled={pending || !events.length} onClick={() => { setMoveTo(''); setMoving(selected); }}><Icon name="trophy" /><span className={styles.bulkLabel}>Move to tournament</span></button>
                    <button type="button" className={styles.bulkBtn} aria-label="Duplicate" disabled={pending} onClick={() => run(() => duplicateReels(selected), `Duplicated ${plural(selected.length, 'reel')}`)}><Icon name="copy" /><span className={styles.bulkLabel}>Duplicate</span></button>
                    <button type="button" className={`${styles.bulkBtn} ${styles.bulkDanger}`} aria-label="Delete" disabled={pending} onClick={() => setDeleting(selected)}><Icon name="trash" /><span className={styles.bulkLabel}>Delete</span></button>
                    <button type="button" className={styles.bulkBtn} aria-label="Clear selection" onClick={clear}><Icon name="x" /></button>
                </div>
            ) : null}

            <Dialog open={!!deleting} onClose={() => setDeleting(null)} width={440} label="Delete reels">
                <div className="dialog-head"><h2 className="h-3 grow">Delete {deleting?.length === 1 ? 'this reel' : plural(deleting?.length ?? 0, 'reel')}?</h2></div>
                <p className="body-s" style={{ padding: '0 24px 20px', fontSize: 14, color: 'var(--text-2)' }}>
                    {deleting?.length === 1 ? 'The reel and its export go for good.' : 'The reels and their exports go for good.'} The original clips stay in your account’s storage.
                </p>
                <div className="dialog-foot">
                    <span className="grow" />
                    <button type="button" className="btn btn-ghost" onClick={() => setDeleting(null)}>Cancel</button>
                    <button
                        type="button"
                        className="btn btn-danger"
                        disabled={pending}
                        onClick={() => { const list = deleting ?? []; setDeleting(null); run(() => deleteReels(list), list.length === 1 ? 'Deleted' : `Deleted ${plural(list.length, 'reel')}`); }}
                    >
                        <Icon name="trash" /> Delete
                    </button>
                </div>
            </Dialog>

            <Dialog open={!!moving} onClose={() => setMoving(null)} width={440} label="Move to tournament">
                <div className="dialog-head"><h2 className="h-3 grow">Move {plural(moving?.length ?? 0, 'reel')}</h2></div>
                <label className="field" style={{ padding: '0 24px 20px' }}>
                    <span className="label">Tournament</span>
                    <select className="input" value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
                        <option value="">No tournament</option>
                        {events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                    </select>
                </label>
                <div className="dialog-foot">
                    <span className="grow" />
                    <button type="button" className="btn btn-ghost" onClick={() => setMoving(null)}>Cancel</button>
                    <button
                        type="button"
                        className="btn btn-primary"
                        disabled={pending}
                        onClick={() => {
                            const list = moving ?? [];
                            const name = events.find((e) => e.id === moveTo)?.name;
                            setMoving(null);
                            run(() => moveReels(list, moveTo || null), name ? `Moved to ${name}` : 'Moved out of its tournament');
                        }}
                    >
                        Move
                    </button>
                </div>
            </Dialog>
        </>
    );
}
