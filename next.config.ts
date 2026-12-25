import type { NextConfig } from "next";

const headers = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
];

const config: NextConfig = {
  output: "standalone",
  // Read by name when a quote becomes a PDF, so the build can't find them by itself.
  outputFileTracingIncludes: { "/q/[token]/pdf": ["./node_modules/@fontsource/inter/files/inter-*-{400,600}-normal.woff"] },
  poweredByHeader: false,
  devIndicators: false,
  headers: async () => [{ source: "/:path*", headers }],
};
export default config;
