'use client';

// src/components/editor/TopBar.tsx
//
// The editor's top bar (Figma 231:360): back to Studio, the reel's title (edit
// in place), whether it's saved, the Ask bar, Preview and Export. While an
// export renders behind a closed dialog, Export shows its progress.
//
// On a phone (below 900px, editor.module.css) it keeps back, the title with
// whether it's saved under it, Preview as an icon and Export; the Ask bar
// gives way to the Ask tab (phone.tsx), which sends into the same thread.

import Link from 'next/link';
import { useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import styles from './editor.module.css';

export type SaveLabel = { kind: 'saved' | 'saving' | 'failed' | 'offline' | 'demo'; text: string };

export function TopBar({ title, onTitle, save, onAsk, askDisabled, onPreview, onExport, exportDisabled, rendering, sample = false }: {
    title: string;
    onTitle: (t: string) => void;
    save: SaveLabel;
    onAsk: (text: string) => void;
    askDisabled: boolean;
    onPreview: () => void;
    onExport: () => void;
    /** A copy of the sample hand (lib/reel/sample-hand.ts): says so beside the title. */
    sample?: boolean;
    exportDisabled: boolean;
    /** The export's progress, 0–1, while it renders. */
    rendering: number | null;
}) {
    const [ask, setAsk] = useState('');
    return (
        <header className={styles.top}>
            <div className={styles.topLeft}>
            <Link href="/" className="icon-btn outlined" aria-label="Back to Studio"><Icon name="chevron-left" /></Link>
            <nav className={styles.crumbs} aria-label="Breadcrumb">
                <Link href="/" className={styles.crumb}>Studio</Link>
                <span className={styles.crumbSep}>/</span>
                <input
                    className={styles.titleInput}
                    value={title}
                    maxLength={120}
                    aria-label="Reel title"
                    size={Math.max(8, Math.min(40, title.length + 1))}
                    onChange={(e) => onTitle(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                    onBlur={() => { if (!title.trim()) onTitle('Untitled hand'); }}
                />
                <span className={`${styles.saveState} ${styles[`save_${save.kind}`]}`} aria-live="polite" title={save.text}>
                    {save.kind === 'saved' ? <Icon name="check" /> : save.kind === 'saving' ? <span className="spinner" /> : save.kind === 'offline' ? <Icon name="wifi-off" /> : save.kind === 'failed' ? <Icon name="alert" /> : null}
                    {save.text}
                </span>
                {sample ? <span className={styles.sampleChip}>Sample hand</span> : null}
            </nav>
            </div>
            <form
                className={styles.askBar}
                data-disabled={askDisabled || undefined}
                onSubmit={(e) => { e.preventDefault(); if (askDisabled) return; onAsk(ask); setAsk(''); }}
            >
                <Icon name="sparkles" className={styles.askSpark} />
                <input
                    value={ask}
                    onChange={(e) => setAsk(e.target.value)}
                    onFocus={() => { if (!askDisabled && !ask) onAsk(''); }}
                    placeholder={askDisabled ? 'Ask works once the hand is in' : 'Ask for a change — “make the hook shorter”'}
                    aria-label="Ask for a change"
                    disabled={askDisabled}
                />
                <button type="submit" className="icon-btn filled round" aria-label="Send" disabled={askDisabled || !ask.trim()}><Icon name="arrow-up" /></button>
            </form>
            <div className={styles.topActions}>
                <button type="button" className={`btn btn-secondary ${styles.topIconBtn}`} onClick={onPreview} aria-label="Preview"><Icon name="play" /><span className={styles.wideOnly}>Preview</span></button>
                <button type="button" className="btn btn-primary" onClick={onExport} disabled={exportDisabled} data-tour="export">
                    {rendering != null ? <><span className="spinner" /><span className={styles.wideOnly}>Rendering </span>{Math.round(rendering * 100)}%</> : <><Icon name="download" />Export</>}
                </button>
            </div>
        </header>
    );
}
