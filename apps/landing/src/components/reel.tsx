'use client';

// A generated hand reel, playing silently on a loop like a feed would show it.
// It only plays while on screen, and not at all for visitors who ask for
// reduced motion: they get the poster and a play button instead.
//
// With `feed`, it is dressed as a post in a vertical-video feed: a title, the
// like / comment / share rail, the poster's handle and the caption, all drawn
// here (no platform logos). Tapping the video pauses it, as in the apps.

import { useEffect, useRef, useState } from 'react';
import styles from './reel.module.css';

export type Feed = { handle: string; caption: string; likes: string; comments: string; shares: string };

function FeedChrome({ feed }: { feed: Feed }) {
    return (
        <div className={styles.feed} aria-hidden="true">
            <div className={styles.feedTop}>
                <span>Reels</span>
                <svg viewBox="0 0 24 24"><rect x="3" y="6.5" width="13" height="11" rx="2.5" /><path d="M16 10.5l4.5-2.5v8L16 13.5" /></svg>
            </div>
            <ul className={styles.rail}>
                <li>
                    <svg viewBox="0 0 24 24"><path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.3 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10Z" /></svg>
                    <span>{feed.likes}</span>
                </li>
                <li>
                    <svg viewBox="0 0 24 24"><path d="M20 11.5a8 8 0 0 1-11.8 7L4 19.5l1.1-3.9A8 8 0 1 1 20 11.5Z" /></svg>
                    <span>{feed.comments}</span>
                </li>
                <li>
                    <svg viewBox="0 0 24 24"><path d="M21 4 10.5 13.5M21 4l-6.5 16-4-6.5L4 9.5 21 4Z" /></svg>
                    <span>{feed.shares}</span>
                </li>
                <li>
                    <svg viewBox="0 0 24 24"><circle cx="6" cy="12" r="1.2" /><circle cx="12" cy="12" r="1.2" /><circle cx="18" cy="12" r="1.2" /></svg>
                </li>
                <li><i className={styles.audioThumb} /></li>
            </ul>
            <div className={styles.meta}>
                <div className={styles.who}>
                    <i className={styles.avatar} />
                    <strong>{feed.handle}</strong>
                    <span className={styles.follow}>Follow</span>
                </div>
                <p className={styles.caption}>{feed.caption}</p>
                <p className={styles.audio}>♪ Original audio</p>
            </div>
        </div>
    );
}

export function Reel({ src, poster, label, feed, className = '' }: { src: string; poster: string; label: string; feed?: Feed; className?: string }) {
    const ref = useRef<HTMLVideoElement>(null);
    const [playing, setPlaying] = useState(false);

    useEffect(() => {
        const video = ref.current;
        if (!video) return;
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        // A play() refused while the page was in the background is not retried by
        // the observer, so try again whenever the page or the video becomes ready.
        let inView = false;
        const sync = () => {
            if (inView && !document.hidden) video.play().catch(() => {});
            else video.pause();
        };
        const io = new IntersectionObserver(([entry]) => {
            inView = entry.isIntersecting;
            sync();
        }, { threshold: 0.25 });
        io.observe(video);
        document.addEventListener('visibilitychange', sync);
        video.addEventListener('canplay', sync);
        return () => {
            io.disconnect();
            document.removeEventListener('visibilitychange', sync);
            video.removeEventListener('canplay', sync);
        };
    }, []);

    const toggle = () => {
        const video = ref.current;
        if (!video) return;
        if (video.paused) video.play().catch(() => {});
        else video.pause();
    };

    return (
        <div className={`${styles.reel} dark-island ${className}`}>
            <video
                ref={ref}
                src={src}
                poster={poster}
                muted
                loop
                playsInline
                preload="metadata"
                aria-label={label}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
            />
            {feed ? (
                <>
                    <FeedChrome feed={feed} />
                    <button type="button" className={styles.tap} onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}>
                        {!playing && <span className={styles.bigPlay} aria-hidden="true"><span className={styles.play} /></span>}
                    </button>
                </>
            ) : (
                <button type="button" className={styles.toggle} onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}>
                    <span className={playing ? styles.pause : styles.play} aria-hidden="true" />
                </button>
            )}
        </div>
    );
}
