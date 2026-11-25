'use client';

// src/components/studio/ReelsLibrary.tsx
//
// The Reels library's grid (Figma "Web · Reels", 252:4169; images 382:6268):
// reel cards and image cards (Stack stories, Stack updates) in their groups,
// each with hover actions (a reel: Open in editor, Duplicate, Download once
// exported, Delete; an image: View, Download, Delete), a select box, and the
// floating bar for what's selected (Download, Move to tournament, Duplicate,
// Delete; moving and duplicating are for reels, and act on the reels picked).
// On a touch screen there's no hover: a tap on the preview opens the editor
// (or the image) and the rest goes through the select box and the bar
// (Library.module.css). The writes are Server Actions in
// app/(studio)/reels/actions.ts; the page refreshes itself when they revalidate.

import Link from 'next/link';
import { useCallback, useEffect, useState, useTransition } from 'react';
import { Icon } from '@/components/ui/Icon';
import { Dialog, useToast } from '@/components/ui/client';
import type { ReelDraft } from '@/lib/reel/types';
import type { LibraryStill } from '@/lib/stills';
import { deleteReels, deleteStills, downloadLinks, duplicateReels, moveReels, stillLinks, type ActionResult } from '@/app/(studio)/reels/actions';
import { ReelCard, type MetaTone } from './ReelCard';
import { StillCard } from './StillCard';
import { StillViewer } from './StillViewer';
import styles from './Library.module.css';

type Meta = { text: string; tone: MetaTone };
export type LibraryItem = { kind: 'reel'; reel: ReelDraft; meta: Meta } | { kind: 'still'; still: LibraryStill; meta: Meta };

export interface LibraryGroup {
    label: string | null;
    items: LibraryItem[];
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** Selection keys: a reel's id, or an image's id after "still:". */
const keyOf = (i: LibraryItem) => (i.kind === 'reel' ? i.reel.id : `still:${i.still.id}`);
const split = (keys: string[]) => ({
    reels: keys.filter((k) => !k.startsWith('still:')),
    stills: keys.filter((k) => k.startsWith('still:')).map((k) => k.slice(6)),
});
/** "2 reels and 1 image", "this reel", "3 images". */
function what(keys: string[], one = false): string {
    const { reels, stills } = split(keys);
    if (one && keys.length === 1) return reels.length ? 'this reel' : 'this image';
    return [reels.length ? plural(reels.length, 'reel') : null, stills.length ? plural(stills.length, 'image') : null].filter(Boolean).join(' and ');
}

async function both(reels: string[], stills: string[], forReels: (ids: string[]) => Promise<ActionResult>, forStills: (ids: string[]) => Promise<ActionResult>): Promise<ActionResult> {
    const results = await Promise.all([reels.length ? forReels(reels) : null, stills.length ? forStills(stills) : null]);
    return { error: results.find((r) => r?.error)?.error ?? null };
}

export function ReelsLibrary({ groups, events }: { groups: LibraryGroup[]; events: { id: string; name: string }[] }) {
    const toast = useToast();
    const [picked, setPicked] = useState<string[]>([]);
    const [deleting, setDeleting] = useState<string[] | null>(null);
    const [moving, setMoving] = useState<string[] | null>(null);
    const [moveTo, setMoveTo] = useState('');
    const [viewing, setViewing] = useState<LibraryStill | null>(null);
    const [pending, start] = useTransition();

    const listed = new Map(groups.flatMap((g) => g.items.map((i) => [keyOf(i), i] as const)));
    // Anything deleted or filtered away drops out of the selection.
    const selected = picked.filter((k) => listed.has(k));
    const picks = split(selected);
    const anyDownload = picks.stills.length > 0 || picks.reels.some((id) => { const i = listed.get(id); return i?.kind === 'reel' && !!i.reel.exportPath; });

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

    const download = (keys: string[]) => start(async () => {
        const { reels, stills } = split(keys);
        const [a, b] = await Promise.all([reels.length ? downloadLinks(reels) : null, stills.length ? stillLinks(stills) : null]);
        const r = { error: a?.error ?? b?.error ?? null, links: [...(a?.links ?? []), ...(b?.links ?? [])], skipped: (a?.skipped ?? 0) + (b?.skipped ?? 0) };
        if (!r.links.length && r.error) { toast({ kind: 'error', message: r.error }); return; }
        // The links answer with Content-Disposition: attachment, so following one downloads without leaving the page.
        r.links.forEach((l, i) => setTimeout(() => {
            const a = document.createElement('a');
            a.href = l.url;
            a.rel = 'noopener';
            document.body.appendChild(a);
            a.click();
            a.remove();
        }, i * 400));
        const n = stills.length && !reels.length ? plural(r.links.length, 'image') : stills.length ? plural(r.links.length, 'file') : plural(r.links.length, 'reel');
        toast({ kind: 'success', message: r.skipped ? `Downloading ${n}. ${r.skipped} isn’t exported yet.` : `Downloading ${n}` });
    });

    const remove = (keys: string[]) => {
        const { reels, stills } = split(keys);
        run(() => both(reels, stills, deleteReels, deleteStills), keys.length === 1 ? 'Deleted' : `Deleted ${what(keys)}`);
    };
    const toDelete = deleting ? split(deleting) : null;

    return (
        <>
            {groups.map((g) => (
                <section key={g.label ?? 'all'} className="stack gap-14" aria-label={g.label ?? 'Reels'}>
                    {g.label ? <h2 className="h-4" style={{ fontSize: 17 }}>{g.label}</h2> : null}
                    <div className={styles.grid}>
                        {g.items.map((item) => {
                            const key = keyOf(item);
                            const isPicked = selected.includes(key);
                            const title = item.kind === 'reel' ? item.reel.title : item.still.title;
                            const corner = (
                                <button type="button" className={styles.check} aria-pressed={isPicked} aria-label={isPicked ? `Deselect ${title}` : `Select ${title}`} onClick={() => toggle(key)}>
                                    {isPicked ? <Icon name="check" /> : null}
                                </button>
                            );
                            if (item.kind === 'still') {
                                const still = item.still;
                                return (
                                    <div key={key} className={styles.item} data-picking={selected.length > 0 || undefined}>
                                        <StillCard
                                            still={still}
                                            meta={item.meta}
                                            onOpen={() => setViewing(still)}
                                            selected={isPicked}
                                            corner={corner}
                                            actions={
                                                <div className={styles.actions}>
                                                    <button type="button" className={styles.open} onClick={() => setViewing(still)}><Icon name="maximize" /> View</button>
                                                    <div className="row gap-8">
                                                        <button type="button" className={styles.round} title="Download" aria-label={`Download ${title}`} disabled={pending} onClick={() => download([key])}><Icon name="download" /></button>
                                                        <button type="button" className={styles.round} title="Delete" aria-label={`Delete ${title}`} disabled={pending} onClick={() => setDeleting([key])}><Icon name="trash" /></button>
                                                    </div>
                                                </div>
                                            }
                                        />
                                    </div>
                                );
                            }
                            const reel = item.reel;
                            const href = `/reels/${reel.id}/edit`;
                            return (
                                <div key={key} className={styles.item} data-picking={selected.length > 0 || undefined}>
                                    <ReelCard
                                        reel={reel}
                                        meta={item.meta}
                                        href={href}
                                        selected={isPicked}
                                        corner={corner}
                                        actions={
                                            <div className={styles.actions}>
                                                <Link href={href} className={styles.open}><Icon name="type" /> Open in editor</Link>
                                                <div className="row gap-8">
                                                    <button type="button" className={styles.round} title="Duplicate" aria-label={`Duplicate ${title}`} disabled={pending} onClick={() => run(() => duplicateReels([reel.id]), 'Duplicated')}><Icon name="copy" /></button>
                                                    {reel.exportPath ? <button type="button" className={styles.round} title="Download" aria-label={`Download ${title}`} disabled={pending} onClick={() => download([key])}><Icon name="download" /></button> : null}
                                                    <button type="button" className={styles.round} title="Delete" aria-label={`Delete ${title}`} disabled={pending} onClick={() => setDeleting([key])}><Icon name="trash" /></button>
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
                <div className={styles.bulk} role="toolbar" aria-label="Selected">
                    <span className={styles.bulkCount}>{selected.length} selected</span>
                    <span className={styles.bulkRule} />
                    {anyDownload ? <button type="button" className={styles.bulkBtn} aria-label="Download" disabled={pending} onClick={() => download(selected)}><Icon name="download" /><span className={styles.bulkLabel}>Download</span></button> : null}
                    {picks.reels.length ? (
                        <>
                            <button type="button" className={styles.bulkBtn} aria-label="Move to tournament" disabled={pending || !events.length} onClick={() => { setMoveTo(''); setMoving(picks.reels); }}><Icon name="trophy" /><span className={styles.bulkLabel}>Move to tournament</span></button>
                            <button type="button" className={styles.bulkBtn} aria-label="Duplicate" disabled={pending} onClick={() => run(() => duplicateReels(picks.reels), `Duplicated ${plural(picks.reels.length, 'reel')}`)}><Icon name="copy" /><span className={styles.bulkLabel}>Duplicate</span></button>
                        </>
                    ) : null}
                    <button type="button" className={`${styles.bulkBtn} ${styles.bulkDanger}`} aria-label="Delete" disabled={pending} onClick={() => setDeleting(selected)}><Icon name="trash" /><span className={styles.bulkLabel}>Delete</span></button>
                    <button type="button" className={styles.bulkBtn} aria-label="Clear selection" onClick={clear}><Icon name="x" /></button>
                </div>
            ) : null}

            <Dialog open={!!deleting} onClose={() => setDeleting(null)} width={440} label="Delete">
                <div className="dialog-head"><h2 className="h-3 grow">Delete {deleting ? what(deleting, true) : ''}?</h2></div>
                <p className="body-s" style={{ padding: '0 24px 20px', fontSize: 14, color: 'var(--text-2)' }}>
                    {toDelete?.reels.length ? (toDelete.reels.length === 1 ? 'The reel and its export go for good. The original clip stays in your account’s storage.' : 'The reels and their exports go for good. The original clips stay in your account’s storage.') : null}
                    {toDelete?.reels.length && toDelete.stills.length ? ' ' : null}
                    {toDelete?.stills.length ? `${toDelete.stills.length === 1 ? 'The image goes' : 'The images go'} from your library. Copies you saved to your phone stay.` : null}
                </p>
                <div className="dialog-foot">
                    <span className="grow" />
                    <button type="button" className="btn btn-ghost" onClick={() => setDeleting(null)}>Cancel</button>
                    <button
                        type="button"
                        className="btn btn-danger"
                        disabled={pending}
                        onClick={() => { const list = deleting ?? []; setDeleting(null); remove(list); }}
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

            <StillViewer still={viewing} onClose={() => setViewing(null)} onDelete={(still) => { setViewing(null); setDeleting([`still:${still.id}`]); }} />
        </>
    );
}
