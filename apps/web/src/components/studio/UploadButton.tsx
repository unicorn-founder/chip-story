'use client';

// src/components/studio/UploadButton.tsx
//
// A button that opens the uploader's file picker, for server-rendered pages
// (Reels, Templates). With a template, its hook is kept for the next clip read.

import type { ReactNode } from 'react';
import { fire, SHELL_EVENTS } from '@/components/shell/events';
import type { TemplateHook } from '@/lib/reel/read-pipeline';
import { rememberTemplate } from './upload-store';

export function UploadButton({ className = 'btn btn-secondary', template, children, label }: {
    className?: string;
    template?: TemplateHook;
    children: ReactNode;
    label?: string;
}) {
    return (
        <button
            type="button"
            className={className}
            aria-label={label}
            onClick={() => {
                if (template) rememberTemplate(template);
                fire(SHELL_EVENTS.upload);
            }}
        >
            {children}
        </button>
    );
}
