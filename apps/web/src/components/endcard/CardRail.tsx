'use client';

// src/components/endcard/CardRail.tsx
//
// The end card editor's tool rail (Figma 272:5058, Tools; Web/Tool 230:425):
// Layout, Animate, Music, Text, Media and Style, then Safe area apart at the
// bottom. Each opens its panel. It looks like the reel editor's rail
// (components/editor/ToolRail.tsx) and uses its styles.
// On a phone it's a row of chips, as that one is.

import { useRef } from 'react';
import { Icon, type IconName } from '@/components/ui/Icon';
import { useRevealPressed } from '@/components/editor/phone';
import editor from '@/components/editor/editor.module.css';

export type CardTool = 'layout' | 'animate' | 'music' | 'text' | 'media' | 'style' | 'safe';

const TOOLS: { id: CardTool; label: string; icon: IconName }[] = [
    { id: 'layout', label: 'Layout', icon: 'template' },
    { id: 'animate', label: 'Animate', icon: 'wand' },
    { id: 'music', label: 'Music', icon: 'music' },
    { id: 'text', label: 'Text', icon: 'type' },
    { id: 'media', label: 'Media', icon: 'image' },
    { id: 'style', label: 'Style', icon: 'palette' },
];

export function CardRail({ tool, onTool }: { tool: CardTool; onTool: (t: CardTool) => void }) {
    const nav = useRef<HTMLElement>(null);
    useRevealPressed(nav, tool);
    const item = (t: { id: CardTool; label: string; icon: IconName }) => (
        <button key={t.id} type="button" className={editor.tool} aria-pressed={tool === t.id} onClick={() => onTool(t.id)}>
            <span className={editor.toolIcon}><Icon name={t.icon} /></span>
            {t.label}
        </button>
    );
    return (
        <nav className={editor.rail} ref={nav} aria-label="Tools">
            {TOOLS.map(item)}
            <span className="grow" />
            {item({ id: 'safe', label: 'Safe area', icon: 'shield' })}
        </nav>
    );
}
