// src/app/docs/sections.ts
//
// The reference's own sections, shared by the page (which renders the anchors)
// and the sidebar (which navigates to them). One list, so a heading can never
// exist without a way to reach it.

export const DOC_SECTIONS = [
    { id: 'auth', label: 'Authentication' },
    { id: 'test-key', label: 'Test your key' },
    { id: 'framing', label: 'Framing rules' },
    { id: 'count', label: 'Count chips' },
    { id: 'response', label: 'Response' },
    { id: 'limits', label: 'Limits' },
    { id: 'errors', label: 'Errors' },
    { id: 'quality', label: 'Good results' },
] as const;
