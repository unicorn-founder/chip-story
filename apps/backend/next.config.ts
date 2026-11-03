import type { NextConfig } from "next";

const nextConfig: NextConfig = {
    serverExternalPackages: ['sharp'],
    // sharp is an external package, so its native binaries are NOT traced from
    // the import graph — each route that touches sharp needs the @img platform
    // packages (the .node binding AND its libvips sibling) copied in explicitly,
    // or the lambda throws ERR_DLOPEN_FAILED at first call. This was scoped to
    // /api/chips/count alone and every other sharp route shipped broken; keep it
    // project-wide ('/*' is the documented global key) so adding a route cannot
    // reintroduce that.
    outputFileTracingIncludes: {
        '/*': ['./node_modules/@img/**/*'],
    },
};

export default nextConfig;
