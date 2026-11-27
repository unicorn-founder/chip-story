import { ReactNode } from "react";
import { SiteFooter, SiteNav } from "../../components/chrome";

export const metadata = {
    title: "Privacy Policy",
    description: "How Chips Story collects, uses and protects your data.",
};

// ⚠️  TODO BEFORE SUBMISSION — fill these in or Apple will reject:
const COMPANY_ADDRESS_LINE1 = "Weilburger Straße 16";
const COMPANY_ADDRESS_LINE2 = "60326 Frankfurt am Main";
const PRIVACY_EMAIL = "privacy@chipsstory.com";

// The site tokens (globals.css), so these pages follow light and dark mode.
const COLORS = {
  bg: "var(--canvas)",
  bgCard: "var(--surface)",
  bgWarn: "var(--raised)",
  border: "var(--border)",
  borderWarn: "var(--border-strong)",
  green: "var(--accent-ink)",
  greenLight: "var(--accent-ink)",
  gold: "var(--accent-ink)",
  white: "var(--text)",
  grey: "var(--text-2)",
  greyLight: "var(--text-2)",
  greyDark: "var(--text-3)",
};

function Section({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  return (
      <div id={id} style={{ marginBottom: 48, scrollMarginTop: 88 }}>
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
  const bg = variant === "warn" ? COLORS.bgWarn : "var(--accent-soft)";
  const border = variant === "warn" ? COLORS.borderWarn : "var(--border-strong)";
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
        fontFamily: "var(--sans)",
        WebkitFontSmoothing: "antialiased",
      }}>
        {/* Nav */}
        <SiteNav />

        {/* Content */}
        <main style={{ maxWidth: 720, margin: "0 auto", padding: "64px 24px 100px" }}>

          <p style={{
            fontSize: "0.8rem", color: COLORS.gold, fontWeight: 700,
            textTransform: "uppercase", letterSpacing: 3, marginBottom: 14,
          }}>Legal</p>

          <h1 style={{
            fontSize: "clamp(2.6rem, 6vw, 3.75rem)", fontWeight: 800, fontFamily: "var(--display)",
            letterSpacing: "-0.04em", marginBottom: 12, color: COLORS.white,
          }}>Privacy Policy</h1>

          <p style={{
            fontSize: "0.9rem", color: COLORS.grey, marginBottom: 48, fontWeight: 400,
          }}>Last updated: 27 November 2026</p>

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
                <strong style={{ color: COLORS.white }}>The Free plan without an account</strong> — the
                PokerCreator.ai studio&apos;s Free plan in your browser needs no account. We create a guest account with
                no name, email or other contact details, kept in your browser&apos;s cookies, and store what you make
                with it (clips, read hands, reels, pictures and sounds you add, your brand kit and tournaments) like any
                account&apos;s. If you go Pro, you create your account first and all of it moves into it. If you
                don&apos;t, the guest account and what you made with it are deleted once nobody has opened it for 90
                days.
              </>,
              <>
                <strong style={{ color: COLORS.white }}>Camera & chip stack photos</strong> — photos taken
                within the app of your chip stacks, used to count and record chip denominations. Camera access
                is requested only when you use the chip-scanning feature.
              </>,
              <>
                <strong style={{ color: COLORS.white }}>Hand reel videos</strong> — the video clips you pick or
                record to make a hand reel. When a hand is read, a copy of the clip (reduced to 1080p on the phone)
                is uploaded to our private storage, along with a few frames sampled from it (see Section 6). A clip
                can show other people at the table, and what they say.
              </>,
              <>
                <strong style={{ color: COLORS.white }}>Hand reels and your brand kit</strong>{" "}— so your account
                shows the same work in the app and in the PokerCreator.ai studio (app.pokercreator.ai), we store:
                each hand reel you make, with everything on it (the cards, players&apos; names and stacks, captions,
                hooks, text, and the photos, GIFs and sounds you add); the reels you export; your creator profile
                and brand kit (handle, profile picture, colours, call to action, and your end card with its
                pictures, art and music); and the reel styles you save.
              </>,
              <>
                <strong style={{ color: COLORS.white }}>Your voice (optional)</strong> — if you choose to make
                voice-overs in your own voice in the studio, a short recording of you reading a passage aloud,
                and when you agreed to its use. See Your voice.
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
                <strong style={{ color: COLORS.white }}>Usage analytics</strong> — what you do in the app and
                the studio, collected via Mixpanel: for example opening the app, signing in (and how), onboarding
                steps, starting and reading a hand, exporting a reel, asking for a change, making a drawing or a
                style kit, reaching a plan&rsquo;s limit, whether each worked, and what it cost us to run. When
                the app crashes, the next time you open it sends what went wrong: the error message, where in
                the app&rsquo;s code it happened, the app version, and whether the app was open or closing. These
                events are linked to your account id, so the app and the studio count as one person. Your name,
                email, clips, chip photos, hands and stack counts are <em>never</em> sent to Mixpanel.
              </>,
              <>
                <strong style={{ color: COLORS.white }}>Device information</strong> — device type, operating
                system version, and app version, used for diagnostics and compatibility.
              </>,
            ]} />
          </Section>

          {/* ── Waitlist ── */}
          <Section title="Waitlist" id="waitlist">
            <P>
              If you join the waitlist on this website, we store your <strong style={{ color: COLORS.white }}>email
              address</strong>, the time you joined, and which form you used. We use it only to tell you when the
              app launches. We don&apos;t use it for anything else, and we don&apos;t share or sell it.
            </P>
            <P>
              The legal basis is your consent (Art. 6(1)(a) GDPR), which you give by submitting the form. You can
              withdraw it at any time by emailing us at the address below, and we will delete your email. The list
              is stored in Supabase (see Section 6). We keep it until you ask us to remove you or we close the
              waitlist after launch, whichever comes first.
            </P>
          </Section>

          {/* ── Website visits ── */}
          <Section title="Website visits" id="website-visits">
            <P>
              When you visit this website or the PokerCreator.ai studio in your browser (app.pokercreator.ai), we
              count visits and page views with <strong style={{ color: COLORS.white }}>Vercel Web Analytics</strong>.
              It sets no cookies and stores nothing on your device. It records the page you opened (without any
              query string or reel, event or account id in its address), the site that linked you here, your
              browser, operating system, device type and country.
            </P>
            <P>
              It also counts a few actions. On this website: clicking a &ldquo;Try it free&rdquo; button, and opening
              the developer docs or portal. In the studio: starting the Free plan without an account, opening the sample hand and how far
              its walkthrough got, creating an account when going Pro (whether with email, Apple or Google), reading a hand, exporting a reel, asking for a change, making a drawing, a voice-over or a style kit,
              scanning a stack, whether each of these worked or hit the Free plan&rsquo;s limit, clicking
              &ldquo;Go Pro&rdquo; (and where), starting checkout (the plan, and whether with a free trial) and
              subscribing. These counts never include your name, email, account id, clips, hands or reels.
            </P>
            <P>
              Visitors are told apart by a hash of the request that is discarded after 24 hours; it is not linked
              to you or your account, and your IP address is not stored. We use these numbers only to see how many
              people visit, which pages they read and which parts of the studio they use. The legal basis is our
              legitimate interest in understanding how the site and the studio are used (Art. 6(1)(f) GDPR).
            </P>
            <P>
              When you are signed in to the studio, signing in and the actions that run on our servers (reading
              a hand, exporting a reel, asking for a change, making a drawing, a voice-over or a style kit, reaching a
              limit) are also sent to Mixpanel from our servers, linked to your account id, as described under
              Usage analytics. This sets no cookies either, and the legal basis is the same legitimate interest.
            </P>
          </Section>

          {/* ── Support messages ── */}
          <Section title="Support messages" id="support-messages">
            <P>
              If you send us a message with the form on the support page, we store your <strong style={{ color: COLORS.white }}>name,
              email address</strong>, your message and when you sent it. We use them only to answer you and to handle
              any follow-up, and we don&apos;t share or sell them.
            </P>
            <P>
              The legal basis is our legitimate interest in answering your request (Art. 6(1)(f) GDPR). Messages are
              stored in Supabase (see Section 6). We keep a message only as long as we need it to deal with your
              request; you can ask us to delete it sooner by emailing the address below.
            </P>
          </Section>

          {/* ── Your voice ── */}
          <Section title="Your voice" id="voice">
            <P>
              In the studio and in the app you can make voice-overs for your reels in your own voice, with subtitles.
              This is optional and starts only when you record your voice and tick &ldquo;This is my own voice&rdquo;.
            </P>
            <UL items={[
              <>
                <strong style={{ color: COLORS.white }}>What we keep:</strong> the recording of you reading the
                passage shown (up to 30 seconds), in private storage that only our servers can read, with the time
                you agreed and the wording you agreed to. It is used for nothing but your own voice-overs.
              </>,
              <>
                <strong style={{ color: COLORS.white }}>How a voice-over is made:</strong> when you ask for one, our
                server sends your recording and the script, through Vercel&rsquo;s AI Gateway, to{" "}
                <strong style={{ color: COLORS.white }}>Mistral AI</strong> (Voxtral, in the EU), which speaks the
                script in your voice and returns it. Mistral keeps neither the recording nor the result and does not
                train on them. No voice model of you is created or stored anywhere; each voice-over is made from the
                recording on the spot.
              </>,
              <>
                <strong style={{ color: COLORS.white }}>Subtitles:</strong> to time each word, the voice-over (or a
                voice-over you recorded yourself, if you ask for its subtitles) is sent, through the same gateway, to{" "}
                <strong style={{ color: COLORS.white }}>ElevenLabs</strong> for transcription. Your passage recording is
                never sent to ElevenLabs.
              </>,
              <>
                <strong style={{ color: COLORS.white }}>A hand told aloud:</strong> when you hold the microphone on
                &ldquo;Tell a hand&rdquo; in the app, the recording is sent, through the same gateway, to{" "}
                <strong style={{ color: COLORS.white }}>ElevenLabs</strong> to write down what you said, and the text
                comes back into the box for you to check. The recording isn&rsquo;t kept.
              </>,
              <>
                <strong style={{ color: COLORS.white }}>The voice-overs</strong> you make are stored with your reel
                like your other sounds (an unlisted link, so the export can mix them) and go out in the reels you post.
              </>,
            ]} />
            <P>
              We don&rsquo;t use your voice to identify you. The legal basis is your consent (Art. 6(1)(a) GDPR),
              which you can withdraw at any time: <strong style={{ color: COLORS.white }}>Audio → In your voice →
              Delete</strong> in the studio, or <strong style={{ color: COLORS.white }}>Audio → Your voice →
              Delete</strong> in the app, deletes the recording at once. Voice-overs already on your reels stay until
              you delete them or your account. Deleting your account deletes the recording and every voice-over.
              Please record only your own voice.
            </P>
          </Section>

          {/* ── 3. Why We Collect Your Data ── */}
          <Section title="3. Why We Collect Your Data">
            <UL items={[
              "To provide the core service: storing your chip counts and displaying your tournament progression.",
              "To sync your data securely across your devices, and between the app and the PokerCreator.ai studio, via your account.",
              "To improve the app experience based on anonymised usage patterns.",
              "To develop and improve AI-powered chip counting — see Section 4 for full details and your opt-out rights.",
              "To read the hands in your hand reel videos, read them again when our reader improves, and see what you filmed when you ask us for help.",
              "To feature hand reels in our marketing, but only clips you let us feature — see Section 5.",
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
              "Featuring your hands: turn off the switch on a reel's Ready to post sheet, or Profile → Let us feature your hands for all of them.",
              "Full account deletion: available via Settings → Account → Delete Account (see Section 9).",
            ]} />
            <P>
              <strong style={{ color: COLORS.white }}>Featuring your hands in our marketing.</strong>{" "}When a
              hand reel is ready to post, the app shows a switch, &ldquo;Let Poker Creator feature this
              hand&rdquo;. It is on unless you have turned it off in Profile. While it is on, we may use that
              clip and the reel you made from it in our own marketing (our social media accounts, website,
              app store listings and ads) and edit them for it. We record when you set the switch and the
              wording you saw. Turn it off on that reel, or for every clip in Profile, and we stop using those
              clips in anything new; posts already published may stay up. Leave it on only if you are allowed
              to share the clip, including by the people who can be seen or heard in it.
            </P>
          </Section>

          {/* ── 6. Data Storage & Processing ── */}
          <Section title="6. Data Storage & Processing">
            <P>
              Your data is stored in <strong style={{ color: COLORS.white }}>Supabase</strong>, a cloud
              database platform hosted on AWS in the EU (Frankfurt, eu-central-1). All data is encrypted
              in transit (TLS 1.2+) and at rest (AES-256).
            </P>
            <P>
              Photos, videos and other files are kept in Supabase Storage in the same region, in one of two ways:
            </P>
            <UL items={[
              <>
                <strong style={{ color: COLORS.white }}>Private.</strong> Hand reel clips and the reels you
                export. Only you, through the app or the studio, and our team can reach them.
              </>,
              <>
                <strong style={{ color: COLORS.white }}>At a public address.</strong>{" "}
                Chip stack photos, the frames sampled from a clip to read the hand, the still from each clip that shows as the reel&apos;s
                preview in both apps, the photos, GIFs and sounds you add to a reel, your
                profile picture, and your end card&apos;s pictures, art and music. Each address contains a long
                random part and is not listed anywhere, but anyone who has the address can open the file. Only
                add pictures and sounds you are happy for others to see.
              </>,
            ]} />
            <P>
              We keep your hand reels, exports, brand kit and saved styles while you have an account. When you
              delete a reel, it disappears from the app and the studio, but we keep its record, its clip and the
              files on it until you delete your account; its exported video may be kept too. A deleted style is
              kept the same way. Deleting your account removes all of it (see Section 9).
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
                <strong style={{ color: COLORS.white }}>Supabase</strong> (database, authentication &amp; file storage)
                — stores your account and app data on EU infrastructure. Privacy policy:{" "}
                <a href="https://supabase.com/privacy" style={{ color: COLORS.greenLight }} target="_blank" rel="noopener noreferrer">supabase.com/privacy</a>
              </>,
              <>
                <strong style={{ color: COLORS.white }}>Apple Sign-In / Google Sign-In</strong> — used
                for authentication only. We receive only your name and email; we do not access any other
                data from your Apple or Google account.
              </>,
              <>
                <strong style={{ color: COLORS.white }}>Mixpanel</strong> (analytics) — receives usage
                events from the app and from our servers, linked to your account id (see Usage analytics).
                Mixpanel does not receive your name, email, clips, chip photos, hands or stack counts. Privacy policy:{" "}
                <a href="https://mixpanel.com/legal/privacy-policy" style={{ color: COLORS.greenLight }} target="_blank" rel="noopener noreferrer">mixpanel.com/legal/privacy-policy</a>
              </>,
              <>
                <strong style={{ color: COLORS.white }}>Mistral AI</strong> (voice-overs in your voice, through
                Vercel&rsquo;s AI Gateway) — receives your voice recording and a script only when you make a voice-over,
                keeps neither and doesn&rsquo;t train on them (see Your voice). Privacy policy:{" "}
                <a href="https://mistral.ai/terms#privacy-policy" style={{ color: COLORS.greenLight }} target="_blank" rel="noopener noreferrer">mistral.ai/terms</a>
              </>,
              <>
                <strong style={{ color: COLORS.white }}>ElevenLabs</strong> (subtitles, through Vercel&rsquo;s AI
                Gateway) — receives a voice-over to time its words for subtitles, or a hand you told aloud in the app
                to write it down (see Your voice). Privacy policy:{" "}
                <a href="https://elevenlabs.io/privacy-policy" style={{ color: COLORS.greenLight }} target="_blank" rel="noopener noreferrer">elevenlabs.io/privacy-policy</a>
              </>,
              <>
                <strong style={{ color: COLORS.white }}>Vercel</strong> (website hosting &amp; visit statistics)
                — serves this website and the web studio, and counts visits without cookies (see Website visits). Privacy policy:{" "}
                <a href="https://vercel.com/legal/privacy-policy" style={{ color: COLORS.greenLight }} target="_blank" rel="noopener noreferrer">vercel.com/legal/privacy-policy</a>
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
              Chip stack photos, hand reel videos, your hand reels and their exports, your brand kit, your saved
              styles, your voice recording and voice-overs, and every file you uploaded for them are deleted alongside your account. Anonymised, aggregated data that has
              already been incorporated into AI model training may be retained, as it is no longer
              personally identifiable.
            </P>
          </Section>

          {/* ── 10. Data Retention ── */}
          <Section title="10. Data Retention">
            <P>
              Waitlist emails are kept until you ask us to remove them or we close the waitlist after launch.
              We retain your personal data for as long as your account is active. Upon account deletion,
              all personal data, chip stack photos, hand reel videos, hand reels, exported reels, your brand kit,
              your voice recording and voice-overs, and the files you uploaded for them are permanently deleted within 30 days.
              A voice recording you delete in the studio is deleted at once. Aggregated,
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
        </main>
        <SiteFooter />
      </div>
  );
}
