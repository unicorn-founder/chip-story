'use client';

// src/components/brand/Chat.tsx
//
// The chat thread both brand dialogs use (Figma "Web · Brand kit — Create a
// style" → Chat): the assistant on the left with its spark, the creator on the
// right in the accent colour, suggestion chips, and the composer pill.

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Icon } from '@/components/ui/Icon';
import s from './Chat.module.css';

export function Bubble({ from, tone, children }: { from: 'assistant' | 'user'; tone?: 'error'; children: ReactNode }) {
    if (from === 'user') return <div className={`${s.msg} ${s.user}`}><div className={s.bubble}>{children}</div></div>;
    return (
        <div className={s.msg}>
            <span className={s.spark} aria-hidden><Icon name="sparkles" /></span>
            <div className={`${s.bubble} ${tone === 'error' ? s.error : ''}`}>{children}</div>
        </div>
    );
}

export function Chips({ items, onPick, disabled }: { items: string[]; onPick: (text: string) => void; disabled?: boolean }) {
    if (!items.length) return null;
    return (
        <div className={s.chips}>
            {items.map((t) => <button key={t} type="button" className="pill" disabled={disabled} onClick={() => onPick(t)}>{t}</button>)}
        </div>
    );
}

/** The scrolling thread; stays pinned to the newest message. */
export function Thread({ children, depKey }: { children: ReactNode; depKey: unknown }) {
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        ref.current?.scrollTo({ top: ref.current.scrollHeight, behavior: 'smooth' });
    }, [depKey]);
    return <div ref={ref} className={s.thread} aria-live="polite">{children}</div>;
}

export function Composer({ placeholder, onSend, disabled, busy, initial = '', maxLength = 500 }: {
    placeholder: string;
    onSend: (text: string) => void;
    disabled?: boolean;
    busy?: boolean;
    initial?: string;
    maxLength?: number;
}) {
    const [text, setText] = useState(initial);
    const submit = (e: FormEvent) => {
        e.preventDefault();
        const t = text.trim();
        if (!t || disabled || busy) return;
        onSend(t);
        setText('');
    };
    return (
        <form className={s.composer} onSubmit={submit}>
            <input
                className={s.field}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={placeholder}
                disabled={disabled}
                maxLength={maxLength}
                aria-label={placeholder}
                autoFocus
            />
            <button type="submit" className="icon-btn filled" disabled={disabled || busy || !text.trim()} aria-label="Send">
                {busy ? <span className="spinner" /> : <Icon name="arrow-up" />}
            </button>
        </form>
    );
}
