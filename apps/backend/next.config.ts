import type { NextConfig } from "next";

const nextConfig: NextConfig = {
    serverExternalPackages: ['sharp', '@napi-rs/canvas', '@ffmpeg-installer/ffmpeg'],
    // sharp is an external package, so its native binaries are NOT traced from
    // the import graph — each route that touches sharp needs the @img platform
    // packages (the .node binding AND its libvips sibling) copied in explicitly,
    // or the lambda throws ERR_DLOPEN_FAILED at first call. This was scoped to
    // /api/chips/count alone and every other sharp route shipped broken; keep it
    // project-wide ('/*' is the documented global key) so adding a route cannot
    // reintroduce that.
    outputFileTracingIncludes: {
        '/*': ['./node_modules/@img/**/*'],
        // The MP4 export (app/lib/reel-export): the Skia canvas's native binding,
        // the ffmpeg binary and the two faces, none of them reached by tracing.
        // This route only: the binaries are large.
        '/api/reel/render': [
            './node_modules/@napi-rs/**/*',
            './node_modules/@ffmpeg-installer/**/*',
            './node_modules/@fontsource/schibsted-grotesk/files/*-normal.woff2',
            './node_modules/@fontsource/geist-mono/files/*-normal.woff2',
            './node_modules/@fontsource/noto-sans-symbols-2/files/noto-sans-symbols-2-symbols-400-normal.woff2',
        ],
    },
};

export default nextConfig;
