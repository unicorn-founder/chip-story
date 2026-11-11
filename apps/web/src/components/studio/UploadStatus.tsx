'use client';

// src/components/studio/UploadStatus.tsx
//
// How uploads look, wherever they show: the notices about files we turned
// away (Figma "Drop zone — upload states": too long, a photo, the connection
// dropped) and one row per clip with its progress. The Studio home's drop zone
// shows them in place; elsewhere the uploader's floating panel does.

import Link from 'next/link';
import { track } from '@/lib/analytics';
import { Banner } from '@/components/ui/primitives';
import { Icon } from '@/components/ui/Icon';
import { CHECKOUT, GoProLink } from '@/components/ui/Upgrade';
import { fire, SHELL_EVENTS } from '@/components/shell/events';
import { cancel, dismiss, dismissNotice, reread, retry, type Notice, type UploadJob } from './upload-store';
import styles from './Uploader.module.css';

const mb = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`;
const pct = (f: number) => `${Math.round(Math.max(0, Math.min(1, f)) * 100)}%`;

function timeLeft(s: number | null): string {
    if (s == null) return 'starting';
    if (s < 60) return `${Math.max(1, s)} s left`;
    return `${Math.round(s / 60)} min left`;
}

const isActive = (j: UploadJob) => j.phase === 'waiting' || j.phase === 'working' || j.phase === 'interrupted';
const isUploading = (j: UploadJob) => j.phase === 'waiting' || j.phase === 'interrupted' || (j.phase === 'working' && (j.step === 'uploading' || j.step === 'frames' || j.step === 'sending'));

/** The drop zone's and the panel's heading for what's going on. */
export function uploadsHeading(jobs: UploadJob[]): { overline: string; title: string; body: string } {
    const uploading = jobs.filter(isUploading).length;
    const reading = jobs.filter((j) => j.phase === 'working' && !isUploading(j)).length;
    const read = jobs.filter((j) => j.phase === 'done').length;
    if (uploading) return { overline: 'Uploading', title: `Uploading ${uploading} clip${uploading === 1 ? '' : 's'}`, body: 'Reading starts as soon as each one is up. You can keep working meanwhile.' };
    if (reading) return { overline: 'Reading', title: `Reading ${reading} hand${reading === 1 ? '' : 's'}`, body: 'Most hands take under a minute. You can keep working meanwhile.' };
    if (read) return { overline: 'Done', title: `${read} hand${read === 1 ? '' : 's'} read`, body: 'Open one to check the cards and cut the reel.' };
    return { overline: 'Done', title: 'That one didn’t work', body: 'Open it to fill in the cards yourself, or try another clip.' };
}

export const hasActiveJobs = (jobs: UploadJob[]) => jobs.some(isActive);

export function NoticeBanner({ notice }: { notice: Notice }) {
    const a = notice.action;
    return (
        <Banner
            kind={notice.kind}
            title={notice.title}
            action={
                <span className="row gap-4">
                    {a && 'href' in a ? <Link href={a.href} className="btn btn-secondary btn-s" onClick={() => { if (a.href === CHECKOUT) track('Go Pro Click', { from: 'read limit' }); dismissNotice(notice.key); }}>{a.label}</Link> : null}
                    {a && 'choose' in a ? <button type="button" className="btn btn-secondary btn-s" onClick={() => { dismissNotice(notice.key); fire(SHELL_EVENTS.upload); }}>{a.label}</button> : null}
                    <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => dismissNotice(notice.key)}><Icon name="x" /></button>
                </span>
            }
        >
            {notice.body}
        </Banner>
    );
}

function Detail({ job }: { job: UploadJob }) {
    if (job.phase === 'waiting') return <span>Waiting</span>;
    if (job.phase === 'interrupted') return <span className={styles.warn}>Upload stopped at {pct(job.loaded / job.size)}. It starts again when you’re back online.</span>;
    if (job.phase === 'failed') return <span className={styles.bad}>{job.error ?? 'We couldn’t read that clip.'}</span>;
    if (job.phase === 'done') {
        const n = job.outcome?.unsure ?? 0;
        return n > 0
            ? <span className={styles.warn}>Read · check {n} card{n === 1 ? '' : 's'}</span>
            : <span className={styles.good}>Read · ready to cut</span>;
    }
    switch (job.step) {
        case 'uploading': return <span>{mb(job.loaded)} of {mb(job.size)} · {timeLeft(job.secondsLeft)}</span>;
        case 'frames': return <span>Picking the frames to read</span>;
        case 'sending': return <span>Sending the frames to the reader</span>;
        case 'hands': return <span>Reading the hands</span>;
        case 'board': return <span>Reading the board</span>;
        case 'collecting': return <span>Still reading. This one is taking a little longer.</span>;
        default: return null;
    }
}

/** The bar's fill: bytes while uploading, frames while picking them, then the read's steps. */
function fill(job: UploadJob): number | null {
    if (job.phase !== 'working') return null;
    switch (job.step) {
        case 'uploading': return job.size ? job.loaded / job.size : 0;
        case 'frames': return job.frames;
        case 'sending': return 0.15;
        case 'hands': return 0.4;
        case 'board': return 0.7;
        case 'collecting': return 0.85;
        default: return null;
    }
}

export function JobRow({ job }: { job: UploadJob }) {
    const bar = fill(job);
    const open = job.draftId ? `/reels/${job.draftId}/edit` : null;
    const showPct = job.phase === 'working' && (job.step === 'uploading' || job.step === 'frames');
    return (
        <li className={styles.job}>
            <span className={styles.clip}><Icon name="play" /></span>
            <div className="grow stack gap-4" style={{ minWidth: 0 }}>
                <span className={styles.jobName}>{job.name}</span>
                <span className={styles.jobDetail}><Detail job={job} /></span>
                {bar != null ? <span className={styles.track}><span className={styles.bar} style={{ width: pct(bar) }} /></span> : null}
            </div>
            {showPct && bar != null ? <span className={`num ${styles.pct}`}>{pct(bar)}</span> : null}
            {job.phase === 'interrupted' ? <button type="button" className="btn btn-secondary btn-s" onClick={() => retry(job.key)}>Try now</button> : null}
            {job.phase === 'failed' && job.outcome?.upgrade ? <GoProLink className="btn btn-primary btn-s" from="read limit" /> : null}
            {job.phase === 'failed' && job.draftId && job.outcome && !job.outcome.upgrade ? <button type="button" className="btn btn-secondary btn-s" onClick={() => { dismiss(job.key); reread(job.draftId!, job.name); }}>Try again</button> : null}
            {(job.phase === 'done' || job.phase === 'failed') && open ? <Link href={open} className="btn btn-secondary btn-s" onClick={() => dismiss(job.key)}>Open</Link> : null}
            <button
                type="button"
                className="icon-btn"
                aria-label={isUploading(job) ? `Cancel ${job.name}` : `Hide ${job.name}`}
                title={isUploading(job) ? 'Cancel' : job.phase === 'working' ? 'Hide — the read carries on' : 'Hide'}
                onClick={() => cancel(job.key)}
            >
                <Icon name="x" />
            </button>
        </li>
    );
}

export function UploadList({ jobs, notices }: { jobs: UploadJob[]; notices: Notice[] }) {
    return (
        <div className="stack gap-10">
            {notices.map((n) => <NoticeBanner key={n.key} notice={n} />)}
            {jobs.length ? <ul className="stack gap-8">{jobs.map((j) => <JobRow key={j.key} job={j} />)}</ul> : null}
        </div>
    );
}
