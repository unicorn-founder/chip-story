"use client"

import { useState, useEffect, useRef, ReactNode } from "react";

const COLORS = {
    bg: "#0B0E0F",
    bgCard: "#131819",
    bgCardHover: "#1a1f21",
    border: "#1f2729",
    borderHover: "#2a3634",
    green: "#1B8C5A",
    greenLight: "#22B573",
    greenDim: "#15704A",
    greenGlow: "rgba(27, 140, 90, 0.15)",
    gold: "#C9A84C",
    goldDim: "rgba(201, 168, 76, 0.12)",
    white: "#E8EAE9",
    grey: "#7A8584",
    greyLight: "#9EAAA8",
    greyDark: "#3a4544",
};

const PORTAL = "https://portal.chipsstory.com";

function useInView(threshold = 0.15): [React.RefObject<HTMLDivElement | null>, boolean] {
    const ref = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(false);
    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        const obs = new IntersectionObserver(
            ([e]) => { if (e.isIntersecting) { setVisible(true); obs.disconnect(); } },
            { threshold }
        );
        obs.observe(el);
        return () => obs.disconnect();
    }, [threshold]);
    return [ref, visible];
}

function FadeIn({ children, delay = 0, className = "" }: { children: ReactNode; delay?: number; className?: string }) {
    const [ref, visible] = useInView();
    return (
        <div
            ref={ref}
            className={className}
            style={{
                opacity: visible ? 1 : 0,
                transform: visible ? "translateY(0)" : "translateY(28px)",
                transition: `opacity 0.7s cubic-bezier(0.23,1,0.32,1) ${delay}s, transform 0.7s cubic-bezier(0.23,1,0.32,1) ${delay}s`,
            }}
        >
            {children}
        </div>
    );
}

function ChipIcon({ color, size = 20 }: { color: string; size?: number }) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="10" fill={color} opacity="0.85" />
            <circle cx="12" cy="12" r="10" stroke="#fff" strokeWidth="1.2" opacity="0.25" />
            <circle cx="12" cy="12" r="6" stroke="#fff" strokeWidth="0.8" opacity="0.2" />
            <rect x="1" y="11" width="4" height="2" rx="1" fill="#fff" opacity="0.2" />
            <rect x="19" y="11" width="4" height="2" rx="1" fill="#fff" opacity="0.2" />
            <rect x="11" y="1" width="2" height="4" rx="1" fill="#fff" opacity="0.2" />
            <rect x="11" y="19" width="2" height="4" rx="1" fill="#fff" opacity="0.2" />
        </svg>
    );
}

function Nav() {
    const [scrolled, setScrolled] = useState(false);
    useEffect(() => {
        const h = () => setScrolled(window.scrollY > 40);
        window.addEventListener("scroll", h);
        return () => window.removeEventListener("scroll", h);
    }, []);

    return (
        <nav style={{
            position: "fixed", top: 0, left: 0, right: 0, zIndex: 100,
            padding: "16px 32px",
            display: "flex", justifyContent: "space-between", alignItems: "center",
            background: scrolled ? "rgba(11,14,15,0.9)" : "transparent",
            backdropFilter: scrolled ? "blur(20px)" : "none",
            borderBottom: scrolled ? `1px solid ${COLORS.border}` : "1px solid transparent",
            transition: "all 0.3s ease",
        }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div style={{
                    width: 36, height: 36, borderRadius: "50%",
                    background: `linear-gradient(135deg, ${COLORS.green}, ${COLORS.greenLight})`,
                    display: "flex", alignItems: "center", justifyContent: "center",
                    fontSize: 13, fontWeight: 800, color: "#fff",
                    boxShadow: `0 0 24px ${COLORS.greenGlow}`,
                }}>CS</div>
                <span style={{ fontWeight: 700, fontSize: "1.2rem", letterSpacing: "-0.3px", color: COLORS.white }}>
          Chips Story
        </span>
            </div>
            <div style={{ display: "flex", gap: 28, alignItems: "center" }}>
                <a className="nav-link" href="#api" style={{ color: COLORS.greyLight, textDecoration: "none", fontSize: "0.9rem", fontWeight: 500, whiteSpace: "nowrap" }}>Why the API</a>
                <a className="nav-link" href="#how" style={{ color: COLORS.greyLight, textDecoration: "none", fontSize: "0.9rem", fontWeight: 500, whiteSpace: "nowrap" }}>How it works</a>
                <a className="nav-link" href={`${PORTAL}/docs`} style={{ color: COLORS.greyLight, textDecoration: "none", fontSize: "0.9rem", fontWeight: 500 }}>Docs</a>
                <a href={PORTAL} style={{
                    padding: "10px 24px", borderRadius: 50,
                    background: `linear-gradient(135deg, ${COLORS.green}, ${COLORS.greenLight})`,
                    color: "#fff", fontWeight: 600, fontSize: "0.9rem", textDecoration: "none",
                    boxShadow: `0 0 30px ${COLORS.greenGlow}`,
                    transition: "transform 0.3s, box-shadow 0.3s",
                    whiteSpace: "nowrap",
                }}>Get an API key</a>
            </div>
            <style>{`@media (max-width: 720px) { .nav-link { display: none; } }`}</style>
        </nav>
    );
}

function Hero() {
    return (
        <section style={{
            minHeight: "100vh", display: "flex", flexDirection: "column",
            justifyContent: "center", alignItems: "center", textAlign: "center",
            padding: "140px 24px 60px", position: "relative", overflow: "hidden",
        }}>
            {/* Glow */}
            <div style={{
                position: "absolute", top: "-30%", left: "50%", transform: "translateX(-50%)",
                width: 900, height: 900, borderRadius: "50%",
                background: `radial-gradient(circle, ${COLORS.greenGlow} 0%, transparent 65%)`,
                pointerEvents: "none",
            }} />
            {/* Subtle table felt texture lines */}
            <div style={{
                position: "absolute", inset: 0, opacity: 0.015, pointerEvents: "none",
                backgroundImage: `repeating-linear-gradient(0deg, transparent, transparent 2px, #fff 2px, #fff 3px)`,
                backgroundSize: "100% 4px",
            }} />

            <FadeIn delay={0.1}>
                <h1 style={{
                    fontSize: "clamp(2.8rem, 7vw, 5rem)", fontWeight: 900,
                    lineHeight: 1.05, letterSpacing: -2, maxWidth: 820,
                    color: COLORS.white,
                }}>
                    Count poker chips with{" "}
                    <span style={{
                        background: `linear-gradient(135deg, ${COLORS.green}, ${COLORS.greenLight})`,
                        WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
                    }}>one API call</span>
                </h1>
            </FadeIn>

            <FadeIn delay={0.2}>
                <p style={{
                    fontSize: "1.15rem", color: COLORS.grey, maxWidth: 560,
                    margin: "24px auto 40px", lineHeight: 1.7, fontWeight: 300,
                }}>
                    Send a photo of stacked chips, get back the chip count, the per-stack
                    breakdown, and the total value as structured JSON. Built for casinos,
                    tournament organisers, and streamers.
                </p>
            </FadeIn>

            <FadeIn delay={0.3}>
                <div style={{ display: "flex", gap: 14, flexWrap: "wrap", justifyContent: "center" }}>
                    <a href={PORTAL} style={{
                        padding: "14px 32px", borderRadius: 50,
                        background: `linear-gradient(135deg, ${COLORS.green}, ${COLORS.greenLight})`,
                        color: "#fff", fontWeight: 600, fontSize: "1rem", textDecoration: "none",
                        boxShadow: `0 4px 30px ${COLORS.greenGlow}`,
                        transition: "transform 0.3s",
                    }}>Get an API key</a>
                    <a href={`${PORTAL}/docs`} style={{
                        padding: "14px 32px", borderRadius: 50,
                        background: "transparent", color: COLORS.white,
                        border: `1px solid ${COLORS.border}`,
                        fontWeight: 600, fontSize: "1rem", textDecoration: "none",
                        transition: "border-color 0.3s",
                    }}>Read the docs</a>
                </div>
            </FadeIn>

            <FadeIn delay={0.5}>
                <ApiDemo />
            </FadeIn>

            <style>{`@keyframes pulse { 0%,100%{opacity:1}50%{opacity:0.3} }`}</style>
        </section>
    );
}

function ApiDemo() {
    const request = `curl https://api.chipsstory.com/api/v1/count \\
  -H "Authorization: Bearer $CHIPS_STORY_KEY" \\
  -F image=@table.jpg \\
  -F 'denominations=[{"value":25},{"value":100},{"value":500}]'`;

    const response = `{
  "object": "chip_count",
  "total": 4725,
  "chip_count": 47,
  "stack_count": 3,
  "stacks": [
    { "value": 25,  "count": 20, "subtotal": 500,  "resolved_by": "ocr" },
    { "value": 100, "count": 17, "subtotal": 1700, "resolved_by": "ocr" },
    { "value": 500, "count": 5,  "subtotal": 2500, "resolved_by": "ocr" }
  ],
  "usage": { "units": 1, "quota_remaining": 249 }
}`;

    return (
        <div style={{
            marginTop: 64, width: "min(680px, 92vw)", textAlign: "left",
            borderRadius: 18, background: COLORS.bgCard,
            border: `1px solid ${COLORS.border}`, overflow: "hidden",
            boxShadow: `0 40px 80px rgba(0,0,0,0.6), 0 0 80px ${COLORS.greenGlow}`,
        }}>
            <div style={{
                display: "flex", alignItems: "center", gap: 8,
                padding: "12px 18px", borderBottom: `1px solid ${COLORS.border}`,
            }}>
                {["#D44B4B", "#C9A84C", "#22B573"].map(c => (
                    <span key={c} style={{ width: 10, height: 10, borderRadius: "50%", background: c, opacity: 0.7 }} />
                ))}
                <span style={{ marginLeft: 10, fontSize: "0.7rem", color: COLORS.grey, fontFamily: "monospace" }}>
                    POST /api/v1/count
                </span>
            </div>
            <pre style={{
                margin: 0, padding: "18px 20px", fontSize: "0.72rem", lineHeight: 1.65,
                color: COLORS.greyLight, fontFamily: "monospace",
                overflowX: "auto", borderBottom: `1px solid ${COLORS.border}`,
            }}>{request}</pre>
            <pre style={{
                margin: 0, padding: "18px 20px", fontSize: "0.72rem", lineHeight: 1.65,
                color: COLORS.greenLight, fontFamily: "monospace", overflowX: "auto",
                background: "rgba(27,140,90,0.04)",
            }}>{response}</pre>
        </div>
    );
}

function Features() {
    const features = [
        { icon: "🧮", title: "Counts and values", desc: "One request returns the chip count, a per-stack and per-denomination breakdown with subtotals, and the total value on the table." },
        { icon: "🔍", title: "Reads the chip faces", desc: "Denominations come from the printed face of the chips first, with colour matching as a fallback — and every value tells you how it was resolved." },
        { icon: "🚦", title: "Honest about uncertainty", desc: "Stacks that need a human look are flagged needs_review, and if a fallback path was used the response says so in a degraded block. No silent guesses." },
        { icon: "📐", title: "Framing feedback", desc: "Enable strict framing and the API rejects photos it can't count reliably, so bad captures fail fast instead of returning bad numbers." },
        { icon: "📊", title: "Metering built in", desc: "Every response reports your remaining quota, usage is visible in the dashboard, and failed requests on our side are never counted against you." },
        { icon: "🃏", title: "Any chip set", desc: "You define the denominations in play — values, colours, or both — per request. No pre-registration, no fixed chip catalogue." },
    ];

    return (
        <section id="api" style={{ padding: "100px 24px", maxWidth: 1080, margin: "0 auto" }}>
            <FadeIn>
                <p style={{ fontSize: "0.8rem", color: COLORS.gold, fontWeight: 700, textTransform: "uppercase", letterSpacing: 3, textAlign: "center", marginBottom: 14 }}>
                    Why the API
                </p>
                <h2 style={{ fontSize: "clamp(1.8rem, 4vw, 2.8rem)", fontWeight: 800, textAlign: "center", letterSpacing: -1, color: COLORS.white, marginBottom: 56 }}>
                    Computer vision for the felt, as an endpoint
                </h2>
            </FadeIn>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16 }}>
                {features.map((f, i) => (
                    <FadeIn key={i} delay={i * 0.08}>
                        <div style={{
                            background: COLORS.bgCard, border: `1px solid ${COLORS.border}`,
                            borderRadius: 14, padding: "32px 24px",
                            transition: "all 0.35s cubic-bezier(0.23,1,0.32,1)",
                            cursor: "default", height: "100%",
                        }}
                             onMouseEnter={(e: React.MouseEvent<HTMLDivElement>) => {
                                 e.currentTarget.style.transform = "translateY(-4px)";
                                 e.currentTarget.style.borderColor = COLORS.borderHover;
                                 e.currentTarget.style.background = COLORS.bgCardHover;
                             }}
                             onMouseLeave={(e: React.MouseEvent<HTMLDivElement>) => {
                                 e.currentTarget.style.transform = "translateY(0)";
                                 e.currentTarget.style.borderColor = COLORS.border;
                                 e.currentTarget.style.background = COLORS.bgCard;
                             }}
                        >
                            <div style={{
                                width: 44, height: 44, borderRadius: 10,
                                background: COLORS.greenGlow,
                                display: "flex", alignItems: "center", justifyContent: "center",
                                fontSize: "1.3rem", marginBottom: 18,
                            }}>{f.icon}</div>
                            <h3 style={{ fontSize: "1.05rem", fontWeight: 700, color: COLORS.white, marginBottom: 8 }}>{f.title}</h3>
                            <p style={{ fontSize: "0.88rem", color: COLORS.grey, lineHeight: 1.65, fontWeight: 300 }}>{f.desc}</p>
                        </div>
                    </FadeIn>
                ))}
            </div>
        </section>
    );
}

function HowItWorks() {
    const steps = [
        { title: "Create a key", desc: "Sign up in the developer portal and issue an API key. The free tier includes 250 requests a month — no card required." },
        { title: "POST a photo", desc: "Send the image and the denominations in play to /api/v1/count — multipart or JSON, whichever fits your stack. Try it live in the portal playground first." },
        { title: "Use the JSON", desc: "Get back the count, per-stack subtotals, the total value, and confidence signals — ready to feed a tournament clock, an overlay, or a floor report." },
    ];

    return (
        <section id="how" style={{ padding: "100px 24px", maxWidth: 700, margin: "0 auto" }}>
            <FadeIn>
                <p style={{ fontSize: "0.8rem", color: COLORS.gold, fontWeight: 700, textTransform: "uppercase", letterSpacing: 3, textAlign: "center", marginBottom: 14 }}>
                    How it works
                </p>
                <h2 style={{ fontSize: "clamp(1.8rem, 4vw, 2.8rem)", fontWeight: 800, textAlign: "center", letterSpacing: -1, color: COLORS.white, marginBottom: 56 }}>
                    Photo in. Numbers out.
                </h2>
            </FadeIn>

            <div style={{ display: "flex", flexDirection: "column", gap: 0, position: "relative" }}>
                <div style={{
                    position: "absolute", left: 27, top: 36, bottom: 36, width: 2,
                    background: `linear-gradient(to bottom, ${COLORS.green}, ${COLORS.border})`,
                }} />
                {steps.map((s, i) => (
                    <FadeIn key={i} delay={i * 0.12}>
                        <div style={{ display: "flex", gap: 24, alignItems: "flex-start", padding: "20px 0" }}>
                            <div style={{
                                width: 54, height: 54, minWidth: 54, borderRadius: "50%",
                                background: COLORS.bgCard, border: `2px solid ${COLORS.green}`,
                                display: "flex", alignItems: "center", justifyContent: "center",
                                fontWeight: 800, fontSize: "1.05rem", color: COLORS.greenLight,
                                fontFamily: "monospace", position: "relative", zIndex: 1,
                            }}>{i + 1}</div>
                            <div>
                                <h3 style={{ fontSize: "1.1rem", fontWeight: 700, color: COLORS.white, marginBottom: 6 }}>{s.title}</h3>
                                <p style={{ color: COLORS.grey, fontSize: "0.92rem", lineHeight: 1.65, fontWeight: 300 }}>{s.desc}</p>
                            </div>
                        </div>
                    </FadeIn>
                ))}
            </div>
        </section>
    );
}

function AppMention() {
    return (
        <section style={{ padding: "20px 24px 60px", maxWidth: 700, margin: "0 auto" }}>
            <FadeIn>
                <div style={{
                    display: "flex", gap: 20, alignItems: "center", flexWrap: "wrap",
                    padding: "28px 32px", borderRadius: 16,
                    background: COLORS.bgCard, border: `1px solid ${COLORS.border}`,
                }}>
                    <div style={{ display: "flex", gap: 4 }}>
                        <ChipIcon color={COLORS.gold} size={26} />
                        <ChipIcon color="#3B8DD4" size={26} />
                        <ChipIcon color="#D44B4B" size={26} />
                    </div>
                    <div style={{ flex: 1, minWidth: 240 }}>
                        <h3 style={{ fontSize: "1rem", fontWeight: 700, color: COLORS.white, marginBottom: 4 }}>
                            Playing, not building?
                        </h3>
                        <p style={{ fontSize: "0.85rem", color: COLORS.grey, lineHeight: 1.6, fontWeight: 300 }}>
                            The Chips Story mobile app puts the same counting engine in your pocket —
                            snap your stack at every break and track your tournament journey.
                        </p>
                    </div>
                </div>
            </FadeIn>
        </section>
    );
}

function CTA() {
    return (
        <section id="get-started" style={{ padding: "40px 24px 100px", textAlign: "center" }}>
            <FadeIn>
                <div style={{
                    maxWidth: 640, margin: "0 auto", padding: "64px 40px",
                    borderRadius: 20, background: COLORS.bgCard,
                    border: `1px solid ${COLORS.border}`, position: "relative",
                    overflow: "hidden",
                }}>
                    {/* Gradient border glow */}
                    <div style={{
                        position: "absolute", top: -1, left: "20%", right: "20%", height: 1,
                        background: `linear-gradient(90deg, transparent, ${COLORS.green}, transparent)`,
                    }} />

                    <h2 style={{ fontSize: "clamp(1.6rem, 3vw, 2.2rem)", fontWeight: 800, letterSpacing: -0.5, color: COLORS.white, marginBottom: 12 }}>
                        Start counting today
                    </h2>
                    <p style={{ color: COLORS.grey, fontSize: "1rem", marginBottom: 32, fontWeight: 300 }}>
                        Free tier with 250 requests a month. Issue a key, open the playground,
                        and make your first count in minutes.
                    </p>

                    <div style={{ display: "flex", gap: 14, flexWrap: "wrap", justifyContent: "center" }}>
                        <a href={PORTAL} style={{
                            padding: "14px 32px", borderRadius: 50,
                            background: `linear-gradient(135deg, ${COLORS.green}, ${COLORS.greenLight})`,
                            color: "#fff", fontWeight: 600, fontSize: "0.95rem", textDecoration: "none",
                            boxShadow: `0 4px 24px ${COLORS.greenGlow}`,
                        }}>Get an API key</a>
                        <a href={`${PORTAL}/docs`} style={{
                            padding: "14px 32px", borderRadius: 50,
                            background: "transparent", color: COLORS.white,
                            border: `1px solid ${COLORS.border}`,
                            fontWeight: 600, fontSize: "0.95rem", textDecoration: "none",
                        }}>Read the docs</a>
                    </div>
                </div>
            </FadeIn>
        </section>
    );
}

function Footer() {
    return (
        <footer style={{
            padding: "32px 32px", borderTop: `1px solid ${COLORS.border}`,
            display: "flex", justifyContent: "space-between", alignItems: "center",
            fontSize: "0.8rem", color: COLORS.greyDark, flexWrap: "wrap", gap: 16,
        }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <div style={{
                    width: 28, height: 28, borderRadius: "50%",
                    background: `linear-gradient(135deg, ${COLORS.green}, ${COLORS.greenLight})`,
                    display: "flex", alignItems: "center", justifyContent: "center",
                    fontSize: 10, fontWeight: 800, color: "#fff",
                }}>CS</div>
                <span style={{ fontWeight: 600, color: COLORS.grey }}>Chips Story</span>
            </div>
            <div style={{ display: "flex", gap: 20 }}>
                <a href={`${PORTAL}/docs`} style={{ color: COLORS.greyDark, textDecoration: "none" }}>API Docs</a>
                <a href="/privacy" style={{ color: COLORS.greyDark, textDecoration: "none" }}>Privacy</a>
                <a href="/terms" style={{ color: COLORS.greyDark, textDecoration: "none" }}>Terms</a>
                <a href="/support" style={{ color: COLORS.greyDark, textDecoration: "none" }}>Support</a>
            </div>
        </footer>
    );
}

export default function ChipsStoryLanding() {
    return (
        <div style={{ background: COLORS.bg, color: COLORS.white, minHeight: "100vh", fontFamily: "var(--font-outfit), 'Outfit', 'Sora', system-ui, sans-serif", WebkitFontSmoothing: "antialiased" }}>
            <Nav />
            <Hero />
            <Features />
            <HowItWorks />
            <AppMention />
            <CTA />
            <Footer />
        </div>
    );
}
