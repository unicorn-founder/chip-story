// The nav and footer shared by every page. Section links are absolute
// (`/#players`), so they work from the legal pages as well as the landing page.

import Image from 'next/image';
import Link from 'next/link';
import styles from './chrome.module.css';
import { ThemeToggle } from './theme-toggle';
import { TrackedLink } from './tracked-link';
import { TRY_URL } from './links';

export const PORTAL = 'https://portal.chipsstory.com';

/** The app's logo, the chip with the play button (apps/mobile assets/images/splash-logo.png, cut out to public/logo.png). */
export function Mark({ size = 26 }: { size?: number }) {
    return <Image src="/logo.png" alt="" width={size} height={size} unoptimized priority aria-hidden="true" />;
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
                    <TrackedLink href={TRY_URL} className={styles.navCta} event="Sign Up CTA Click" data={{ location: 'nav' }}>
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
