'use client';

// Switches between light and dark. Without a choice the site follows the
// system setting; a click stores the opposite of what is showing now. The root
// layout applies a stored choice before first paint, and the icon is swapped in
// CSS (chrome.module.css), so nothing here renders differently on the server.

import styles from './chrome.module.css';

function current(): 'light' | 'dark' {
    const set = document.documentElement.dataset.theme;
    if (set === 'light' || set === 'dark') return set;
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

export function ThemeToggle() {
    const toggle = () => {
        const next = current() === 'light' ? 'dark' : 'light';
        document.documentElement.dataset.theme = next;
        try {
            localStorage.setItem('theme', next);
        } catch {
            // Private mode or blocked storage: the choice lasts for this page only.
        }
    };

    return (
        <button type="button" className={styles.themeToggle} onClick={toggle} aria-label="Switch between light and dark mode">
            <svg className={styles.sun} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                <circle cx="12" cy="12" r="4.5" />
                <path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4" />
            </svg>
            <svg className={styles.moon} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
                <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
            </svg>
        </button>
    );
}
