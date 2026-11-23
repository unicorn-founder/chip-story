'use client';

// src/components/editor/Fold.tsx
//
// A panel section that folds away: a one-line header (icon, title, a short
// summary of where it stands, a chevron) over its controls. Closed by default,
// so a panel with a lot in it (Audio) opens as a short list to pick from;
// what's opened stays open for the visit, across tools, and a fresh page
// starts closed again.

import { useId, useState, type ReactNode } from 'react';
import { Icon, type IconName } from '@/components/ui/Icon';
import styles from './editor.module.css';

/** The folds opened this visit, by id. */
const opened = new Set<string>();

export function Fold({ id, icon, title, summary, children }: { id: string; icon: IconName; title: string; summary?: ReactNode; children: ReactNode }) {
    const [open, setOpen] = useState(() => opened.has(id));
    const body = useId();
    const toggle = () => {
        if (open) opened.delete(id); else opened.add(id);
        setOpen(!open);
    };
    return (
        <section className={styles.fold} data-open={open || undefined}>
            <button type="button" className={styles.foldHead} aria-expanded={open} aria-controls={body} onClick={toggle}>
                <span className={styles.foldIcon}><Icon name={icon} /></span>
                <span className={styles.foldText}>
                    <b>{title}</b>
                    {summary ? <span>{summary}</span> : null}
                </span>
                <Icon name="chevron-down" className={styles.foldChevron} />
            </button>
            {/* Hidden, not unmounted: a script being typed or a recording in hand survives closing it. */}
            <div id={body} className={styles.foldBody} hidden={!open}>{children}</div>
        </section>
    );
}
