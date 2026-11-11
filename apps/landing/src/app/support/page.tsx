"use client"

import { startTransition, useActionState, useState } from "react";
import { SiteFooter, SiteNav } from "../../components/chrome";
import { sendSupportMessage, type SupportState } from "./actions";

const initial: SupportState = { status: "idle", message: "" };

// The site tokens (globals.css), so these pages follow light and dark mode.
const COLORS = {
  bg: "var(--canvas)",
  bgCard: "var(--surface)",
  bgCardHover: "var(--raised)",
  border: "var(--border)",
  borderHover: "var(--border-strong)",
  green: "var(--accent-ink)",
  greenLight: "var(--accent-ink)",
  greenGlow: "var(--accent-soft)",
  gold: "var(--accent-ink)",
  white: "var(--text)",
  grey: "var(--text-2)",
  greyLight: "var(--text-2)",
  greyDark: "var(--text-3)",
};

function FAQItem({ question, answer }: { question: string; answer: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div
      style={{
        background: COLORS.bgCard,
        border: `1px solid ${open ? COLORS.borderHover : COLORS.border}`,
        borderRadius: 12,
        overflow: "hidden",
        transition: "border-color 0.3s",
      }}
    >
      <button
        onClick={() => setOpen(!open)}
        style={{
          width: "100%",
          padding: "18px 20px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          background: "none",
          border: "none",
          cursor: "pointer",
          fontFamily: "inherit",
          textAlign: "left",
        }}
      >
        <span style={{ fontSize: "0.95rem", fontWeight: 600, color: COLORS.white }}>
          {question}
        </span>
        <span
          style={{
            fontSize: "1.2rem",
            color: COLORS.green,
            transition: "transform 0.3s",
            transform: open ? "rotate(45deg)" : "rotate(0deg)",
            minWidth: 24,
            textAlign: "center",
          }}
        >
          +
        </span>
      </button>
      <div
        style={{
          maxHeight: open ? 300 : 0,
          overflow: "hidden",
          transition: "max-height 0.35s cubic-bezier(0.23,1,0.32,1)",
        }}
      >
        <p
          style={{
            padding: "0 20px 18px",
            fontSize: "0.9rem",
            color: COLORS.greyLight,
            lineHeight: 1.7,
            fontWeight: 300,
          }}
        >
          {answer}
        </p>
      </div>
    </div>
  );
}

export default function SupportPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [state, send, pending] = useActionState(sendSupportMessage, initial);

  const faqs = [
    {
      question: "How do I log my chip stack?",
      answer:
        "Tap the + button in the center of the navigation bar, take a photo of your chips, then enter the count for each denomination. It takes about 10 seconds.",
    },
    {
      question: "Do I need internet to use the app?",
      answer:
        "No. Chips Story works fully offline. Your data will sync automatically when you reconnect to the internet.",
    },
    {
      question: "How do I set up a new tournament?",
      answer:
        "Go to the Home tab and tap 'New Tournament'. Enter the tournament name, then map each chip color to its denomination. You only need to do this once per event.",
    },
    {
      question: "Can I use this with any chip set?",
      answer:
        "Yes. Chips Story works with any casino's chips. You define the color-denomination mapping yourself during tournament setup.",
    },
    {
      question: "Will the app count my chips automatically?",
      answer:
        "Not yet — AI chip counting is coming soon. For now, you enter the counts manually after taking a photo. We'll notify you when automatic counting is available.",
    },
    {
      question: "How do I delete my account and data?",
      answer:
        "Go to Profile → Settings → Delete Account. This permanently removes all your data within 30 days. You can also email us at felix@seip.consulting.",
    },
    {
      question: "Is my data shared with anyone?",
      answer:
        "No. We never sell your data. We only use third-party services (Supabase for storage, Mixpanel for anonymous analytics) to operate the app. See our Privacy Policy for details.",
    },
  ];

  const inputStyle = {
    width: "100%",
    padding: "14px 16px",
    borderRadius: 10,
    border: `1px solid ${COLORS.border}`,
    background: "rgba(255,255,255,0.03)",
    color: COLORS.white,
    fontSize: "0.95rem",
    fontFamily: "inherit",
    outline: "none",
    transition: "border-color 0.3s",
  };

  return (
    <div
      style={{
        background: COLORS.bg,
        color: COLORS.white,
        minHeight: "100vh",
        fontFamily: "var(--sans)",
        WebkitFontSmoothing: "antialiased",
      }}
    >
      {/* Nav */}
      <SiteNav />

      {/* Content */}
      <main style={{ maxWidth: 720, margin: "0 auto", padding: "64px 24px 100px" }}>
        <p
          style={{
            fontSize: "0.8rem",
            color: COLORS.gold,
            fontWeight: 700,
            textTransform: "uppercase",
            letterSpacing: 3,
            marginBottom: 14,
          }}
        >
          Support
        </p>

        <h1
          style={{
            fontSize: "clamp(2.6rem, 6vw, 3.75rem)",
            fontWeight: 800, fontFamily: "var(--display)",
            letterSpacing: "-0.04em",
            marginBottom: 12,
            color: COLORS.white,
          }}
        >
          How can we help?
        </h1>

        <p
          style={{
            fontSize: "0.95rem",
            color: COLORS.grey,
            marginBottom: 56,
            fontWeight: 300,
            lineHeight: 1.7,
          }}
        >
          Check the FAQs below or send us a message. We typically respond within
          24 hours.
        </p>

        {/* FAQ */}
        <div style={{ marginBottom: 64 }}>
          <h2
            style={{
              fontSize: "1.3rem",
              fontWeight: 700,
              color: COLORS.white,
              marginBottom: 20,
            }}
          >
            Frequently Asked Questions
          </h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {faqs.map((faq, i) => (
              <FAQItem key={i} question={faq.question} answer={faq.answer} />
            ))}
          </div>
        </div>

        {/* Contact form */}
        <div
          style={{
            padding: 32,
            borderRadius: 16,
            background: COLORS.bgCard,
            border: `1px solid ${COLORS.border}`,
          }}
        >
          <h2
            style={{
              fontSize: "1.3rem",
              fontWeight: 700,
              color: COLORS.white,
              marginBottom: 8,
            }}
          >
            Contact Us
          </h2>
          <p
            style={{
              fontSize: "0.9rem",
              color: COLORS.grey,
              marginBottom: 28,
              fontWeight: 300,
            }}
          >
            Can't find what you're looking for? Send us a message.
          </p>

          {state.status === "sent" ? (
            <div
              role="status"
              style={{
                padding: "20px 24px",
                borderRadius: 12,
                background: "var(--accent-soft)",
                border: `1px solid var(--border-strong)`,
                color: COLORS.greenLight,
                fontWeight: 600,
                fontSize: "0.95rem",
              }}
            >
              {state.message}
            </div>
          ) : (
            // Submitted by hand rather than through `action`, so a failed send
            // does not reset the form and throw away what was typed.
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                startTransition(() => send(data));
              }}
              style={{ display: "flex", flexDirection: "column", gap: 14 }}
            >
              <div style={{ display: "flex", gap: 14 }}>
                <input
                  type="text"
                  name="name"
                  aria-label="Your name"
                  autoComplete="name"
                  required
                  maxLength={200}
                  placeholder="Your name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onFocus={(e) =>
                    (e.target.style.borderColor = COLORS.green)
                  }
                  onBlur={(e) =>
                    (e.target.style.borderColor = COLORS.border)
                  }
                  style={inputStyle}
                />
                <input
                  type="email"
                  name="email"
                  aria-label="Your email"
                  autoComplete="email"
                  required
                  maxLength={320}
                  placeholder="Your email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onFocus={(e) =>
                    (e.target.style.borderColor = COLORS.green)
                  }
                  onBlur={(e) =>
                    (e.target.style.borderColor = COLORS.border)
                  }
                  style={inputStyle}
                />
              </div>
              <textarea
                name="message"
                aria-label="Your message"
                required
                maxLength={5000}
                placeholder="Describe your issue or question..."
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                onFocus={(e) =>
                  (e.target.style.borderColor = COLORS.green)
                }
                onBlur={(e) =>
                  (e.target.style.borderColor = COLORS.border)
                }
                rows={5}
                style={{
                  ...inputStyle,
                  resize: "vertical",
                  minHeight: 120,
                }}
              />
              {/* A field people can't see: only bots fill it in. */}
              <input
                name="website"
                tabIndex={-1}
                autoComplete="off"
                aria-hidden="true"
                style={{ position: "absolute", left: -9999, width: 1, height: 1, opacity: 0 }}
              />
              {state.status === "error" && (
                <p role="alert" style={{ fontSize: "0.875rem", color: "#d93a2b" }}>
                  {state.message}
                </p>
              )}
              <button
                type="submit"
                disabled={pending}
                style={{
                  padding: "14px 32px",
                  borderRadius: 50,
                  border: "none",
                  background: "var(--accent)",
                  color: "var(--on-accent)",
                  fontWeight: 600,
                  fontSize: "0.95rem",
                  cursor: pending ? "default" : "pointer",
                  opacity: pending ? 0.7 : 1,
                  fontFamily: "inherit",
                  boxShadow: `0 4px 24px ${COLORS.greenGlow}`,
                  alignSelf: "flex-start",
                  transition: "transform 0.3s",
                }}
              >
                {pending ? "Sending…" : "Send Message"}
              </button>
            </form>
          )}
        </div>

        {/* Direct contact */}
        <div
          style={{
            marginTop: 32,
            display: "flex",
            gap: 16,
            flexWrap: "wrap",
          }}
        >
          <div
            style={{
              flex: 1,
              minWidth: 200,
              padding: "20px 24px",
              borderRadius: 12,
              background: COLORS.bgCard,
              border: `1px solid ${COLORS.border}`,
            }}
          >
            <p
              style={{
                fontSize: "0.8rem",
                color: COLORS.grey,
                fontWeight: 500,
                marginBottom: 6,
                textTransform: "uppercase",
                letterSpacing: 1,
              }}
            >
              Email
            </p>
            <a
              href="mailto:development@unicornfounder.ai"
              style={{
                color: COLORS.greenLight,
                textDecoration: "none",
                fontSize: "0.95rem",
                fontWeight: 600,
              }}
            >
              development@unicornfounder.ai
            </a>
          </div>
          <div
            style={{
              flex: 1,
              minWidth: 200,
              padding: "20px 24px",
              borderRadius: 12,
              background: COLORS.bgCard,
              border: `1px solid ${COLORS.border}`,
            }}
          >
            <p
              style={{
                fontSize: "0.8rem",
                color: COLORS.grey,
                fontWeight: 500,
                marginBottom: 6,
                textTransform: "uppercase",
                letterSpacing: 1,
              }}
            >
              Response Time
            </p>
            <p
              style={{
                color: COLORS.white,
                fontSize: "0.95rem",
                fontWeight: 600,
              }}
            >
              Within 24 hours
            </p>
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
