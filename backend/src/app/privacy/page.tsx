import { ReactNode } from "react";

const COLORS = {
  bg: "#0B0E0F",
  bgCard: "#131819",
  border: "#1f2729",
  green: "#1B8C5A",
  greenLight: "#22B573",
  greenGlow: "rgba(27, 140, 90, 0.15)",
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

function UL({ items }: { items: string[] }) {
  return (
    <ul style={{ paddingLeft: 20, marginBottom: 14 }}>
      {items.map((item, i) => (
        <li key={i} style={{ marginBottom: 6 }}>{item}</li>
      ))}
    </ul>
  );
}

export default function Page() {
  return (
    <div style={{
      background: COLORS.bg, color: COLORS.white, minHeight: "100vh",
      fontFamily: "'Outfit', 'Sora', system-ui, sans-serif",
      WebkitFontSmoothing: "antialiased",
    }}>
      <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700;800;900&display=swap" rel="stylesheet" />

      {/* Nav */}
      <nav style={{
        padding: "16px 32px", display: "flex", justifyContent: "space-between",
        alignItems: "center", borderBottom: `1px solid ${COLORS.border}`,
      }}>
        <a href="/" style={{ display: "flex", alignItems: "center", gap: 10, textDecoration: "none" }}>
          <div style={{
            width: 36, height: 36, borderRadius: "50%",
            background: `linear-gradient(135deg, ${COLORS.green}, ${COLORS.greenLight})`,
            display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: 13, fontWeight: 800, color: "#fff",
          }}>CS</div>
          <span style={{ fontWeight: 700, fontSize: "1.2rem", color: COLORS.white }}>Chips Story</span>
        </a>
        <a href="/" style={{
          color: COLORS.greyLight, textDecoration: "none", fontSize: "0.9rem", fontWeight: 500,
        }}>← Back to home</a>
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
          fontSize: "0.9rem", color: COLORS.grey, marginBottom: 48,
          fontWeight: 400,
        }}>Last updated: April 2026</p>

        <div style={{
          padding: 24, borderRadius: 14, background: COLORS.bgCard,
          border: `1px solid ${COLORS.border}`, marginBottom: 48,
        }}>
          <p style={{ fontSize: "0.92rem", color: COLORS.greyLight, lineHeight: 1.7, fontWeight: 300 }}>
            Chips Story is operated by <strong style={{ color: COLORS.white, fontWeight: 600 }}>Smaipa AI UG (haftungsbeschränkt)</strong>, registered in Germany. We take your privacy seriously. This policy explains what data we collect, why, and how we handle it.
          </p>
        </div>

        <Section title="1. Data Controller">
          <P>
            Smaipa AI UG (haftungsbeschränkt)<br />
            [Street Address]<br />
            [Postal Code] [City], Germany<br />
            Email: [privacy@chipsstors.com]
          </P>
        </Section>

        <Section title="2. Data We Collect">
          <P>When you use Chips Story, we collect the following data:</P>
          <UL items={[
            "Account information: Email address and name (provided via Apple or Google Sign-In)",
            "Chip stack data: Photos of your chip stacks and the counts you enter per denomination",
            "Tournament data: Tournament names, dates, and chip color-denomination mappings you configure",
            "Usage analytics: Anonymous interaction data such as screens visited, features used, and session duration (collected via Mixpanel)",
            "Device information: Device type, operating system version, and app version",
          ]} />
        </Section>

        <Section title="3. Why We Collect Your Data">
          <UL items={[
            "To provide the core service: storing your chip counts and displaying your tournament progression",
            "To sync your data across devices via your account",
            "To improve the app experience based on anonymized usage patterns",
            "To develop and train AI-powered chip counting features in the future (using chip photos and their associated count labels)",
          ]} />
        </Section>

        <Section title="4. AI Training Data">
          <P>
            Photos of chip stacks and their associated count labels may be used to train machine learning models for automatic chip counting. This data is processed in aggregate and is not linked to your personal identity during model training. You can opt out of your photos being used for training in the app settings.
          </P>
        </Section>

        <Section title="5. Data Storage & Processing">
          <P>
            Your data is stored in Supabase, a cloud database platform. Supabase infrastructure is hosted on AWS in the EU (Frankfurt, eu-central-1). Your data is encrypted in transit (TLS) and at rest.
          </P>
        </Section>

        <Section title="6. Third-Party Services">
          <P>We use the following third-party services:</P>
          <UL items={[
            "Supabase (database & authentication) — stores your account and app data",
            "Apple Sign-In / Google Sign-In — authentication only, we do not access your Apple or Google account data beyond your name and email",
            "Mixpanel (analytics) — collects anonymous usage data to help us improve the app. Mixpanel does not receive your chip photos or stack counts",
          ]} />
        </Section>

        <Section title="7. Your Rights (GDPR)">
          <P>As a user in the EU, you have the right to:</P>
          <UL items={[
            "Access your personal data",
            "Correct inaccurate data",
            "Delete your account and all associated data",
            "Export your data in a portable format",
            "Object to processing of your data",
            "Withdraw consent at any time",
          ]} />
          <P>
            To exercise any of these rights, contact us at [privacy@chipsstors.com]. We will respond within 30 days.
          </P>
        </Section>

        <Section title="8. Data Retention">
          <P>
            We retain your data for as long as your account is active. If you delete your account, all personal data and chip stack photos are permanently deleted within 30 days. Anonymized, aggregated data used for AI model training may be retained.
          </P>
        </Section>

        <Section title="9. Data Sharing">
          <P>
            We do not sell your personal data. We do not share your data with third parties except as described in Section 6 (service providers necessary to operate the app). We may disclose data if required by law.
          </P>
        </Section>

        <Section title="10. Children's Privacy">
          <P>
            Chips Story is not intended for users under the age of 18. We do not knowingly collect data from minors. If you believe a minor has provided us with personal data, please contact us and we will delete it.
          </P>
        </Section>

        <Section title="11. Changes to This Policy">
          <P>
            We may update this privacy policy from time to time. We will notify you of significant changes via the app or email. Continued use of the app after changes constitutes acceptance of the updated policy.
          </P>
        </Section>

        <Section title="12. Contact">
          <P>
            If you have questions about this privacy policy or your data, contact us at:<br /><br />
            Smaipa AI UG (haftungsbeschränkt)<br />
            Email: [privacy@chipsstors.com]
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
            <a href="/terms" style={{ color: COLORS.greyDark, textDecoration: "none" }}>Terms</a>
            <a href="/" style={{ color: COLORS.greyDark, textDecoration: "none" }}>Home</a>
          </div>
        </div>
      </main>
    </div>
  );
}
