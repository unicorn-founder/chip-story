"use client"

import { useState, ReactNode } from "react";

const COLORS = {
  bg: "#0B0E0F",
  bgCard: "#131819",
  bgCardHover: "#1a1f21",
  border: "#1f2729",
  borderHover: "#2a3634",
  green: "#1B8C5A",
  greenLight: "#22B573",
  greenGlow: "rgba(27, 140, 90, 0.15)",
  gold: "#C9A84C",
  white: "#E8EAE9",
  grey: "#7A8584",
  greyLight: "#9EAAA8",
  greyDark: "#3a4544",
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
  const [submitted, setSubmitted] = useState(false);

  const faqs = [
    {
      question: "How do I log my chip stack?",
      answer:
        "Tap the + button in the center of the navigation bar, take a photo of your chips, then enter the count for each denomination. It takes about 10 seconds.",
    },
    {
      question: "Do I need internet to use the app?",
      answer:
        "No. Chips Stors works fully offline. Your data will sync automatically when you reconnect to the internet.",
    },
    {
      question: "How do I set up a new tournament?",
      answer:
        "Go to the Home tab and tap 'New Tournament'. Enter the tournament name, then map each chip color to its denomination. You only need to do this once per event.",
    },
    {
      question: "Can I use this with any chip set?",
      answer:
        "Yes. Chips Stors works with any casino's chips. You define the color-denomination mapping yourself during tournament setup.",
    },
    {
      question: "Will the app count my chips automatically?",
      answer:
        "Not yet — AI chip counting is coming soon. For now, you enter the counts manually after taking a photo. We'll notify you when automatic counting is available.",
    },
    {
      question: "How do I delete my account and data?",
      answer:
        "Go to Profile → Settings → Delete Account. This permanently removes all your data within 30 days. You can also email us at support@chipsstors.com.",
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
        fontFamily: "'Outfit', 'Sora', system-ui, sans-serif",
        WebkitFontSmoothing: "antialiased",
      }}
    >
      <link
        href="https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700;800;900&display=swap"
        rel="stylesheet"
      />

      {/* Nav */}
      <nav
        style={{
          padding: "16px 32px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          borderBottom: `1px solid ${COLORS.border}`,
        }}
      >
        <a
          href="/"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            textDecoration: "none",
          }}
        >
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: "50%",
              background: `linear-gradient(135deg, ${COLORS.green}, ${COLORS.greenLight})`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 13,
              fontWeight: 800,
              color: "#fff",
            }}
          >
            CS
          </div>
          <span
            style={{
              fontWeight: 700,
              fontSize: "1.2rem",
              color: COLORS.white,
            }}
          >
            Chips Stors
          </span>
        </a>
        <a
          href="/"
          style={{
            color: COLORS.greyLight,
            textDecoration: "none",
            fontSize: "0.9rem",
            fontWeight: 500,
          }}
        >
          ← Back to home
        </a>
      </nav>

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
            fontSize: "clamp(2rem, 4vw, 2.8rem)",
            fontWeight: 800,
            letterSpacing: -1,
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

          {submitted ? (
            <div
              style={{
                padding: "20px 24px",
                borderRadius: 12,
                background: "rgba(27,140,90,0.1)",
                border: `1px solid rgba(27,140,90,0.2)`,
                color: COLORS.greenLight,
                fontWeight: 600,
                fontSize: "0.95rem",
              }}
            >
              Message sent! We'll get back to you within 24 hours.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div style={{ display: "flex", gap: 14 }}>
                <input
                  type="text"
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
              <button
                onClick={() => {
                  if (name && email.includes("@") && message) {
                    setSubmitted(true);
                  }
                }}
                style={{
                  padding: "14px 32px",
                  borderRadius: 50,
                  border: "none",
                  background: `linear-gradient(135deg, ${COLORS.green}, ${COLORS.greenLight})`,
                  color: "#fff",
                  fontWeight: 600,
                  fontSize: "0.95rem",
                  cursor: "pointer",
                  fontFamily: "inherit",
                  boxShadow: `0 4px 24px ${COLORS.greenGlow}`,
                  alignSelf: "flex-start",
                  transition: "transform 0.3s",
                }}
              >
                Send Message
              </button>
            </div>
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
              href="mailto:support@chipsstors.com"
              style={{
                color: COLORS.greenLight,
                textDecoration: "none",
                fontSize: "0.95rem",
                fontWeight: 600,
              }}
            >
              support@chipsstors.com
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

        {/* Footer */}
        <div
          style={{
            marginTop: 64,
            paddingTop: 32,
            borderTop: `1px solid ${COLORS.border}`,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            fontSize: "0.8rem",
            color: COLORS.greyDark,
            flexWrap: "wrap",
            gap: 16,
          }}
        >
          <span>© 2026 Smaipa AI UG (haftungsbeschränkt)</span>
          <div style={{ display: "flex", gap: 20 }}>
            <a
              href="/privacy"
              style={{ color: COLORS.greyDark, textDecoration: "none" }}
            >
              Privacy
            </a>
            <a
              href="/terms"
              style={{ color: COLORS.greyDark, textDecoration: "none" }}
            >
              Terms
            </a>
            <a
              href="/"
              style={{ color: COLORS.greyDark, textDecoration: "none" }}
            >
              Home
            </a>
          </div>
        </div>
      </main>
    </div>
  );
}
