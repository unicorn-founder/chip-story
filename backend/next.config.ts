import type { NextConfig } from "next";

const nextConfig = {
    serverExternalPackages: ['sharp'],
    outputFileTracingIncludes: {
        '/api/chips/count': ['./node_modules/@img/**/*'],
    },
};
module.exports = nextConfig;
