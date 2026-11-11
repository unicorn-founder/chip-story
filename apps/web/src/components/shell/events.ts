// src/components/shell/events.ts
//
// How the shell's buttons reach the pieces that answer them without importing
// them: the top bar's search and the sidebar's New reel fire a window event;
// the command palette and the uploader listen. Each piece can then live (and be
// rebuilt) on its own.

export const SHELL_EVENTS = {
    /** Open ⌘K search (components/shell/CommandPalette.tsx). */
    search: 'pc:search',
    /** Open the file picker for a new hand clip (components/studio/Uploader.tsx). */
    upload: 'pc:upload',
    /** Open the sidebar as a drawer, below 900px (components/shell/Sidebar.tsx). */
    menu: 'pc:menu',
} as const;

export function fire(name: (typeof SHELL_EVENTS)[keyof typeof SHELL_EVENTS]) {
    window.dispatchEvent(new Event(name));
}
