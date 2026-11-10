'use client';

// src/components/ui/client.tsx
//
// Interactive primitives: Web/Switch, Web/Toast (a provider and a hook), a
// dialog shell that closes on Escape and outside clicks, and a submit button
// that shows the pending state of its form's Server Action.

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';
import { Icon } from './Icon';

export function Switch({ checked, onChange, label, disabled, name }: {
    checked: boolean;
    onChange?: (next: boolean) => void;
    label: string;
    disabled?: boolean;
    /** Set to submit the value with a form ("on" when checked). */
    name?: string;
}) {
    return (
        <>
            <button type="button" role="switch" aria-checked={checked} aria-label={label} className="switch" disabled={disabled} onClick={() => onChange?.(!checked)} />
            {name ? <input type="hidden" name={name} value={checked ? 'on' : ''} /> : null}
        </>
    );
}

export function SubmitButton({ children, pending, className = 'btn btn-primary' }: { children: ReactNode; pending?: ReactNode; className?: string }) {
    const status = useFormStatus();
    return (
        <button type="submit" className={className} disabled={status.pending}>
            {status.pending ? <><span className="spinner" />{pending ?? children}</> : children}
        </button>
    );
}

// ---- Toasts --------------------------------------------------------------------

type Toast = { id: number; kind: 'success' | 'error' | 'progress'; message: string; action?: { label: string; run: () => void } };
const ToastContext = createContext<(t: Omit<Toast, 'id'>) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
    const [toasts, setToasts] = useState<Toast[]>([]);
    const seq = useRef(0);
    const push = useCallback((t: Omit<Toast, 'id'>) => {
        const id = ++seq.current;
        setToasts((all) => [...all.slice(-2), { ...t, id }]);
        // Errors stay until dismissed; the rest go by themselves.
        if (t.kind !== 'error') setTimeout(() => setToasts((all) => all.filter((x) => x.id !== id)), 4000);
    }, []);
    const dismiss = (id: number) => setToasts((all) => all.filter((x) => x.id !== id));
    return (
        <ToastContext.Provider value={push}>
            {children}
            <div className="toasts" aria-live="polite">
                {toasts.map((t) => (
                    <div key={t.id} className="toast">
                        {t.kind === 'progress' ? <span className="spinner" style={{ color: '#A08CFF' }} /> : <Icon name={t.kind === 'success' ? 'check' : 'alert-circle'} className={t.kind === 'success' ? 'ok' : 'err'} />}
                        <span>{t.message}</span>
                        {t.action ? <button type="button" onClick={() => { t.action!.run(); dismiss(t.id); }}>{t.action.label}</button> : null}
                        {t.kind === 'error' ? <button type="button" aria-label="Dismiss" onClick={() => dismiss(t.id)} style={{ color: 'rgba(255,255,255,0.6)' }}><Icon name="x" /></button> : null}
                    </div>
                ))}
            </div>
        </ToastContext.Provider>
    );
}

export const useToast = () => useContext(ToastContext);

// ---- Dialog --------------------------------------------------------------------

export function Dialog({ open, onClose, width = 720, label, children }: { open: boolean; onClose: () => void; width?: number; label: string; children: ReactNode }) {
    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, onClose]);
    if (!open) return null;
    return (
        <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
            <div className="dialog" role="dialog" aria-modal="true" aria-label={label} style={{ width }}>
                {children}
            </div>
        </div>
    );
}

/** Copies text and confirms with a toast. */
export function useCopy() {
    const toast = useToast();
    return async (text: string, message = 'Copied') => {
        try {
            await navigator.clipboard.writeText(text);
            toast({ kind: 'success', message });
        } catch {
            toast({ kind: 'error', message: 'Couldn’t copy — select the text and copy it yourself' });
        }
    };
}
