import type { NextConfig } from "next";

const headers = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
];

const config: NextConfig = {
  output: "standalone",
  // Read by name when a quote becomes a PDF, so the build can't find them by itself.
  outputFileTracingIncludes: { "/q/[token]/pdf": ["./node_modules/@fontsource/inter/files/inter-*-{400,600}-normal.woff"] },
  // A 10 MB contract is 14 MB on its way to the database (src/proxy.ts), and the normal limit would cut it off.
  experimental: { proxyClientMaxBodySize: "16mb" },
  poweredByHeader: false,
  devIndicators: false,
  // Where templates were before they got pages of their own.
  redirects: async () => [{ source: "/templates", destination: "/proposals/templates", permanent: false }, { source: "/templates/:kind(proposals|contracts)/:id", destination: "/:kind/:id", permanent: false }],
  headers: async () => [
    { source: "/:path*", headers },
    // Lead forms sit in agencies' own websites (lib/forms/embed.ts). Nothing else can be framed.
    { source: "/((?!f/).*)", headers: [{ key: "X-Frame-Options", value: "DENY" }] },
  ],
};
export default config;
