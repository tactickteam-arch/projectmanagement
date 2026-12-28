import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // No "X-Powered-By: Next.js" header (it only tells visitors what the site runs on).
  poweredByHeader: false,
  // Cache Components is off: every page here is per-user and session-dependent,
  // so plain dynamic rendering is simpler and gives real HTTP redirects for auth.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  experimental: {
    serverActions: { bodySizeLimit: "11mb" },
  },
  // Browser security headers (maintenance finding F6, 20 Dec 2026). No script policy: Next's inline
  // scripts would need nonces; these block framing, MIME sniffing and stray permissions.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Camera for site photos, location for the map pin; nothing else.
          { key: "Permissions-Policy", value: "camera=(self), geolocation=(self), microphone=(), payment=(), usb=()" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
        ],
      },
    ];
  },
};

export default nextConfig;
