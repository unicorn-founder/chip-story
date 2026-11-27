// The landing page. PokerCreator.ai as the creator studio for every poker player:
// the pain first (editing is what kept players from posting), then what you can
// make, the hand editor (hook, hand overlay, runout, export), stack tracking
// and pricing.
// Server-rendered and static apart from the hand reel (components/reel.tsx);
// the rest of the motion is CSS, scroll-driven where the browser supports it.
//
// The phone screens in /public/screens are the app in screenshot mode
// (services/screenshot-mode.ts: chip-detail and event-chart-share for demo-wsop)
// on an iPhone 17 Pro simulator, resized to 554×1200; stacks.jpg is the chip
// stacks cropped out of the story editor's demo photo, without its overlays.
// The hand reel in /public/reels is a real generated reel
// exported from the app's reel editor, re-encoded to 720p without audio. AI hook
// and caption ideas are the one thing marked "Coming soon".
//
// Prices are the Pro offering in RevenueCat (project "Chips Story", offering
// "default"), in USD. Change them here when they change there.

import Image from 'next/image';
import { SiteFooter, SiteNav } from '../components/chrome';
import { Reel } from '../components/reel';
import { TrackedLink } from '../components/tracked-link';
import { APP_STORE_URL, TRY_URL } from '../components/links';
import styles from './home.module.css';

// Pro's prices, the same on the web (RevenueCat Web Billing, where the site's
// buttons lead) and in the iPhone app. On the web only Yearly has a free trial
// (7 days); Monthly starts paid.
const PRO_MONTHLY = '$14.99';
const PRO_YEARLY = '$99.99';
const PRO_YEARLY_PER_MONTH = '$8.33';

function Phone({ src, alt, className = '', priority = false }: { src: string; alt: string; className?: string; priority?: boolean }) {
    return (
        <div className={`${styles.phone} ${className}`}>
            <Image src={src} alt={alt} width={554} height={1200} sizes="(max-width: 720px) 60vw, 300px" priority={priority} />
        </div>
    );
}

function Overline({ children }: { children: React.ReactNode }) {
    return <p className={styles.overline}>{children}</p>;
}

function Soon() {
    return <span className={styles.soon}>Coming soon</span>;
}

/** The hand editor: a 9:16 preview and the four tracks that make the post. */
function Editor() {
    return (
        <div className={`${styles.editor} dark-island`}>
            <div className={styles.editorBar}>
                <span className={styles.editorDots} aria-hidden="true"><i /><i /><i /></span>
                <span>PokerCreator.ai / Hand editor</span>
            </div>
            <div className={styles.editorBody}>
                <Reel
                    src="/reels/hand-reel.mp4"
                    poster="/reels/hand-reel.jpg"
                    label="A generated hand reel, shown as a post in a vertical-video feed: A♥5♣ against A♠9♣, with the equity on every street"
                    feed={{
                        handle: 'your.handle',
                        caption: '32% preflop. Then the flop came 😮‍💨',
                        likes: '2,481',
                        comments: '186',
                        shares: '312',
                    }}
                    className={styles.preview}
                />

                <ol className={styles.tracks}>
                    <li>
                        <span className={styles.trackNum}>01 / Hook</span>
                        <strong>32% … and then the river</strong>
                        <span className={styles.trackMeta}>Opening line · 0:00–0:02</span>
                    </li>
                    <li>
                        <span className={styles.trackNum}>02 / Hand overlay</span>
                        <strong>A♥5♣ vs A♠9♣</strong>
                        <span className={styles.trackMeta}>Read from your clip · check it</span>
                    </li>
                    <li>
                        <span className={styles.trackNum}>03 / Runout</span>
                        <strong>Equity on every street</strong>
                        <span className={styles.wave} aria-hidden="true">
                            {[30, 52, 40, 70, 46, 82, 58, 36, 64, 90, 50, 74, 42, 60].map((h, i) => <i key={i} style={{ height: `${h}%` }} />)}
                        </span>
                    </li>
                    <li>
                        <span className={styles.trackNum}>04 / Export</span>
                        <strong>9:16 · 1080p</strong>
                        <span className={styles.trackMeta}>Ready for Reels, Shorts and TikTok</span>
                    </li>
                </ol>
            </div>
        </div>
    );
}

function Hero() {
    return (
        <section className={styles.hero}>
            <div className={`${styles.wrap} ${styles.heroGrid}`}>
                <div className={styles.heroCopy}>
                    <Overline>For poker players who want to post</Overline>
                    <h1 className={styles.display}>
                        Post the hand <em>while it’s still live.</em>
                    </h1>
                    <p className={styles.lede}>
                        You just played the hand of the night. Turning it into a post means hours in an editing app
                        you never had time to learn and typing in every card, and by the time it’s done the moment
                        has passed. PokerCreator.ai does the editing: film the all-in and get a Reel with a hook, hand
                        graphics and the full runout, ready before the break is over.
                    </p>
                    <div className={styles.heroForm}>
                        <TrackedLink href={TRY_URL} className={styles.btnPrimary} event="Sign Up CTA Click" data={{ location: 'hero' }}>
                            Try it free
                        </TrackedLink>
                    </div>
                    <p className={styles.availability}>
                        <span className={styles.dot} aria-hidden="true" />
                        Your first reel is free · Pro from {PRO_YEARLY_PER_MONTH} a month, billed yearly
                    </p>
                </div>

                <div className={styles.heroVisual}>
                    <Editor />
                </div>
            </div>
        </section>
    );
}

function MadeFor() {
    const uses = ['All-in clips', 'Hand stories', 'Tournament timelines', 'Stack updates', 'Deep runs'];
    return (
        <div className={styles.madeFor}>
            <div className={`${styles.wrap} ${styles.madeForInner}`}>
                <span className={styles.madeForLabel}>Made for</span>
                <ul>
                    {uses.map(u => <li key={u}>{u}</li>)}
                </ul>
            </div>
        </div>
    );
}

function Studio() {
    return (
        <section id="studio" className={`${styles.section} ${styles.sectionTint}`}>
            <div className={styles.wrap}>
                <div className={`${styles.sectionHead} ${styles.reveal}`}>
                    <Overline>The studio</Overline>
                    <h2 className={styles.h2}>Keep the story. <em>Skip the editing grind.</em></h2>
                    <p className={styles.sectionLede}>
                        Poker is hard to film and harder to explain. PokerCreator.ai knows what a hand, a runout and a
                        tournament look like, so making the post feels like choosing the story you want to tell.
                    </p>
                </div>

                <div className={styles.studioGrid}>
                    <article className={`${styles.feature} ${styles.featureWide} ${styles.reveal}`}>
                        <div className={`${styles.featureMedia} ${styles.featureStage} dark-island`}>
                            <Reel
                                src="/reels/hand-reel.mp4"
                                poster="/reels/hand-reel.jpg"
                                label="A generated runout reel: A♥5♣ goes from 32% to 93% on the turn against A♠9♣, then the river"
                                className={styles.reelLarge}
                            />
                        </div>
                        <div className={styles.featureBody}>
                            <span className={styles.kicker}>Runout reels</span>
                            <h3>Make the runout part of the story</h3>
                            <p>
                                Film the all-in on your phone. PokerCreator.ai reads both hands and the board, times
                                every street and shows the equity swing as each card lands. Build the suspense
                                street by street, and check every card before you share.
                            </p>
                        </div>
                    </article>

                    <article className={`${styles.feature} ${styles.reveal}`}>
                        <div className={`${styles.featureMedia} ${styles.featureStage} dark-island`}>
                            <div className={styles.hookCard}>
                                <span className={styles.hookLabel}>Hook</span>
                                <p className={styles.hookLine}>Bet. Bet. <em>All‑in.</em></p>
                                <ul className={styles.hookIdeas}>
                                    <li>“Top pair against an open‑ender. Do you call?”</li>
                                    <li>“82% on the turn. Then the river.”</li>
                                </ul>
                            </div>
                        </div>
                        <div className={styles.featureBody}>
                            <span className={styles.kicker}>Hooks</span>
                            <h3>Find the hook in the hand</h3>
                            <p>
                                Every good poker clip opens on the decision. Write the line that makes people stop
                                scrolling, place it on the first second, and let the hand do the rest.
                            </p>
                            <p className={styles.soonLine}><Soon /> AI hook and caption ideas from your clip.</p>
                        </div>
                    </article>

                    <article className={`${styles.feature} ${styles.reveal}`}>
                        <div className={styles.featureMedia}>
                            <Image src="/screens/stacks.jpg" alt="Chip stacks on a felt table, framed for a vertical video" fill sizes="(max-width: 900px) 100vw, 560px" style={{ objectFit: 'cover', objectPosition: 'center 40%' }} />
                            <div className={`${styles.formats} dark-island`} aria-hidden="true">
                                <span>Reels</span><span>Shorts</span><span>TikTok</span>
                            </div>
                        </div>
                        <div className={styles.featureBody}>
                            <span className={styles.kicker}>Export</span>
                            <h3>Cut once. Share everywhere.</h3>
                            <p>
                                One edit exports in 9:16 for Reels, Shorts and TikTok. Short-form that earns the pause:
                                the decision, the sweat and the reveal, readable on a phone.
                            </p>
                        </div>
                    </article>
                </div>
            </div>
        </section>
    );
}

function Stacks() {
    const points = [
        ['Counted in one photo', 'Line up your stacks and take one picture. PokerCreator.ai reads every chip and adds up the value.'],
        ['Checked, not guessed', 'Chips that are hard to read are highlighted for you. Nothing you post is a silent guess.'],
        ['Tracked level by level', 'Every count lands on the event timeline: current stack, big blinds, your peak and the swings.'],
        ['Stories and posters', 'Turn any count into a stack story, or the whole day into a chart poster, in one tap.'],
    ];
    return (
        <section id="stacks" className={styles.section}>
            <div className={`${styles.wrap} ${styles.split}`}>
                <div className={styles.reveal}>
                    <Overline>A tournament is a story, too</Overline>
                    <h2 className={styles.h2}>Snap the stack. <em>Show the climb.</em></h2>
                    <p className={styles.sectionLede}>
                        Photograph your stack on every break and PokerCreator.ai keeps the count, the chip set and the
                        graph from level to level. The climb, the comeback or the deep run is there when you want to
                        post it.
                    </p>
                    <dl className={styles.points}>
                        {points.map(([t, d]) => (
                            <div key={t}>
                                <dt>{t}</dt>
                                <dd>{d}</dd>
                            </div>
                        ))}
                    </dl>
                </div>
                <div className={`${styles.pair} ${styles.reveal}`}>
                    <Phone src="/screens/stack-details.jpg" alt="Stack details: an AI count of 24,500 with uncertain chips highlighted" className={styles.pairA} />
                    <Phone src="/screens/chart-poster.jpg" alt="A chart poster of a tournament stack, ready to share" className={styles.pairB} />
                    <div className={`${styles.stat} ${styles.statB} dark-island`} aria-hidden="true">
                        <span>vs start</span>
                        <strong className={styles.up}>▲ 13.7%</strong>
                    </div>
                </div>
            </div>
        </section>
    );
}

function Problem() {
    const pains = [
        ['Editing eats your evening', 'A 30-second clip turns into hours of cutting, captions and graphics. After a long session at the table, that’s the last thing you want to do.'],
        ['The tools take ages to learn', 'Editing apps, keyframes, overlays, an equity calculator on the side: it takes weeks before your posts look the way you want, and most players give up first.'],
        ['Hands go stale fast', 'Your feed moves on in hours. A deep run posted next week is old news; the time to post is on the break, while everyone still cares.'],
    ];
    const rows = [
        ['Weeks learning an editing app before your first post', 'Your first Reel in minutes, no editing skills needed'],
        ['Hours in an editing app for a 30-second clip', 'A finished Reel before the break is over'],
        ['Typing the hole cards, the board and the pot in by hand', 'Read from your clip; you just check them'],
        ['Working out the equity on a calculator', 'The equity on every street, built in'],
        ['Building the graphics yourself, or paying someone to', 'Hand overlays and runouts that look right first time'],
        ['A wrong board in your comments', 'Cards and counts checked before anything is posted'],
        ['Posting the next day, when the moment has passed', 'Posting on the break, while it’s still live'],
    ];
    return (
        <section id="why" className={`${styles.section} ${styles.sectionTint}`}>
            <div className={styles.wrap}>
                <div className={`${styles.sectionHead} ${styles.reveal}`}>
                    <Overline>The problem</Overline>
                    <h2 className={styles.h2}>Posting your hands <em>shouldn’t be a second job.</em></h2>
                    <p className={styles.sectionLede}>
                        Most players who want to be on social media already have the hands worth posting. What stops
                        them is everything between the table and the post.
                    </p>
                </div>
                <ul className={styles.pains}>
                    {pains.map(([title, body]) => (
                        <li key={title} className={styles.reveal}>
                            <h3>{title}</h3>
                            <p>{body}</p>
                        </li>
                    ))}
                </ul>
                <p className={`${styles.sectionLede} ${styles.painsTurn} ${styles.reveal}`}>
                    PokerCreator.ai does that part, so posting takes minutes instead of an evening.
                </p>
                <div className={`${styles.compare} ${styles.reveal}`} role="table" aria-label="Posting poker content, until now and with PokerCreator.ai">
                    <div className={styles.compareHead} role="row">
                        <span role="columnheader">Until now</span>
                        <span role="columnheader">With PokerCreator.ai</span>
                    </div>
                    {rows.map(([before, after]) => (
                        <div key={before} className={styles.compareRow} role="row">
                            <span className={styles.before} role="cell">{before}</span>
                            <span className={styles.after} role="cell">{after}</span>
                        </div>
                    ))}
                </div>
            </div>
        </section>
    );
}

function Formats() {
    const formats = [
        {
            icon: <path d="M7 3.5h10a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5ZM10.5 9.5v5l4-2.5-4-2.5Z" />,
            title: 'Short-form that earns the pause',
            body: 'Reels, Shorts and TikToks built around the decision, the sweat and the reveal: a hook in the first second, the hand on screen, the runout to finish.',
        },
        {
            icon: <path d="M4 19.5h16M6.5 16V11M10.5 16V7M14.5 16V9.5M18.5 16V5" />,
            title: 'Stack updates without the paperwork',
            body: 'Snap your stack on the break and post where you stand: chips, big blinds, the field. At the end of the day, the whole climb on one chart.',
        },
        {
            icon: <path d="M12 3.5c3 3.2 6.5 6 6.5 9.4a3.6 3.6 0 0 1-6 2.6c.3 1.6 1 3 2 4H9.5c1-1 1.7-2.4 2-4a3.6 3.6 0 0 1-6-2.6C5.5 9.5 9 6.7 12 3.5Z" />,
            title: 'A story your followers can follow',
            body: 'Hands, stacks and levels belong to one event, so every post adds a chapter. Build a style people recognise, and keep showing up.',
        },
    ];
    return (
        <section id="formats" className={styles.section}>
            <div className={styles.wrap}>
                <div className={`${styles.sectionHead} ${styles.reveal}`}>
                    <Overline>What you can make</Overline>
                    <h2 className={styles.h2}>One tournament. <em>A whole creator story.</em></h2>
                    <p className={styles.sectionLede}>
                        The posts you already want to make, from a quick clip on your break to the story of the
                        whole event, without the editing in between.
                    </p>
                </div>
                <div className={styles.formatGrid}>
                    {formats.map(f => (
                        <article key={f.title} className={`${styles.format} ${styles.reveal}`}>
                            <span className={styles.formatIcon} aria-hidden="true">
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{f.icon}</svg>
                            </span>
                            <h3>{f.title}</h3>
                            <p>{f.body}</p>
                        </article>
                    ))}
                </div>
                <p className={`${styles.formatNote} ${styles.reveal}`}>
                    <strong>Made so you show up consistently.</strong> When a post takes minutes instead of an
                    evening, you post every break, not once a tournament, and your followers get the whole run.
                </p>
            </div>
        </section>
    );
}

function HowItWorks() {
    const steps = [
        ['Capture', 'Film the table, the all-in or your stack on the break, on your phone.'],
        ['Shape', 'Pick the hook and check the hand: the cards, the action and the count.'],
        ['Create', 'Choose the format and add the runout, your text and stickers to make it yours.'],
        ['Post', 'Export for Reels, Shorts or TikTok. The tournament story keeps building in the app.'],
    ];
    return (
        <section id="how" className={`${styles.section} ${styles.sectionTint}`}>
            <div className={styles.wrap}>
                <div className={`${styles.sectionHead} ${styles.reveal}`}>
                    <Overline>How it works</Overline>
                    <h2 className={styles.h2}>Four steps to a <em>better poker post.</em></h2>
                </div>
                <ol className={styles.steps}>
                    {steps.map(([t, d], i) => (
                        <li key={t} className={styles.reveal}>
                            <span className={styles.stepNum}>{i + 1}</span>
                            <h3>{t}</h3>
                            <p>{d}</p>
                        </li>
                    ))}
                </ol>
            </div>
        </section>
    );
}

function Pricing() {
    const pro = [
        'Hand editor: hooks, hand overlays and runout reels',
        '9:16 exports for Reels, Shorts and TikTok',
        'Stack counts from one photo, any chip set',
        'Event timelines, stack stories and chart posters',
    ];
    return (
        <section id="pricing" className={styles.section}>
            <div className={styles.wrap}>
                <div className={`${styles.sectionHead} ${styles.sectionHeadCenter} ${styles.reveal}`}>
                    <Overline>Pricing</Overline>
                    <h2 className={styles.h2}>One plan. <em>Everything unlocked.</em></h2>
                    <p className={styles.sectionLede}>
                        PokerCreator.ai Pro is the whole studio. Pay monthly, or go yearly, save over 40% and try it free for 7 days first.
                    </p>
                </div>

                <div className={styles.priceGrid}>
                    <article className={`${styles.price} ${styles.reveal}`}>
                        <span className={styles.kicker}>Pro · Monthly</span>
                        <p className={styles.amount}>{PRO_MONTHLY}<span>/ month</span></p>
                        <p className={styles.priceNote}>Billed every month. Cancel any time.</p>
                        <ul className={styles.priceList}>
                            {pro.map(f => <li key={f}>{f}</li>)}
                            <li className={styles.priceSoon}>AI hook and caption ideas <Soon /></li>
                        </ul>
                    </article>

                    <article className={`${styles.price} ${styles.priceBest} ${styles.reveal}`}>
                        <span className={styles.kicker}>Pro · Yearly <span className={styles.badge}>Save 44%</span></span>
                        <p className={styles.amount}>{PRO_YEARLY}<span>/ year</span></p>
                        <p className={styles.priceNote}>7 days free, then {PRO_YEARLY_PER_MONTH} a month, billed once a year.</p>
                        <ul className={styles.priceList}>
                            {pro.map(f => <li key={f}>{f}</li>)}
                            <li className={styles.priceSoon}>AI hook and caption ideas <Soon /></li>
                        </ul>
                    </article>
                </div>
                <div className={`${styles.priceCta} ${styles.reveal}`}>
                    <TrackedLink href={TRY_URL} className={styles.btnPrimary} event="Sign Up CTA Click" data={{ location: 'pricing' }}>
                        Try it free
                    </TrackedLink>
                    <span>Your first reel is on us. Go Pro when you want more.</span>
                </div>
                <p className={`${styles.priceFoot} ${styles.reveal}`}>
                    Prices in US dollars. Also on your phone: <a href={APP_STORE_URL} target="_blank" rel="noopener noreferrer">Poker Creator AI on the App Store</a>.
                </p>
            </div>
        </section>
    );
}

function Faq() {
    const faqs = [
        ['Who is PokerCreator.ai for?', 'Every poker player. You don’t need followers, editing skills or any qualification to be a creator: if you can film the all-in on your phone, you can post it. Vloggers and streamers save hours too.'],
        ['Do I need editing skills?', 'No. You capture, check the hand and pick the story. The formats are designed for you; making it yours is optional.'],
        ['What does it cost?', `PokerCreator.ai Pro is ${PRO_MONTHLY} a month or ${PRO_YEARLY} a year, with everything included. The yearly plan starts with a 7-day free trial. One subscription works in the web studio and in the iPhone app.`],
        ['Can I film at the table?', 'At most events you can have your phone with you and film the all-in. Filming more than that, at events like the WSOP, Triton or PokerStars, usually needs a media pass. When in doubt, ask the floor.'],
        ['What if it reads a card or a stack wrong?', 'Anything uncertain is highlighted for you to check, and you can change any card or stack before you post. Nothing is shared until you confirm it.'],
        ['When can I get it?', 'Now, in your browser. Sign up at app.pokercreator.ai and your first reel is free.'],
        ['Do I need special chips?', 'No. Any chip set works. Photograph each denomination once and its colour and value are picked up for you.'],
    ];
    return (
        <section id="faq" className={styles.section}>
            <div className={`${styles.wrap} ${styles.faqGrid}`}>
                <div className={styles.reveal}>
                    <Overline>FAQ</Overline>
                    <h2 className={styles.h2}>Questions, <em>answered.</em></h2>
                    <p className={styles.sectionLede}>
                        Something else? <a href="/support" className={styles.inlineLink}>Ask us</a>.
                    </p>
                </div>
                <div className={styles.faqList}>
                    {faqs.map(([q, a]) => (
                        <details key={q} className={styles.faq}>
                            <summary>{q}</summary>
                            <p>{a}</p>
                        </details>
                    ))}
                </div>
            </div>
        </section>
    );
}

function Closing() {
    return (
        <section id="signup" className={`${styles.closing} ${styles.sectionTint}`}>
            <div className={`${styles.wrap} ${styles.closingInner} ${styles.reveal}`}>
                <h2 className={styles.display}>Your next deep run, <em>ready to post.</em></h2>
                <p className={styles.lede}>Anyone with a phone can be a poker creator now. Your first reel is on us.</p>
                <div className={styles.closingForm}>
                    <TrackedLink href={TRY_URL} className={styles.btnPrimary} event="Sign Up CTA Click" data={{ location: 'closing' }}>
                        Try it free
                    </TrackedLink>
                </div>
            </div>
        </section>
    );
}

export default function Home() {
    return (
        <>
            <SiteNav />
            <main>
                <Hero />
                <MadeFor />
                <Problem />
                <Formats />
                <Studio />
                <Stacks />
                <HowItWorks />
                <Pricing />
                <Faq />
                <Closing />
            </main>
            <SiteFooter />
        </>
    );
}
