'use client';

// src/components/shell/Topbar.tsx
//
// The Studio's top bar: search (⌘K), Upload clip, notifications. Below 900px:
// the menu button (the sidebar's drawer), the wordmark, search and the bell;
// the tab bar's + is the upload there.

import { useEffect } from 'react';
import Link from 'next/link';
import { Icon } from '@/components/ui/Icon';
import { Wordmark } from '@/components/ui/primitives';
import { fire, SHELL_EVENTS } from './events';
import { Notifications, type Note } from './Notifications';

export function Topbar({ notes }: { notes: Note[] }) {
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); fire(SHELL_EVENTS.search); }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);
    return (
        <div className="topbar">
            <button type="button" className="icon-btn only-compact" style={{ width: 40, height: 40 }} onClick={() => fire(SHELL_EVENTS.menu)} aria-label="Menu"><Icon name="menu" /></button>
            <Link href="/" className="only-compact"><Wordmark size={16} /></Link>
            <button type="button" className="search-pill hide-compact" onClick={() => fire(SHELL_EVENTS.search)}>
                <Icon name="search" />
                <span className="grow">Search reels, hands and tournaments</span>
                <span className="kbd">⌘K</span>
            </button>
            <div className="grow" />
            <button type="button" className="icon-btn only-compact" style={{ width: 40, height: 40 }} onClick={() => fire(SHELL_EVENTS.search)} aria-label="Search"><Icon name="search" /></button>
            <button type="button" className="btn btn-secondary hide-compact" onClick={() => fire(SHELL_EVENTS.upload)}><Icon name="upload" /> Upload clip</button>
            <Notifications notes={notes} />
        </div>
    );
}
