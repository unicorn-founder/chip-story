// src/components/auth/AuthSplit.tsx
//
// The signed-out split screen (Figma "Web · Sign up" 237:806 and its siblings):
// the product on the left — a reel mock drawn in CSS with its plates, hook and
// runout, three cards floating around it, and the headline — and whatever form
// the page needs on the right. Sign up, sign in, check your email and set a new
// password all use it.
//
// Below 1024px the product panel goes and the form comes first; a slim
// wordmark bar takes the panel's place so a phone still shows whose page this
// is (most people reach it from a link in TikTok or Instagram).

import type { ReactNode } from 'react';
import { Icon } from '@/components/ui/Icon';
import { PlatformLogo, PlayingCard, Wordmark } from '@/components/ui/primitives';
import s from './auth.module.css';

export function AuthSplit({ children }: { children: ReactNode }) {
    return (
        <div className={s.split}>
            <ProductPanel />
            <main className={s.side}>
                <div className={s.compactBrand}><Wordmark /></div>
                <div className={s.form}>{children}</div>
            </main>
        </div>
    );
}

function ProductPanel() {
    return (
        <aside className={s.panel} aria-label="PokerCreator.ai">
            <Wordmark />
            <div className={s.showcase} aria-hidden>
                <div className={s.reel}>
                    <div className={s.felt}>
                        <span className={s.chipA} />
                        <span className={s.chipB} />
                        <span className={s.cardBack} />
                    </div>
                    <div className={s.shade} />
                    <div className={s.plates}>
                        <div className={s.plate}>
                            <span className={s.plateCards}><PlayingCard card="A♥" /><PlayingCard card="K♥" /></span>
                            <span className={s.plateName}>You</span>
                            <span className={`num ${s.plateEq}`} style={{ color: '#34D27B' }}>34%</span>
                        </div>
                        <div className={s.plate}>
                            <span className={s.plateCards}><PlayingCard card="Q♣" /><PlayingCard card="Q♠" /></span>
                            <span className={s.plateName}>Opponent</span>
                            <span className={`num ${s.plateEq}`}>66%</span>
                        </div>
                    </div>
                    <div className={s.hook}>34% … and then the river</div>
                    <div className={s.runout}>
                        {['9♥', '4♥', '2♣', 'J♠', 'K♣'].map((c) => <PlayingCard key={c} card={c} />)}
                    </div>
                </div>

                <div className={`${s.float} ${s.readCard}`}>
                    <div className="row gap-6">
                        <span className={s.okDot}><Icon name="check" /></span>
                        <span className={s.floatTitle}>Cards read in 41 s</span>
                    </div>
                    <div className="row" style={{ gap: 3 }}>
                        <PlayingCard card="A♥" /><PlayingCard card="K♥" />
                        <span className={s.vs}>vs</span>
                        <PlayingCard card="Q♣" /><PlayingCard card="Q♠" />
                    </div>
                </div>

                <div className={`${s.float} ${s.ideasCard}`}>
                    <div className="row gap-6" style={{ color: 'var(--accent-ink)' }}>
                        <Icon name="sparkles" size={14} />
                        <span className={s.floatTitle} style={{ color: 'inherit' }}>Hook ideas</span>
                    </div>
                    <p className={s.idea}>He had queens. I had 15 outs.</p>
                    <p className={s.idea}>One card to come. 34%.</p>
                </div>

                <div className={`${s.float} ${s.readyCard}`}>
                    <PlatformLogo platform="tiktok" size={28} />
                    <PlatformLogo platform="instagram" size={28} />
                    <PlatformLogo platform="youtube" size={28} />
                    <span className="stack">
                        <span className={s.floatTitle}>Ready to post</span>
                        <span className="num text-3" style={{ fontSize: 11 }}>1080 × 1920 · 0:24</span>
                    </span>
                </div>
            </div>
            <div className={s.pitch}>
                <h2>Every hand worth posting, ready to post.</h2>
                <p>Drop a clip. We read the cards, write the hook and cut the reel for TikTok, Reels and Shorts.</p>
            </div>
        </aside>
    );
}

/** Overline, title and lede at the top of each form. */
export function FormHead({ overline, title, children }: { overline: string; title: string; children?: ReactNode }) {
    return (
        <header className={s.head}>
            <span className="overline">{overline}</span>
            <h1 className="h-1">{title}</h1>
            {children ? <p className="body-l">{children}</p> : null}
        </header>
    );
}
