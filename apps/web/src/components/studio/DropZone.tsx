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

import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Icon } from '@/components/ui/Icon';
import { fire, SHELL_EVENTS } from '@/components/shell/events';
import { showInline, useUploads } from './upload-store';
import { UploadList, hasActiveJobs, uploadsHeading } from './UploadStatus';
import styles from './Uploader.module.css';

export function DropZone({ autoOpen = false }: { autoOpen?: boolean }) {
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
