// services/screenshot-mode.ts
//
// Screenshot / recording builds only (EXPO_PUBLIC_SCREENSHOT_MODE=1, never set
// for store builds). The root layout stops routing by session and subscription,
// so a deep link opens any screen directly, signed in or not, and screens that
// read Supabase show the demo rows in services/screenshot-fixtures.ts instead.
// Screens can then be captured on a device without tapping:
//
//   First run
//   chipstory://onboarding?step=count        any onboarding step (see STEPS)
//   chipstory://onboarding?step=insight&tracking=notes
//   chipstory://login?mode=signup
//   chipstory://login?mode=signup&after=purchase   sign-up after subscribing without an account
//   chipstory://paywall?stage=intro           trial explainer (needs a store trial)
//   chipstory://paywall?account=1             paywall with the account sheet open
//   chipstory://trial-started
//
//   App (demo data; event ids are in screenshot-fixtures.ts)
//   chipstory://                              Live, with the WSOP demo event running
//   chipstory://events                        events list
//   chipstory://capture                       the Add sheet
//   chipstory://profile
//   chipstory://event-detail?id=demo-wsop
//   chipstory://select-event
//   chipstory://chipstack-modal?eventId=demo-wsop      camera, demo photo in the viewfinder
//   chipstory://chip-detail?eventId=demo-wsop          stack details with the demo AI count
//   chipstory://snapshot-detail?snapshotId=demo-wsop-snap-9   story editor
//   chipstory://event-chart-share?id=demo-wsop
//   chipstory://add-event
//
// Onboarding steps opened this way show sample answers so the selected states
// and the personalised summary are filled in.

export const SCREENSHOT_MODE = process.env.EXPO_PUBLIC_SCREENSHOT_MODE === '1';
