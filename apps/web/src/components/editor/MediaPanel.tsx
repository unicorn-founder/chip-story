'use client';

// src/components/editor/MediaPanel.tsx
//
// The rail's Media panel: put a picture on the reel — a logo, a photo of the
// table, a reaction. It goes up to the public chip-photos bucket under
// reel-media/<user>/ (the upload policy lets any signed-in user add there, and
// an unlisted public URL is what the canvas needs to draw it and still export),
// then becomes an image layer at the playhead that you drag and size on the
// reel. In demo mode it stays in the browser.

import { useRef, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { createClient } from '@/lib/supabase/browser';
import { clockTenths, layerId } from '@/lib/reel/hand';
import type { ReelDoc, ReelLayer } from '@/lib/reel/types';
import type { Player } from './player';
import styles from './editor.module.css';
import { AccountNote } from './AccountNote';

const TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const MAX_BYTES = 10 * 1024 * 1024;
const BUCKET = 'chip-photos';

const round1 = (v: number) => Math.round(v * 10) / 10;

/** The picture's height ÷ width, or 1 when it won't load. */
function measure(src: string): Promise<number> {
    return new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img.naturalWidth > 0 ? img.naturalHeight / img.naturalWidth : 1);
        img.onerror = () => resolve(1);
        img.src = src;
    });
}

export function MediaPanel({ doc, player, clip, reelId, viewerId, demo, guest = false, selected, disabled, onDoc, onSelect }: {
    doc: ReelDoc;
    player: Player;
    clip: number;
    reelId: string;
    viewerId: string;
    demo: boolean;
    /** Trying the studio without an account: adding your own pictures needs one. */
    guest?: boolean;
    selected: string | null;
    disabled: boolean;
    onDoc: (fn: (d: ReelDoc) => ReelDoc) => void;
    onSelect: (id: string | null) => void;
}) {
    const input = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const pictures = doc.layers.filter((l) => l.kind === 'image').sort((a, b) => a.from - b.from);

    async function add(file: File) {
        const ext = TYPES[file.type];
        if (!ext) return setError('Use a PNG, JPG, WebP or GIF.');
        if (file.size > MAX_BYTES) return setError('That picture is over 10 MB. Try a smaller one.');
        setError(null);
        setBusy(true);
        try {
            let src: string;
            if (demo) {
                src = URL.createObjectURL(file);
            } else {
                const supabase = createClient();
                const path = `reel-media/${viewerId}/${reelId}-${Date.now().toString(36)}.${ext}`;
                const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type, cacheControl: '31536000', upsert: false });
                if (upErr) throw upErr;
                src = supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
            }
            const aspect = await measure(src);
            const t = Math.min(round1(player.t), Math.max(0, clip - 0.5));
            const layer: ReelLayer = {
                id: layerId(), kind: 'image', src, aspect: Math.round(aspect * 1000) / 1000,
                // Wide pictures (a logo, a banner) a little narrower so they don't fill the frame.
                width: aspect < 0.6 ? 0.5 : 0.42,
                from: t, until: round1(Math.min(clip, t + 3)), animation: 'fade',
            };
            onDoc((d) => ({ ...d, layers: [...d.layers, layer] }));
            onSelect(layer.id);
        } catch (e) {
            console.warn('[media] upload failed', e);
            setError('Couldn’t upload that picture. Check your connection and try again.');
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className={styles.panel}>
            <div className={styles.panelHead}>
                <span className="overline">Media</span>
                <h2 className={`h-3 ${styles.panelTitle}`}>Pictures on the reel</h2>
                <span className="body-s">A logo, a photo of the table, a reaction. It goes in at the playhead for 3 s; drag it on the reel to place it and size it in the inspector.</span>
            </div>
            <input
                ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void add(f); }}
            />
            {guest ? (
                <AccountNote reelId={reelId}>Your own pictures go on with an account.</AccountNote>
            ) : (
                <button type="button" className={styles.dropTile} onClick={() => input.current?.click()} disabled={disabled || busy}>
                    {busy ? <span className="spinner" /> : <Icon name="upload" />}
                    <b>{busy ? 'Uploading…' : 'Add a picture'}</b>
                    <span>PNG, JPG, WebP or GIF, up to 10 MB</span>
                </button>
            )}
            {error ? <p className={styles.warnLine} role="alert"><Icon name="alert" />{error}</p> : null}
            <section className={styles.section}>
                <h3 className={styles.sectionTitle}>On the reel</h3>
                <div className={styles.list}>
                    {pictures.length ? pictures.map((l, i) => (
                        <button key={l.id} type="button" className={styles.listRow} aria-pressed={selected === l.id} onClick={() => { onSelect(l.id); player.seek(l.from); }}>
                            {/* eslint-disable-next-line @next/next/no-img-element -- a user's own upload, shown at thumbnail size */}
                            {l.src ? <img src={l.src} alt="" className={styles.mediaThumb} /> : <Icon name="image" />}
                            <span className="grow">Picture {i + 1}</span>
                            <span className="num text-3">{clockTenths(l.from)}–{clockTenths(l.until)}</span>
                        </button>
                    )) : <p className="body-s">No pictures yet.</p>}
                </div>
            </section>
            {!demo ? <p className="body-s">Pictures are stored with an unlisted link, so the reel can draw them.</p> : null}
        </div>
    );
}
