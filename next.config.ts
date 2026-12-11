import type { NextConfig } from "next";
import { mobileConfirmationPolicy, mobileConfirmationReferrerPolicy } from "./app/api/mobile/auth/confirm/page-security.mjs";

const nextConfig: NextConfig = {
  reactCompiler: true,
  turbopack: {
    root: process.cwd(),
  },
  async redirects() {
    return [{ source: "/settings/billing", destination: "/billing", permanent: false }];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          {
            key: "Content-Security-Policy",
            value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
          },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
        ],
      },
      {
        source: "/api/mobile/auth/confirm",
        headers: [
          { key: "Content-Security-Policy", value: mobileConfirmationPolicy },
          { key: "Referrer-Policy", value: mobileConfirmationReferrerPolicy },
        ],
      },
    ];
  },
};

export default nextConfig;
