import type { NextConfig } from 'next';

// The portal is a dashboard: no image processing, no model inference, nothing
// that needs the file-tracing and external-package config the backend carries.
// Keeping this file empty is the point of splitting the apps.
const nextConfig: NextConfig = {};

export default nextConfig;
