import type { NextConfig } from 'next';

// The web app is the consumer app in a browser: it reads and writes the user's
// own rows through their Supabase session. Counting a photo is the backend's
// job (api.chipsstory.com), so nothing heavy belongs here — same rule as the
// portal and the landing page.
const nextConfig: NextConfig = {
    // Demo mode builds into its own folder (.claude/launch.json "web-demo"), so
    // it can run next to the real-data server: Next allows one dev server per
    // build folder.
    distDir: process.env.NEXT_DIST_DIR || '.next',
};

export default nextConfig;
