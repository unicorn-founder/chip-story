import type { NextConfig } from "next";

const nextConfig: NextConfig = {
    serverExternalPackages: ['sharp'],
    outputFileTracingIncludes: {
        '/api/chips/count/route': ['./node_modules/@img/**/*'],
    },
};

export default nextConfig;