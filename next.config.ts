import type { NextConfig } from "next";

// The Content-Security-Policy is set per-request in proxy.ts so script-src can
// use a nonce instead of 'unsafe-inline'. The remaining headers are static and
// live here.
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    // Allow geolocation for same-origin only (the "Use my location" button);
    // an empty allowlist would disable it even for our own page.
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(self)",
  },
];

const nextConfig: NextConfig = {
  output: "standalone",
  // Automatic memoization: the compiler inserts what hand-written useMemo /
  // useCallback would, so the large client providers (PrefsProvider, the
  // dashboard) stop re-rendering every consumer on unrelated changes. The
  // react-hooks lint rules (eslint-config-next) enforce the code it needs.
  reactCompiler: true,
  // The app renders icons with plain <img> (arbitrary admin-chosen URLs) and
  // never uses next/image, so the /_next/image optimizer is dead weight — and
  // it's had its own advisories (AVIF RCE, SVG DoS). Unoptimized means Next
  // doesn't serve that endpoint at all.
  images: { unoptimized: true },
  // So Next's own copy of sharp, for that optimizer, stays out of the image
  // too: sharp loads libvips and some two dozen native libraries under LGPL,
  // MPL and other licences, for a feature turned off here (#838). The admin's
  // browser squares an uploaded icon instead. And Next's downloader for its
  // compiler, with the copy of tar it unpacks with (Blue Oak, a licence not
  // on CLAUDE.md's list): only a build that can't find the compiler loads
  // it, never the server.
  outputFileTracingExcludes: {
    "*": [
      "node_modules/sharp/**",
      "node_modules/@img/**",
      "node_modules/detect-libc/**",
      "node_modules/next/dist/lib/download-swc.js",
      "node_modules/next/dist/compiled/tar/**",
    ],
  },
  // What the server keeps of the weather's answers stays in memory. Next would
  // write them under .next too, which only the image's own user may do: run as
  // another, the log had an error for each (#1524).
  experimental: { isrFlushToDisk: false },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // The page an embed card frames (#1439), which its own policy lets this
      // site alone show.
      { source: "/api/embed/:id", headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }] },
    ];
  },
};

export default nextConfig;
