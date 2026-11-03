import { ReactNode } from "react";
import Link from "next/link";

export const metadata = {
    title: "Privacy Policy",
    description: "How Chips Story collects, uses and protects your data.",
};

// ⚠️  TODO BEFORE SUBMISSION — fill these in or Apple will reject:
const COMPANY_ADDRESS_LINE1 = "Weilburger Straße 16";
const COMPANY_ADDRESS_LINE2 = "60326 Frankfurt am Main";
const PRIVACY_EMAIL = "privacy@chipsstory.com";

const COLORS = {
  bg: "#0B0E0F",
  bgCard: "#131819",
  bgWarn: "rgba(201, 168, 76, 0.08)",
  border: "#1f2729",
  borderWarn: "rgba(201, 168, 76, 0.3)",
  green: "#1B8C5A",
  greenLight: "#22B573",
  gold: "#C9A84C",
  white: "#E8EAE9",
  grey: "#7A8584",
  greyLight: "#9EAAA8",
  greyDark: "#3a4544",
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
      <div style={{ marginBottom: 48 }}>
        <h2 style={{
          fontSize: "1.3rem", fontWeight: 700, color: COLORS.white,
          marginBottom: 16, letterSpacing: -0.3,
        }}>{title}</h2>
        <div style={{
          fontSize: "0.95rem", color: COLORS.greyLight, lineHeight: 1.8, fontWeight: 300,
        }}>{children}</div>
      </div>
  );
}

function P({ children }: { children: ReactNode }) {
  return <p style={{ marginBottom: 14 }}>{children}</p>;
}

function UL({ items }: { items: (string | ReactNode)[] }) {
  return (
      <ul style={{ paddingLeft: 20, marginBottom: 14 }}>
        {items.map((item, i) => (
            <li key={i} style={{ marginBottom: 6 }}>{item}</li>
        ))}
      </ul>
  );
}

/** Callout box used for important consent / rights notices */
function InfoBox({ children, variant = "neutral" }: { children: ReactNode; variant?: "neutral" | "warn" }) {
  const bg = variant === "warn" ? COLORS.bgWarn : "rgba(27,140,90,0.08)";
  const border = variant === "warn" ? COLORS.borderWarn : "rgba(27,140,90,0.25)";
  return (
      <div style={{
        padding: "16px 20px", borderRadius: 12, background: bg,
        border: `1px solid ${border}`, marginBottom: 20,
        fontSize: "0.9rem", color: COLORS.greyLight, lineHeight: 1.7,
      }}>
        {children}
      </div>
  );
}

export default function Page() {
  return (
      <div style={{
        background: COLORS.bg, color: COLORS.white, minHeight: "100vh",
        fontFamily: "var(--font-outfit), 'Outfit', 'Sora', system-ui, sans-serif",
        WebkitFontSmoothing: "antialiased",
      }}>
        {/* Nav */}
        <nav style={{
          padding: "16px 32px", display: "flex", justifyContent: "space-between",
          alignItems: "center", borderBottom: `1px solid ${COLORS.border}`,
        }}>
          <Link href="/" style={{ display: "flex", alignItems: "center", gap: 10, textDecoration: "none" }}>
            <div style={{
              width: 36, height: 36, borderRadius: "50%",
              background: `linear-gradient(135deg, ${COLORS.green}, ${COLORS.greenLight})`,
              display: "flex", alignItems: "center", justifyContent: "center",
              fontSize: 13, fontWeight: 800, color: "#fff",
            }}>CS</div>
            <span style={{ fontWeight: 700, fontSize: "1.2rem", color: COLORS.white }}>Chips Story</span>
          </Link>
          <Link href="/" style={{
            color: COLORS.greyLight, textDecoration: "none", fontSize: "0.9rem", fontWeight: 500,
          }}>← Back to home</Link>
        </nav>

        {/* Content */}
        <main style={{ maxWidth: 720, margin: "0 auto", padding: "64px 24px 100px" }}>

          <p style={{
            fontSize: "0.8rem", color: COLORS.gold, fontWeight: 700,
            textTransform: "uppercase", letterSpacing: 3, marginBottom: 14,
          }}>Legal</p>

          <h1 style={{
            fontSize: "clamp(2rem, 4vw, 2.8rem)", fontWeight: 800,
            letterSpacing: -1, marginBottom: 12, color: COLORS.white,
          }}>Privacy Policy</h1>

          <p style={{
            fontSize: "0.9rem", color: COLORS.grey, marginBottom: 48, fontWeight: 400,
          }}>Last updated: May 2026</p>

          {/* Intro card */}
          <div style={{
            padding: 24, borderRadius: 14, background: COLORS.bgCard,
            border: `1px solid ${COLORS.border}`, marginBottom: 48,
          }}>
            <p style={{ fontSize: "0.92rem", color: COLORS.greyLight, lineHeight: 1.7, fontWeight: 300 }}>
              Chips Story is operated by{" "}
              <strong style={{ color: COLORS.white, fontWeight: 600 }}>Smaipa AI UG (haftungsbeschränkt)</strong>,
              registered in Germany. We take your privacy seriously. This policy explains what data we collect,
              why we collect it, how we handle it, and how you can control or delete it.
            </p>
          </div>

          {/* ── 1. Data Controller ── */}
          <Section title="1. Data Controller">
            <P>
              Smaipa AI UG (haftungsbeschränkt)<br />
              {COMPANY_ADDRESS_LINE1}<br />
              {COMPANY_ADDRESS_LINE2}, Germany<br />
              Email:{" "}
              <a href={`mailto:${PRIVACY_EMAIL}`} style={{ color: COLORS.greenLight }}>
                {PRIVACY_EMAIL}
              </a>
            </P>
          </Section>

          {/* ── 2. Data We Collect ── */}
          <Section title="2. Data We Collect">
            <P>When you use Chips Story, we may collect the following categories of data:</P>
            <UL items={[
              <>
                <strong style={{ color: COLORS.white }}>Account information</strong> — email address and display
                name provided via Apple Sign-In or Google Sign-In.
              </>,
              <>
                <strong style={{ color: COLORS.white }}>Camera & chip stack photos</strong> — photos taken
                within the app of your chip stacks, used to count and record chip denominations. Camera access
                is requested only when you use the chip-scanning feature.
              </>,
              <>
                <strong style={{ color: COLORS.white }}>Chip stack data</strong> — the denomination counts you
                enter or confirm per chip color, stored against your account.
              </>,
              <>
                <strong style={{ color: COLORS.white }}>Tournament data</strong> — tournament names, dates, and
                chip color-denomination mappings you configure.
              </>,
              <>
                <strong style={{ color: COLORS.white }}>Usage analytics</strong> — anonymous interaction data
                such as screens visited, features used, and session duration, collected via Mixpanel.
                Your chip photos and stack counts are <em>never</em> sent to Mixpanel.
              </>,
              <>
                <strong style={{ color: COLORS.white }}>Device information</strong> — device type, operating
                system version, and app version, used for diagnostics and compatibility.
              </>,
            ]} />
          </Section>

          {/* ── 3. Why We Collect Your Data ── */}
          <Section title="3. Why We Collect Your Data">
            <UL items={[
              "To provide the core service: storing your chip counts and displaying your tournament progression.",
              "To sync your data securely across your devices via your account.",
              "To improve the app experience based on anonymised usage patterns.",
              "To develop and improve AI-powered chip counting — see Section 4 for full details and your opt-out rights.",
            ]} />
          </Section>

          {/* ── 4. AI Training Data (expanded for Apple compliance) ── */}
          <Section title="4. AI Features & Third-Party AI">
            <P>
              Chips Story uses and is developing machine-learning models to automatically count chip stacks from
              photos. Here is exactly how your data is involved and what control you have.
            </P>

            <InfoBox variant="warn">
              <strong style={{ color: COLORS.gold }}>Your explicit consent is required.</strong> Before any
              chip photos or associated count data are used to train machine-learning models or shared with
              third-party AI services, you will be shown a clear consent prompt within the app. You can
              withdraw this consent at any time in{" "}
              <strong style={{ color: COLORS.white }}>Settings → Privacy → AI Training</strong>.
            </InfoBox>

            <P>
              <strong style={{ color: COLORS.white }}>What may be used (with your consent):</strong> Photos
              of chip stacks and the denomination counts you confirm. This data is processed in aggregate and
              is de-identified before being used for model training — it is not linked to your name or email
              during training.
            </P>

            <P>
              <strong style={{ color: COLORS.white }}>Third-party AI disclosure (Apple guideline 5.1.2):</strong>{" "}
              If your chip photos or data are processed by any third-party AI platform (e.g., a cloud vision
              API or external model provider), we will disclose this explicitly at the point of consent and
              name the service in this policy. Currently, on-device and internal models are used; this section
              will be updated before any external AI provider is introduced.
            </P>

            <P>
              <strong style={{ color: COLORS.white }}>Opting out:</strong> You can opt out of AI training
              at any time in{" "}
              <strong style={{ color: COLORS.white }}>Settings → Privacy → AI Training</strong>. Opting
              out does not affect your ability to use the app. Anonymised data already incorporated into
              trained models cannot be retroactively removed, as it is no longer personally identifiable.
            </P>
          </Section>

          {/* ── 5. Consent ── */}
          <Section title="5. How We Obtain Your Consent">
            <P>
              Where required — including for camera access, analytics, and AI training — we obtain your
              consent through clear in-app prompts before data collection begins. You may withdraw consent
              at any time:
            </P>
            <UL items={[
              "Camera access: revoke via iOS Settings → Chips Story → Camera.",
              "Analytics: opt out via Settings → Privacy → Analytics inside the app.",
              "AI training: opt out via Settings → Privacy → AI Training inside the app.",
              "Full account deletion: available via Settings → Account → Delete Account (see Section 9).",
            ]} />
          </Section>

          {/* ── 6. Data Storage & Processing ── */}
          <Section title="6. Data Storage & Processing">
            <P>
              Your data is stored in <strong style={{ color: COLORS.white }}>Supabase</strong>, a cloud
              database platform hosted on AWS in the EU (Frankfurt, eu-central-1). All data is encrypted
              in transit (TLS 1.2+) and at rest (AES-256).
            </P>
          </Section>

          {/* ── 7. Third-Party Services ── */}
          <Section title="7. Third-Party Services">
            <P>
              We use the following third-party services. Each is contractually required to provide the
              same level of data protection as stated in this policy and as required by Apple's App Review
              Guidelines and GDPR:
            </P>
            <UL items={[
              <>
                <strong style={{ color: COLORS.white }}>Supabase</strong> (database &amp; authentication)
                — stores your account and app data on EU infrastructure. Privacy policy:{" "}
                <a href="https://supabase.com/privacy" style={{ color: COLORS.greenLight }} target="_blank" rel="noopener noreferrer">supabase.com/privacy</a>
              </>,
              <>
                <strong style={{ color: COLORS.white }}>Apple Sign-In / Google Sign-In</strong> — used
                for authentication only. We receive only your name and email; we do not access any other
                data from your Apple or Google account.
              </>,
              <>
                <strong style={{ color: COLORS.white }}>Mixpanel</strong> (analytics) — receives
                anonymous usage events only. Mixpanel does not receive your name, email, chip photos, or
                stack counts. Privacy policy:{" "}
                <a href="https://mixpanel.com/legal/privacy-policy" style={{ color: COLORS.greenLight }} target="_blank" rel="noopener noreferrer">mixpanel.com/legal/privacy-policy</a>
              </>,
            ]} />
          </Section>

          {/* ── 8. Your Rights (GDPR) ── */}
          <Section title="8. Your Rights (GDPR)">
            <P>As a user in the EU, you have the right to:</P>
            <UL items={[
              "Access your personal data",
              "Correct inaccurate data",
              "Delete your account and all associated data (see Section 9)",
              "Export your data in a portable format",
              "Object to or restrict processing of your data",
              "Withdraw consent at any time (see Section 5)",
              "Lodge a complaint with your national data protection authority",
            ]} />
            <InfoBox>
              To exercise any of these rights, contact us at{" "}
              <a href={`mailto:${PRIVACY_EMAIL}`} style={{ color: COLORS.greenLight }}>{PRIVACY_EMAIL}</a>.
              We will respond within 30 days.
            </InfoBox>
          </Section>

          {/* ── 9. Account Deletion (required by Apple) ── */}
          <Section title="9. Account & Data Deletion">
            <P>
              You can delete your account and all associated personal data directly within the app:
            </P>
            <InfoBox>
              <strong style={{ color: COLORS.white }}>In-app:</strong> Go to{" "}
              <strong style={{ color: COLORS.white }}>Settings → Account → Delete Account</strong> and
              confirm. Your account and all personal data will be permanently deleted within 30 days.
            </InfoBox>
            <P>
              Alternatively, you can request deletion by emailing{" "}
              <a href={`mailto:${PRIVACY_EMAIL}`} style={{ color: COLORS.greenLight }}>{PRIVACY_EMAIL}</a>.
              Chip stack photos are deleted alongside your account. Anonymised, aggregated data that has
              already been incorporated into AI model training may be retained, as it is no longer
              personally identifiable.
            </P>
          </Section>

          {/* ── 10. Data Retention ── */}
          <Section title="10. Data Retention">
            <P>
              We retain your personal data for as long as your account is active. Upon account deletion,
              all personal data and chip stack photos are permanently deleted within 30 days. Aggregated,
              anonymised data derived from your data (e.g., trained model weights) may be retained
              indefinitely as it cannot be traced back to you.
            </P>
          </Section>

          {/* ── 11. Data Sharing ── */}
          <Section title="11. Data Sharing">
            <P>
              We do not sell your personal data. We do not share your data with third parties except as
              described in Section 7 (service providers necessary to operate the app). We may disclose
              data if required by applicable law or a valid legal process. Any third party that receives
              your data is contractually bound to protect it to the same standard described in this policy.
            </P>
          </Section>

          {/* ── 12. Children's Privacy ── */}
          <Section title="12. Children's Privacy">
            <P>
              Chips Story is not intended for users under the age of 18. We do not knowingly collect
              personal data from minors. If you believe a minor has created an account, please contact
              us at{" "}
              <a href={`mailto:${PRIVACY_EMAIL}`} style={{ color: COLORS.greenLight }}>{PRIVACY_EMAIL}</a>{" "}
              and we will delete the data promptly.
            </P>
          </Section>

          {/* ── 13. Changes to This Policy ── */}
          <Section title="13. Changes to This Policy">
            <P>
              We may update this privacy policy from time to time. We will notify you of material changes
              via an in-app notification or email at least 14 days before changes take effect. Continued
              use of the app after the effective date constitutes acceptance of the updated policy. The
              date at the top of this page always reflects the most recent revision.
            </P>
          </Section>

          {/* ── 14. Contact ── */}
          <Section title="14. Contact & Complaints">
            <P>
              If you have questions about this privacy policy, your data, or wish to exercise your rights:
            </P>
            <P>
              Smaipa AI UG (haftungsbeschränkt)<br />
              {COMPANY_ADDRESS_LINE1}<br />
              {COMPANY_ADDRESS_LINE2}, Germany<br />
              Email:{" "}
              <a href={`mailto:${PRIVACY_EMAIL}`} style={{ color: COLORS.greenLight }}>
                {PRIVACY_EMAIL}
              </a>
            </P>
            <P>
              You also have the right to lodge a complaint with the competent data protection supervisory
              authority. In Germany, this is the{" "}
              <a
                  href="https://www.bfdi.bund.de"
                  style={{ color: COLORS.greenLight }}
                  target="_blank"
                  rel="noopener noreferrer"
              >
                Federal Commissioner for Data Protection and Freedom of Information (BfDI)
              </a>.
            </P>
          </Section>

          {/* Footer */}
          <div style={{
            marginTop: 48, paddingTop: 32,
            borderTop: `1px solid ${COLORS.border}`,
            display: "flex", justifyContent: "space-between", alignItems: "center",
            fontSize: "0.8rem", color: COLORS.greyDark, flexWrap: "wrap", gap: 16,
          }}>
            <span>© 2026 Smaipa AI UG (haftungsbeschränkt)</span>
            <div style={{ display: "flex", gap: 20 }}>
              <Link href="/terms" style={{ color: COLORS.greyDark, textDecoration: "none" }}>Terms</Link>
              <Link href="/" style={{ color: COLORS.greyDark, textDecoration: "none" }}>Home</Link>
            </div>
          </div>
        </main>
      </div>
  );
}
