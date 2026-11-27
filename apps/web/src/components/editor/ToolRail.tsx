'use client';

// src/components/editor/ToolRail.tsx
//
// The tool rail down the editor's left edge (Figma 231:360): Hand, Action,
// Players, Text, Overlay, Media, Audio, Stamp, End card and Style, then Auto
// and Safe area apart at the bottom. Each tool opens its panel; Safe area
// counts the layers that run into a platform's UI.
//
// On a phone it's a row of chips over the tool's panel, in the Tools tab
// (phone.tsx), scrolled to keep the chosen tool in view.

import { useRef } from 'react';
import { Icon, type IconName } from '@/components/ui/Icon';
import { useRevealPressed } from './phone';
import styles from './editor.module.css';

export type Tool = 'hand' | 'action' | 'players' | 'text' | 'overlay' | 'media' | 'audio' | 'stamp' | 'endcard' | 'style' | 'auto' | 'safe';

const TOOLS: { id: Tool; label: string; icon: IconName }[] = [
    { id: 'hand', label: 'Hand', icon: 'spade' },
    { id: 'action', label: 'Action', icon: 'zap' },
    { id: 'players', label: 'Players', icon: 'users' },
    { id: 'text', label: 'Text', icon: 'type' },
    { id: 'overlay', label: 'Overlay', icon: 'layers' },
    { id: 'media', label: 'Media', icon: 'image' },
    { id: 'audio', label: 'Audio', icon: 'music' },
    { id: 'stamp', label: 'Stamp', icon: 'trophy' },
    { id: 'endcard', label: 'End card', icon: 'user' },
    { id: 'style', label: 'Style', icon: 'palette' },
];

export function ToolRail({ tool, onTool, safeCount }: { tool: Tool; onTool: (t: Tool) => void; safeCount: number }) {
    const nav = useRef<HTMLElement>(null);
    useRevealPressed(nav, tool);
    const item = (t: { id: Tool; label: string; icon: IconName }, badge?: number) => (
        <button key={t.id} type="button" className={styles.tool} aria-pressed={tool === t.id} onClick={() => onTool(t.id)} data-tour={t.id === 'style' ? 'style' : undefined}>
            <span className={styles.toolIcon}>
                <Icon name={t.icon} />
                {badge ? <span className={styles.toolBadge}>{badge}</span> : null}
            </span>
            {t.label}
        </button>
    );
    return (
        <nav className={styles.rail} ref={nav} aria-label="Tools">
            {TOOLS.map((t) => item(t))}
            <span className="grow" />
            {item({ id: 'auto', label: 'Auto', icon: 'wand' })}
            {item({ id: 'safe', label: 'Safe area', icon: 'shield' }, safeCount)}
        </nav>
    );
}
