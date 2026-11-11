'use client';

// src/components/editor/SaveVideo.tsx
//
// Getting the exported reel onto the phone it's going to be posted from. The
// export lives in Storage (reel-exports); the Ready page hands this a signed
// URL to download it as a file and one to play it, each good for an hour.
// How it's saved depends on where the page is open:
//
//   - a desktop browser: a plain download, as it always was;
//   - a phone's own browser (Safari, Chrome) that can share files: the MP4 is
//     fetched into memory as the page opens, and Save video hands it to the
//     share sheet (navigator.share({ files })) — Save Video puts it in Photos,
//     or it goes straight to TikTok or Instagram. A share has to start in the
//     tap itself, so the file must already be here when it comes; until then
//     the button shows how much has arrived. A phone that can't share files,
//     or a fetch that fails, gets the plain download;
//   - TikTok's, Instagram's… in-app browser, where a download does nothing:
//     the share sheet when the web view has one (iOS's often does), else on
//     Android a link that opens the file in Chrome, which downloads it, and on
//     iOS the file's link to copy into Safari, which downloads it to Files.
//
// saveBlob() is the same choice for a file rendered in this tab (demo mode's
// export, which never reaches Storage).

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useCopy } from '@/components/ui/client';
import { Icon } from '@/components/ui/Icon';
import { androidOpenInChrome, IN_APP_NAME, type InAppBrowser } from '@/lib/in-app-browser';
import styles from './ready.module.css';

/** Whether this browser's share sheet takes a video file. */
function canShareVideo(): boolean {
    try {
        return typeof navigator.canShare === 'function' && navigator.canShare({ files: [new File([], 'reel.mp4', { type: 'video/mp4' })] });
    } catch {
        return false;
    }
}

const noop = () => () => {};

/** A phone or tablet, by the browser itself (an iPad says it's a Mac but has a touch screen). */
function isMobile(): boolean {
    return /iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
}

/** The file through the share sheet on a phone that can, else downloaded. A user's tap must be what calls this. */
export async function saveBlob(blob: Blob, name: string): Promise<void> {
    const file = new File([blob], name, { type: blob.type || 'video/mp4' });
    if (isMobile() && canShareVideo()) {
        try {
            await navigator.share({ files: [file] });
            return;
        } catch (e) {
            if (e instanceof DOMException && e.name === 'AbortError') return;
            // Not allowed here after all: the download below.
        }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** The export, fetched whole, `onProgress` 0–1 as it arrives (null when the size isn't known). */
async function fetchFile(url: string, name: string, type: string, signal: AbortSignal, onProgress: (f: number | null) => void): Promise<File> {
    const res = await fetch(url, { signal });
    if (!res.ok || !res.body) throw new Error(`The video didn’t load (${res.status}).`);
    const size = Number(res.headers.get('content-length')) || 0;
    const reader = res.body.getReader();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let got = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        got += value.byteLength;
        onProgress(size ? Math.min(1, got / size) : null);
    }
    return new File(chunks, name, { type });
}

/** The file opened in Chrome from an Android in-app browser; the link itself if it can't be made into one. */
function inChrome(url: string): string {
    try { return androidOpenInChrome(url); } catch { return url; }
}

type Way = 'download' | 'share' | 'android' | 'ios';

export function SaveVideo({ downloadUrl, playUrl, fileName, format, title, inApp, android, mobile }: {
    /** Signed, with the file's name, so the browser saves it rather than plays it. */
    downloadUrl: string | null;
    playUrl: string | null;
    fileName: string;
    format: 'MP4' | 'WebM';
    title: string;
    /** The in-app browser the page is open in (from the User-Agent, on the server), or null. */
    inApp: InAppBrowser | null;
    android: boolean;
    /** A phone or tablet, by the User-Agent. */
    mobile: boolean;
}) {
    const copy = useCopy();
    // Only the browser knows whether it can share a file: a download on the server and the first render.
    const shareable = useSyncExternalStore(noop, canShareVideo, () => false);
    const [file, setFile] = useState<File | null>(null);
    const [progress, setProgress] = useState<number | null>(null);
    /** The share sheet or the fetch failed: the way this browser would have without one. */
    const [shareFailed, setShareFailed] = useState(false);
    const src = downloadUrl ?? playUrl;
    const way: Way = (mobile || inApp) && shareable && !shareFailed ? 'share' : inApp && android ? 'android' : inApp ? 'ios' : 'download';
    const app = inApp ? IN_APP_NAME[inApp] : null;

    // Fetch the file while the page is read, so it's in hand when Save video is tapped.
    useEffect(() => {
        if (way !== 'share' || !src || file) return;
        const ac = new AbortController();
        void fetchFile(src, fileName, format === 'WebM' ? 'video/webm' : 'video/mp4', ac.signal, setProgress)
            .then(setFile)
            .catch((e: unknown) => {
                if (ac.signal.aborted) return;
                console.error('[web] fetching the export to share failed', e);
                setShareFailed(true);
            });
        return () => ac.abort();
    }, [way, src, file, fileName, format]);

    const share = async () => {
        if (!file) return;
        try {
            await navigator.share({ files: [file], title });
        } catch (e) {
            if (e instanceof DOMException && e.name === 'AbortError') return;
            console.error('[web] sharing the export failed', e);
            setShareFailed(true);
        }
    };

    if (!src) {
        return <button type="button" className="btn btn-primary" disabled><Icon name="download" />Download {format}</button>;
    }

    if (way === 'share') {
        return (
            <div className="stack gap-10">
                <button type="button" className={`btn btn-primary btn-l ${styles.saveBtn}`} onClick={() => void share()} disabled={!file} aria-busy={!file}>
                    {file ? <><Icon name="download" />Save video</> : <><span className="spinner" />Getting the video{progress != null ? ` · ${Math.round(progress * 100)}%` : '…'}</>}
                </button>
                <span className="body-s">Opens your phone’s share sheet: <b>Save Video</b> puts it in Photos, or send it straight to TikTok or Instagram.</span>
                {/* A download does nothing inside an app's browser. */}
                {!inApp ? <a href={downloadUrl ?? src} download={fileName} className={`link ${styles.altLink}`}>Download the {format} file instead</a> : null}
            </div>
        );
    }

    if (way === 'android') {
        return (
            <div className="stack gap-10">
                <div className={styles.inAppNote}><Icon name="info" /><span>Downloads don’t work inside {app}. Chrome saves the video for you.</span></div>
                <a href={inChrome(downloadUrl ?? src)} className={`btn btn-primary btn-l ${styles.saveBtn}`}><Icon name="external" />Open in Chrome to save</a>
                <span className="body-s">Chrome downloads the {format}; post it from your Downloads. The link works for an hour.</span>
                <button type="button" className={`link ${styles.altLink}`} onClick={() => void copy(downloadUrl ?? src, 'Link copied — paste it into Chrome')}>Copy the video link instead</button>
            </div>
        );
    }

    if (way === 'ios') {
        return (
            <div className="stack gap-12">
                <div className={styles.inAppNote}><Icon name="info" /><span>{app === 'this app' ? 'This app' : app} can’t save videos from a web page. Safari can:</span></div>
                <ol className={styles.steps}>
                    <li><b>Copy the video link</b><span>It works for an hour.</span></li>
                    <li><b>Paste it into Safari’s address bar</b><span>Safari downloads the {format}.</span></li>
                    <li><b>Open it from Downloads and tap Share → Save Video</b><span>It’s in Photos, ready to post.</span></li>
                </ol>
                <button type="button" className={`btn btn-primary btn-l ${styles.saveBtn}`} onClick={() => void copy(downloadUrl ?? src, 'Link copied — paste it into Safari')}><Icon name="copy" />Copy the video link</button>
            </div>
        );
    }

    return <a href={downloadUrl ?? src} className="btn btn-primary" download><Icon name="download" />Download {format}</a>;
}
