'use client';

// src/components/editor/ReadingPanel.tsx
//
// The Hand panel while the clip uploads and the read runs (Figma "Reading the
// hand", 246:1624). The row says only which stage it is in, so the bar is an
// estimate from how long reads usually take, and says so. What the player
// types meanwhile is kept: if the read fails, "Tell us the hand" starts from it.

import { useState, useSyncExternalStore } from 'react';
import { Icon } from '@/components/ui/Icon';
import type { ReelStatus } from '@/lib/reel/types';
import styles from './editor.module.css';

/** A read usually takes about this long, in seconds. */
const TYPICAL = 60;

function useSeconds(): number {
    return useSyncExternalStore(
        (fn) => { const id = setInterval(fn, 1000); return () => clearInterval(id); },
        () => Math.floor(Date.now() / 1000),
        () => 0,
    );
}

type Step = { title: string; detail?: string; state: 'done' | 'active' | 'todo' };

export function ReadingPanel({ status, startedAt, note, onNote }: { status: ReelStatus; startedAt: string; note: string; onNote: (n: string) => void }) {
    const now = useSeconds();
    const [draft, setDraft] = useState('');
    const elapsed = now ? Math.max(0, now - Date.parse(startedAt) / 1000) : 0;
    const uploading = status === 'uploading';
    const fraction = uploading ? 0.08 : Math.min(0.92, 0.12 + elapsed / (TYPICAL * 1.15));
    const left = Math.max(5, Math.round(TYPICAL - elapsed));

    const steps: Step[] = [
        { title: uploading ? 'Uploading your clip' : 'Clip uploaded', state: uploading ? 'active' : 'done' },
        { title: 'Reading the cards', detail: 'Both hands, then the board', state: uploading ? 'todo' : 'active' },
        { title: 'Equity by street', state: 'todo' },
        { title: 'Laying out the reel', detail: 'Plates, runout, hook', state: 'todo' },
    ];

    return (
        <div className={styles.panel}>
            <div className={styles.panelHead}>
                <span className="overline">Hand</span>
                <h2 className={`h-3 ${styles.panelTitle}`}>{uploading ? 'Uploading your clip' : 'Reading your clip'}</h2>
                <span className="body-s">{uploading ? 'Keep this tab open until it’s up' : elapsed < TYPICAL ? `Usually about ${left} s more · you can leave this page` : 'Taking longer than usual · you can leave this page'}</span>
            </div>
            <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fraction * 100)} aria-label="Read progress (estimate)">
                <div className="row gap-8">
                    <span className="grow" style={{ fontSize: 13, fontWeight: 600 }}>{uploading ? 'Uploading' : 'Reading the cards'}</span>
                    <span className="num text-3" style={{ fontSize: 12 }}>about {Math.round(fraction * 100)}%</span>
                </div>
                <div className="track"><div className="bar" style={{ width: `${fraction * 100}%` }} /></div>
            </div>
            <ol className={styles.steps}>
                {steps.map((s) => (
                    <li key={s.title} className={styles.step} data-state={s.state}>
                        <span className={styles.stepDot}>{s.state === 'done' ? <Icon name="check" /> : s.state === 'active' ? <span className="spinner" /> : null}</span>
                        <div className="stack">
                            <span className={styles.stepTitle}>{s.title}</span>
                            {s.detail ? <span className={styles.stepDetail}>{s.detail}</span> : null}
                        </div>
                    </li>
                ))}
            </ol>
            <div className={styles.noteBox}>
                <p>Know the hand? Tell us while it reads — if the cards are hard to see, we’ll use it.</p>
                {note ? (
                    <div className={styles.noteKept}>
                        <Icon name="check" />
                        <span className="grow">Got it. We’ll use it if the read needs help.</span>
                        <button type="button" className="link" onClick={() => { setDraft(note); onNote(''); }}>Edit</button>
                    </div>
                ) : (
                    <form className={styles.chatInput} onSubmit={(e) => { e.preventDefault(); if (draft.trim()) { onNote(draft.trim()); setDraft(''); } }}>
                        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Blinds, stacks, who had what" aria-label="Tell us the hand" />
                        <button type="submit" className="icon-btn filled round" aria-label="Keep it" disabled={!draft.trim()}><Icon name="arrow-up" /></button>
                    </form>
                )}
            </div>
        </div>
    );
}
