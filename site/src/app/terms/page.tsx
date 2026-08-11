import { ReactNode } from "react";
import Link from "next/link";

export const metadata = {
    title: "Terms of Service",
    description: "The terms governing your use of the Chips Story app and services.",
};

// ⚠️  TODO BEFORE SUBMISSION — fill these in:
const COMPANY_ADDRESS_LINE1 = "Weilburger Straße 16";
const COMPANY_ADDRESS_LINE2 = "60326 Frankfurt am Main";
const SUPPORT_EMAIL = "support@chipsstory.com";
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
        }}>Terms of Service</h1>

        <p style={{
          fontSize: "0.9rem", color: COLORS.grey, marginBottom: 48, fontWeight: 400,
        }}>Last updated: May 2026</p>

        {/* Intro card */}
        <div style={{
          padding: 24, borderRadius: 14, background: COLORS.bgCard,
          border: `1px solid ${COLORS.border}`, marginBottom: 48,
        }}>
          <p style={{ fontSize: "0.92rem", color: COLORS.greyLight, lineHeight: 1.7, fontWeight: 300, margin: 0 }}>
            These Terms of Service ("Terms") govern your use of the Chips Story mobile application and any related
            services (collectively, the "Service") provided by{" "}
            <strong style={{ color: COLORS.white, fontWeight: 600 }}>Smaipa AI UG (haftungsbeschränkt)</strong>{" "}
            ("we," "us," or "our"). By downloading, installing, or using Chips Story, you agree to these Terms.
            If you do not agree, do not use the app.
          </p>
        </div>

        {/* ── 1. License ── */}
        <Section title="1. License to Use the App">
          <InfoBox variant="warn">
            <strong style={{ color: COLORS.gold }}>The app is licensed, not sold.</strong> Downloading Chips
            Story from the App Store does not transfer ownership of the application to you.
          </InfoBox>
          <P>
            Subject to your compliance with these Terms, we grant you a limited, non-exclusive,
            non-transferable, revocable licence to download and use the Chips Story app on Apple-branded
            devices that you own or control, solely for your personal, non-commercial purposes and in
            accordance with Apple's Usage Rules as set out in the{" "}
            <a
              href="https://www.apple.com/legal/internet-services/itunes/dev/stdeula/"
              style={{ color: COLORS.greenLight }}
              target="_blank"
              rel="noopener noreferrer"
            >
              Apple Standard EULA
            </a>.
          </P>
          <P>
            This licence does not allow you to use the app on any device you do not own or control, and
            you may not distribute or make the app available over a network where it could be used by
            multiple devices simultaneously.
          </P>
        </Section>

        {/* ── 2. Restrictions ── */}
        <Section title="2. Restrictions">
          <P>You may not:</P>
          <UL items={[
            "Reverse-engineer, disassemble, decompile, or attempt to derive the source code of the app",
            "Modify, adapt, translate, or create derivative works based on the app",
            "Rent, lease, lend, sell, sublicense, or redistribute the app",
            "Remove, alter, or obscure any proprietary notices in the app",
            "Use the app for any unlawful purpose or in violation of any applicable law or regulation",
            "Use the app to collect or harvest data about other users without their consent",
            "Attempt to gain unauthorised access to any part of the Service or its related systems",
            "Upload or transmit any content that is illegal, harmful, defamatory, or infringing",
          ]} />
        </Section>

        {/* ── 3. Account ── */}
        <Section title="3. Your Account">
          <P>
            To use certain features of Chips Story, you must create an account using Apple Sign-In or
            Google Sign-In. You are responsible for maintaining the security of your account and for all
            activity that occurs under it.
          </P>
          <P>
            You must be at least 18 years old to create an account. By creating an account, you
            confirm that you meet this requirement.
          </P>
          <P>
            We reserve the right to suspend or terminate your account if we reasonably believe you have
            violated these Terms.
          </P>
        </Section>

        {/* ── 4. Account Deletion ── */}
        <Section title="4. Account Deletion">
          <InfoBox>
            You can delete your account at any time directly within the app at{" "}
            <strong style={{ color: COLORS.white }}>Settings → Account → Delete Account</strong>.
            All personal data associated with your account will be permanently deleted within 30 days.
          </InfoBox>
          <P>
            Alternatively, you may request deletion by contacting us at{" "}
            <a href={`mailto:${PRIVACY_EMAIL}`} style={{ color: COLORS.greenLight }}>{PRIVACY_EMAIL}</a>.
            See our{" "}
            <Link href="/privacy" style={{ color: COLORS.greenLight }}>Privacy Policy</Link> for full details
            on data deletion.
          </P>
        </Section>

        {/* ── 5. User Content ── */}
        <Section title="5. Your Content">
          <P>
            You retain ownership of any photos, chip counts, and tournament data you create or upload
            using the Service ("Your Content"). By using the Service, you grant us a limited, worldwide,
            royalty-free licence to store, process, and display Your Content solely to provide the Service
            to you.
          </P>
          <P>
            You represent and warrant that you have all rights necessary to grant this licence and that
            Your Content does not violate any applicable law or infringe the rights of any third party.
          </P>
          <P>
            For information about how Your Content (including chip stack photos) may be used for AI model
            training, and how to opt out, please see our{" "}
            <Link href="/privacy" style={{ color: COLORS.greenLight }}>Privacy Policy — Section 4</Link>.
            AI training use requires your separate explicit consent.
          </P>
        </Section>

        {/* ── 6. AI Features ── */}
        <Section title="6. AI Features">
          <P>
            Chips Story includes and is actively developing AI-powered features, including automatic chip
            stack counting from photos. These features are provided on an "as available" basis and their
            accuracy may vary. You should always verify AI-generated counts before relying on them.
          </P>
          <P>
            We will always obtain your explicit consent before sharing any personal data with
            third-party AI services. See our{" "}
            <Link href="/privacy" style={{ color: COLORS.greenLight }}>Privacy Policy</Link> for full details.
          </P>
        </Section>

        {/* ── 7. Intellectual Property ── */}
        <Section title="7. Intellectual Property">
          <P>
            All rights, title, and interest in and to the Service — including but not limited to the
            app, its design, graphics, user interface, features, algorithms, and underlying technology —
            are and remain the exclusive property of Smaipa AI UG (haftungsbeschränkt) and its licensors.
            These Terms do not transfer any ownership rights to you.
          </P>
          <P>
            "Chips Story," the Chips Story logo, and any other marks used in connection with the Service
            are trademarks of Smaipa AI UG (haftungsbeschränkt). You may not use them without our prior
            written consent.
          </P>
        </Section>

        {/* ── 8. Third-Party Services ── */}
        <Section title="8. Third-Party Services">
          <P>
            The Service integrates with third-party services including Apple Sign-In, Google Sign-In,
            Supabase, and Mixpanel. Your use of these services is governed by their respective terms and
            privacy policies. We are not responsible for the practices of any third-party service provider.
          </P>
          <P>
            The app may contain links to third-party websites or services. We do not endorse and are not
            responsible for the content or practices of any linked third-party sites.
          </P>
        </Section>

        {/* ── 9. Apple-Specific Terms ── */}
        <Section title="9. Apple App Store — Additional Terms">
          <P>
            If you downloaded Chips Story from Apple's App Store, the following additional terms apply
            and, where applicable, take precedence over other provisions in these Terms:
          </P>
          <UL items={[
            <>
              <strong style={{ color: COLORS.white }}>Acknowledgement:</strong> These Terms are between
              you and Smaipa AI UG (haftungsbeschränkt) only, not Apple. Apple is not responsible for the
              app or its content.
            </>,
            <>
              <strong style={{ color: COLORS.white }}>Scope of licence:</strong> You may use the app only
              on Apple-branded products and only as permitted by Apple's Usage Rules.
            </>,
            <>
              <strong style={{ color: COLORS.white }}>Maintenance and support:</strong> Smaipa AI UG
              (haftungsbeschränkt) is solely responsible for providing maintenance and support for the app.
              Apple has no obligation to furnish any support services.
            </>,
            <>
              <strong style={{ color: COLORS.white }}>Warranty:</strong> In the event the app fails to
              conform to any applicable warranty, you may notify Apple and Apple will refund the purchase
              price (if any). To the maximum extent permitted by law, Apple has no other warranty obligation.
            </>,
            <>
              <strong style={{ color: COLORS.white }}>Product claims:</strong> Smaipa AI UG
              (haftungsbeschränkt), not Apple, is responsible for addressing any claims relating to the app,
              including product liability, consumer protection, or intellectual property infringement claims.
            </>,
            <>
              <strong style={{ color: COLORS.white }}>Legal compliance:</strong> You represent that you
              are not located in a country subject to a U.S. government embargo or designated as a
              "terrorist supporting" country, and that you are not on any U.S. government list of
              prohibited or restricted parties.
            </>,
            <>
              <strong style={{ color: COLORS.white }}>Third-party beneficiary:</strong> Apple and its
              subsidiaries are third-party beneficiaries of these Terms and, upon your acceptance, Apple
              will have the right to enforce these Terms against you as a third-party beneficiary.
            </>,
          ]} />
        </Section>

        {/* ── 10. Disclaimer of Warranties ── */}
        <Section title="10. Disclaimer of Warranties">
          <P>
            The Service is provided "as is" and "as available" without warranties of any kind, either
            express or implied, including but not limited to implied warranties of merchantability,
            fitness for a particular purpose, or non-infringement.
          </P>
          <P>
            We do not warrant that the Service will be uninterrupted, error-free, or free of viruses or
            other harmful components. We do not warrant the accuracy of any AI-generated chip counts or
            other data displayed in the app.
          </P>
        </Section>

        {/* ── 11. Limitation of Liability ── */}
        <Section title="11. Limitation of Liability">
          <P>
            To the maximum extent permitted by applicable law, in no event shall Smaipa AI UG
            (haftungsbeschränkt), its directors, employees, or agents be liable for any indirect,
            incidental, special, consequential, or punitive damages arising out of or relating to your
            use of the Service, even if we have been advised of the possibility of such damages.
          </P>
          <P>
            Our total liability to you for any claims arising out of or relating to these Terms or the
            Service shall not exceed the greater of (a) the amount you paid us in the twelve months
            preceding the claim, or (b) €50.
          </P>
          <P>
            Nothing in these Terms shall limit or exclude our liability for death or personal injury
            caused by our negligence, fraud, or any other liability that cannot be excluded by law.
          </P>
        </Section>

        {/* ── 12. Termination ── */}
        <Section title="12. Termination">
          <P>
            These Terms remain in effect until terminated by you or us. You may terminate them at any
            time by deleting your account and uninstalling the app.
          </P>
          <P>
            We may terminate or suspend your access to the Service immediately, without prior notice,
            if we reasonably believe you have materially breached these Terms, or if required to do so
            by law. Upon termination, your licence to use the app ends immediately.
          </P>
          <P>
            Sections 7 (Intellectual Property), 10 (Disclaimer of Warranties), 11 (Limitation of
            Liability), and 13 (Governing Law) survive termination.
          </P>
        </Section>

        {/* ── 13. Governing Law ── */}
        <Section title="13. Governing Law & Dispute Resolution">
          <P>
            These Terms are governed by and construed in accordance with the laws of the Federal Republic
            of Germany, without regard to its conflict of law provisions. If you are a consumer resident
            in the EU, you also benefit from any mandatory provisions of the law of your country of residence.
          </P>
          <P>
            Any disputes arising out of or relating to these Terms or the Service shall be subject to
            the exclusive jurisdiction of the courts of Frankfurt am Main, Germany, unless mandatory
            consumer protection laws in your jurisdiction provide otherwise.
          </P>
          <P>
            The European Commission provides an online dispute resolution platform at{" "}
            <a
              href="https://ec.europa.eu/consumers/odr"
              style={{ color: COLORS.greenLight }}
              target="_blank"
              rel="noopener noreferrer"
            >
              ec.europa.eu/consumers/odr
            </a>. We are not obligated to participate in alternative dispute resolution proceedings but
            will consider doing so in good faith.
          </P>
        </Section>

        {/* ── 14. Changes to Terms ── */}
        <Section title="14. Changes to These Terms">
          <P>
            We may update these Terms from time to time. We will notify you of material changes via an
            in-app notification or email at least 14 days before they take effect. Continued use of the
            Service after changes take effect constitutes your acceptance of the updated Terms.
          </P>
          <P>
            If you do not agree to the updated Terms, you must stop using the Service and delete your
            account before the changes take effect.
          </P>
        </Section>

        {/* ── 15. Contact ── */}
        <Section title="15. Contact">
          <P>
            For questions about these Terms, contact us at:
          </P>
          <P>
            Smaipa AI UG (haftungsbeschränkt)<br />
            {COMPANY_ADDRESS_LINE1}<br />
            {COMPANY_ADDRESS_LINE2}, Germany<br />
            Email:{" "}
            <a href={`mailto:${SUPPORT_EMAIL}`} style={{ color: COLORS.greenLight }}>
              {SUPPORT_EMAIL}
            </a>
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
            <Link href="/privacy" style={{ color: COLORS.greyDark, textDecoration: "none" }}>Privacy</Link>
            <Link href="/" style={{ color: COLORS.greyDark, textDecoration: "none" }}>Home</Link>
          </div>
        </div>
      </main>
    </div>
  );
}
