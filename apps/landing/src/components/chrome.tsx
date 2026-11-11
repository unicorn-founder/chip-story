// The nav and footer shared by every page. Section links are absolute
// (`/#players`), so they work from the legal pages as well as the landing page.

import Link from 'next/link';
import styles from './chrome.module.css';
import { ThemeToggle } from './theme-toggle';
import { TrackedLink } from './tracked-link';
import { SIGN_UP_URL } from './links';

export const PORTAL = 'https://portal.chipsstory.com';

export function Mark({ size = 22 }: { size?: number }) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="12" cy="12" r="10.25" stroke="var(--accent-ink)" strokeWidth="1.5" />
            <circle cx="12" cy="12" r="5.5" stroke="var(--accent-ink)" strokeWidth="1.5" />
            {[0, 60, 120, 180, 240, 300].map(a => (
                <rect key={a} x="11.1" y="1.8" width="1.8" height="3.4" rx="0.6" fill="var(--accent-ink)" transform={`rotate(${a} 12 12)`} />
            ))}
        </svg>
    );
}

export function Wordmark() {
    return (
        <Link href="/" className={styles.wordmark} aria-label="PokerCreator.ai home">
            <Mark />
            <span>PokerCreator.ai</span>
        </Link>
    );
}

export function SiteNav() {
    return (
        <header className={styles.nav}>
            <div className={styles.navInner}>
                <Wordmark />
                <nav className={styles.navLinks} aria-label="Main">
                    <Link href="/#studio">Studio</Link>
                    <Link href="/#stacks">Stack tracking</Link>
                    <Link href="/#pricing">Pricing</Link>
                    <Link href="/#faq">FAQ</Link>
                </nav>
                <div className={styles.navEnd}>
                    <ThemeToggle />
                    <TrackedLink href={SIGN_UP_URL} className={styles.navCta} event="Sign Up CTA Click" data={{ location: 'nav' }}>
                        Try it free
                    </TrackedLink>
                </div>
            </div>
        </header>
    );
}

export function SiteFooter() {
    return (
        <footer className={styles.footer}>
            <div className={styles.footerInner}>
                <div className={styles.footerBrand}>
                    <Wordmark />
                    <p>The creator studio for poker.</p>
                </div>
                <div className={styles.footerCols}>
                    <div>
                        <h4>Product</h4>
                        <Link href="/#studio">Studio</Link>
                        <Link href="/#stacks">Stack tracking</Link>
                        <Link href="/#how">How it works</Link>
                        <Link href="/#pricing">Pricing</Link>
                        <Link href="/#faq">FAQ</Link>
                    </div>
                    <div>
                        <h4>Developers</h4>
                        <TrackedLink href={`${PORTAL}/docs`} event="Developer Link Click" data={{ link: 'docs' }}>API docs</TrackedLink>
                        <TrackedLink href={PORTAL} event="Developer Link Click" data={{ link: 'portal' }}>Developer portal</TrackedLink>
                        </div>
                    <div>
                        <h4>Company</h4>
                        <Link href="/support">Support</Link>
                        <Link href="/privacy">Privacy</Link>
                        <Link href="/terms">Terms</Link>
                    </div>
                </div>
            </div>
            <div className={styles.footerBase}>
                <span>© {new Date().getFullYear()} Smaipa AI UG (haftungsbeschränkt)</span>
                <span>PokerCreator.ai is a content tool, not a gambling service. Play responsibly.</span>
            </div>
        </footer>
    );
}
