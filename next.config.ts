import type { NextConfig } from "next";

const headers = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
];

// The website (public/site) has the main domain to itself. Every other address there forwards to the app, as it did before.
const website = [{ type: "host" as const, value: "flexmatica\\.com" }];

const config: NextConfig = {
  output: "standalone",
  // Read by name when a quote or a contract becomes a PDF, so the build can't find them by itself.
  outputFileTracingIncludes: Object.fromEntries(["/q/[token]/pdf", "/s/[token]/pdf"].map((at) => [at, ["./node_modules/@fontsource/inter/files/inter-*-{400,600}-normal.woff"]])),
  // A 10 MB contract is 14 MB on its way to the database (src/proxy.ts), and the normal limit would cut it off.
  experimental: { proxyClientMaxBodySize: "16mb" },
  poweredByHeader: false,
  devIndicators: false,
  // Where templates were before they got pages of their own.
  redirects: async () => [
    { source: "/:path*", has: [{ type: "host", value: "www\\.flexmatica\\.com" }], destination: "https://flexmatica.com/:path*", permanent: true },
    { source: "/:path((?!site/|privacy$|terms$|robots\\.txt$|sitemap\\.xml$).+)", has: website, destination: "https://app.flexmatica.com/:path", permanent: false },
    { source: "/:page(privacy|terms)", has: [{ type: "host", value: "app\\.flexmatica\\.com" }], destination: "https://flexmatica.com/:page", permanent: false },
    { source: "/templates", destination: "/proposals/templates", permanent: false },
    { source: "/templates/:kind(proposals|contracts)/:id", destination: "/:kind/:id", permanent: false },
  ],
  rewrites: async () => ({
    beforeFiles: [{ source: "/", has: website, destination: "/site/index.html" }, { source: "/:page(privacy|terms)", has: website, destination: "/site/:page.html" }, { source: "/robots.txt", has: website, destination: "/site/robots.txt" }, { source: "/sitemap.xml", has: website, destination: "/site/sitemap.xml" }],
    afterFiles: [],
    fallback: [],
  }),
  headers: async () => [
    { source: "/:path*", headers },
    { source: "/site/:path(.+\\.(?:woff2|webp|png|svg))", headers: [{ key: "Cache-Control", value: "public, max-age=86400" }] },
    // Lead forms sit in agencies' own websites (lib/forms/embed.ts). Nothing else can be framed.
    { source: "/((?!f/).*)", headers: [{ key: "X-Frame-Options", value: "DENY" }] },
  ],
};
export default config;
