'use client';

// A generated hand reel, playing silently on a loop like a feed would show it.
// It only plays while on screen, and not at all for visitors who ask for
// reduced motion: they get the poster and a play button instead.

import { useEffect, useRef, useState } from 'react';
import styles from './reel.module.css';

export function Reel({ src, poster, label, className = '' }: { src: string; poster: string; label: string; className?: string }) {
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
            <button type="button" className={styles.toggle} onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}>
                <span className={playing ? styles.pause : styles.play} aria-hidden="true" />
            </button>
        </div>
    );
}
