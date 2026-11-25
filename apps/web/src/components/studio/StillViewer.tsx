'use client';

// src/components/studio/StillViewer.tsx
//
// An image from the Reels library at full size (Figma notes 383:6899): Save,
// the same way the tournament's Post from today card saves it (share sheet on
// a phone, a download on a computer, press-and-hold in an in-app browser), and
// Delete, which the library confirms. The image is fetched as soon as it opens
// so Save can hand it to the share sheet while the tap still counts.

import { useEffect, useState } from 'react';
import { Dialog, useToast } from '@/components/ui/client';
import { Icon } from '@/components/ui/Icon';
import { saveImage } from '@/components/tournaments/still';
import type { LibraryStill } from '@/lib/stills';
import styles from './Library.module.css';

export function StillViewer({ still, onClose, onDelete }: { still: LibraryStill | null; onClose: () => void; onDelete: (s: LibraryStill) => void }) {
    return (
        <Dialog open={still !== null} onClose={onClose} width={440} label={still ? still.title : 'Image'}>
            {still ? <Body key={still.id} still={still} onClose={onClose} onDelete={onDelete} /> : null}
        </Dialog>
    );
}

function Body({ still, onClose, onDelete }: { still: LibraryStill; onClose: () => void; onDelete: (s: LibraryStill) => void }) {
    const toast = useToast();
    const [blob, setBlob] = useState<Blob | null>(null);
    const [hold, setHold] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (!still.url) return;
        let live = true;
        fetch(still.url)
            .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`HTTP ${r.status}`))))
            .then((b) => { if (live) setBlob(b); })
            .catch((e) => console.warn('[web] image not fetched', e));
        return () => { live = false; };
    }, [still.url]);

    useEffect(() => () => { if (hold) URL.revokeObjectURL(hold); }, [hold]);

    async function save() {
        if (!still.url) return;
        setSaving(true);
        try {
            const b: Blob = blob ?? (await fetch(still.url).then((r) => r.blob()));
            const saved = await saveImage(b, still.fileName);
            if (saved.how === 'hold') setHold(saved.url);
            else if (saved.how !== 'cancelled') toast({ kind: 'success', message: 'Saved' });
        } catch (e) {
            console.error('[web] image save failed', e);
            toast({ kind: 'error', message: 'Couldn’t save the image. Try again.' });
        } finally {
            setSaving(false);
        }
    }

    const src = hold ?? still.url ?? still.thumbUrl;
    return (
        <div className={styles.viewer}>
            <div className="dialog-head">
                <div className="stack gap-4 grow" style={{ minWidth: 0 }}>
                    <h2 className="h-4">{still.title}</h2>
                    <span className="body-s">{still.eventName} · {still.format}</span>
                </div>
                <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
            </div>
            <div className={styles.viewerImage} data-format={still.format}>
                {src ? (
                    // eslint-disable-next-line @next/next/no-img-element -- a signed Storage image, or the blob being saved
                    <img src={src} alt={still.title} />
                ) : (
                    <p className="body-s">This image isn’t available here.</p>
                )}
            </div>
            {hold ? <p className={styles.viewerHint}>Press and hold the image, then choose Save to Photos. Post it from there.</p> : null}
            <div className="dialog-foot">
                <button type="button" className="btn btn-ghost" onClick={() => onDelete(still)}><Icon name="trash" /> Delete</button>
                <span className="grow" />
                <button type="button" className="btn btn-primary" onClick={save} disabled={saving || !still.url}>
                    {saving ? <span className="spinner" /> : <Icon name="download" />} Save
                </button>
            </div>
        </div>
    );
}
