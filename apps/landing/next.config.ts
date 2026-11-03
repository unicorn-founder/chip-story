import type { NextConfig } from 'next';

// The marketing site is static pages and nothing else — no image pipeline, no
// external packages to trace, no long-running routes. An empty config is the
// dividend of splitting it out of the API app.
const nextConfig: NextConfig = {};

export default nextConfig;
