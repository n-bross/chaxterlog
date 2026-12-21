import type { NextConfig } from "next";
import { randomUUID } from "node:crypto";

// This public identifier is embedded into both the client and the version endpoint.
// No credentials belong in `env`: Next.js includes these values in browser bundles.
const version = process.env.VERCEL_DEPLOYMENT_ID ?? (process.env.NODE_ENV === "production" ? randomUUID() : "development");
// The shortcut API runs as Convex HTTP actions; this keeps its public address on the app's own domain.
const convexSiteUrl = (process.env.NEXT_PUBLIC_CONVEX_SITE_URL ?? process.env.NEXT_PUBLIC_CONVEX_URL?.replace(/\/+$/, "").replace(/\.convex\.cloud$/, ".convex.site"))?.replace(/\/+$/, "");
// Clickjacking- und Sniffing-Schutz. Bewusst ohne strenge script-/default-src,
// damit Next.js nicht bricht; die harten Direktiven (frame-ancestors) reichen gegen Einbettung.
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "geolocation=(), microphone=(), browsing-topics=()" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
];
const config: NextConfig = {
  env: { NEXT_PUBLIC_APP_VERSION: version },
  poweredByHeader: false,
  async rewrites() {
    return convexSiteUrl ? [{ source: "/api/v1/:path*", destination: `${convexSiteUrl}/api/v1/:path*` }] : [];
  },
  async headers() {
    return [
      { source: "/manifest.json", headers: [{ key: "Cache-Control", value: "no-cache, max-age=0, must-revalidate" }] },
      { source: "/:path*", headers: securityHeaders },
    ];
  },
};
export default config;
