'use client';

// src/components/studio/Uploader.tsx
//
// The clip uploader, mounted once by the Studio layout. It answers New reel
// and Upload clip (SHELL_EVENTS.upload) with a file picker, and turns the
// whole window into a drop target while files are dragged over it (Figma
// "Web · Studio — Dragging a clip"). Files go to the upload store, which checks
// them and runs the read (lib/reel/read-pipeline.ts).
//
// Progress shows in place on the Studio home's drop zone; on every other page
// in a small panel at the bottom right. When a read finishes the user is taken
// to the editor if they're still on the Studio home, and offered it otherwise.

import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Icon } from '@/components/ui/Icon';
import { useToast } from '@/components/ui/client';
import { SHELL_EVENTS } from '@/components/shell/events';
import { addFiles, clearFinished, dismiss, useUploads } from './upload-store';
import { UploadList, hasActiveJobs, uploadsHeading } from './UploadStatus';
import styles from './Uploader.module.css';

const ACCEPT = 'video/mp4,video/quicktime,video/webm,video/x-m4v,.mp4,.mov,.webm,.m4v';

type Drag = { count: number; photos: boolean };

export function Uploader({ events, free = false }: {
    events: { id: string; name: string }[];
    /** The Free plan: a drop checks the hand reads left before anything uploads. */
    free?: boolean;
}) {
    const router = useRouter();
    const pathname = usePathname();
    const toast = useToast();
    const uploads = useUploads();
    const input = useRef<HTMLInputElement>(null);
    const [drag, setDrag] = useState<Drag | null>(null);
    const [folded, setFolded] = useState(false);

    // The latest tournament to count a dropped photo into; a new reel files under it only when it's the only one going.
    const eventId = events.length === 1 ? events[0].id : null;
    const countHref = events[0] ? `/tournaments/${events[0].id}?count=1` : null;

    useEffect(() => {
        const open = () => input.current?.click();
        window.addEventListener(SHELL_EVENTS.upload, open);
        return () => window.removeEventListener(SHELL_EVENTS.upload, open);
    }, []);

    useEffect(() => {
        let depth = 0;
        const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
        const describe = (e: DragEvent): Drag => {
            const items = Array.from(e.dataTransfer?.items ?? []).filter((i) => i.kind === 'file');
            return { count: items.length, photos: items.length > 0 && items.every((i) => i.type.startsWith('image/')) };
        };
        const enter = (e: DragEvent) => {
            if (!hasFiles(e)) return;
            e.preventDefault();
            depth++;
            setDrag(describe(e));
        };
        const over = (e: DragEvent) => {
            if (!hasFiles(e)) return;
            // Without this the browser opens the file in place of the Studio.
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        };
        const leave = (e: DragEvent) => {
            if (!hasFiles(e)) return;
            depth = Math.max(0, depth - 1);
            if (depth === 0) setDrag(null);
        };
        const drop = (e: DragEvent) => {
            if (!hasFiles(e)) return;
            e.preventDefault();
            depth = 0;
            setDrag(null);
            const files = Array.from(e.dataTransfer?.files ?? []);
            if (files.length) void addFiles(files, { eventId, countHref, free });
        };
        window.addEventListener('dragenter', enter);
        window.addEventListener('dragover', over);
        window.addEventListener('dragleave', leave);
        window.addEventListener('drop', drop);
        return () => {
            window.removeEventListener('dragenter', enter);
            window.removeEventListener('dragover', over);
            window.removeEventListener('dragleave', leave);
            window.removeEventListener('drop', drop);
        };
    }, [eventId, countHref, free]);

    // A row changed on the server (a reel started, a read landed): show it on the page.
    const seen = useRef(uploads.changes);
    useEffect(() => {
        if (uploads.changes === seen.current) return;
        seen.current = uploads.changes;
        router.refresh();
    }, [uploads.changes, router]);

    const handled = useRef<string | null>(null);
    useEffect(() => {
        const f = uploads.finished;
        if (!f || handled.current === f.key) return;
        handled.current = f.key;
        // Only as it happens, not when coming back to the Studio later.
        if (Date.now() - f.at > 5000 || f.outcome.status === 'failed') return;
        const href = `/reels/${f.draftId}/edit`;
        if (f.solo && pathname === '/') {
            dismiss(f.key);
            router.push(href);
            return;
        }
        const n = f.outcome.unsure;
        toast({
            kind: 'success',
            message: n > 0 ? `${f.name} is read. Check ${n} card${n === 1 ? '' : 's'}.` : `${f.name} is read`,
            action: { label: 'Open', run: () => { dismiss(f.key); router.push(href); } },
        });
    }, [uploads.finished, pathname, router, toast]);

    const showPanel = uploads.inline === 0 && (uploads.jobs.length > 0 || uploads.notices.length > 0);
    const heading = uploadsHeading(uploads.jobs);
    const finished = uploads.jobs.some((j) => j.phase === 'done' || j.phase === 'failed');

    return (
        <>
            <input
                ref={input}
                type="file"
                accept={ACCEPT}
                multiple
                hidden
                onChange={(e) => {
                    const files = Array.from(e.target.files ?? []);
                    e.target.value = '';
                    if (files.length) void addFiles(files, { eventId, countHref, free });
                }}
            />

            {drag ? (
                <div className={styles.overlay} aria-hidden>
                    <div className={styles.overlayInner}>
                        <span className={styles.dropTile}><Icon name="upload" /></span>
                        <div className={styles.dropTitle}>{drag.photos ? 'That’s a photo' : 'Drop to read the hand'}</div>
                        <div className={styles.dropCount}>
                            {drag.photos ? (countHref ? 'Drop it anyway to count the chips in it' : 'Hand reels need a clip of the hand') : drag.count > 1 ? `${drag.count} clips` : 'One clip'}
                        </div>
                        <p className={styles.dropHint}>MP4, MOV or WebM, up to 5 minutes. Several clips at once is fine.</p>
                    </div>
                </div>
            ) : null}

            {showPanel ? (
                <section className={styles.panel} aria-label="Uploads">
                    <header className={styles.panelHead}>
                        <span className="grow" style={{ fontSize: 14, fontWeight: 700 }}>{uploads.jobs.length ? heading.title : 'Upload'}</span>
                        {finished && !hasActiveJobs(uploads.jobs) ? <button type="button" className="link" onClick={clearFinished}>Clear</button> : null}
                        <button type="button" className="icon-btn" aria-label={folded ? 'Show uploads' : 'Fold uploads'} aria-expanded={!folded} onClick={() => setFolded((f) => !f)}>
                            <Icon name="chevron-down" style={folded ? { transform: 'rotate(180deg)' } : undefined} />
                        </button>
                    </header>
                    {folded ? null : <div className={styles.panelBody}><UploadList jobs={uploads.jobs} notices={uploads.notices} /></div>}
                </section>
            ) : null}
        </>
    );
}
