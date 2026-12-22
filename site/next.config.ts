import type { NextConfig } from "next";

// The homepage is plain files: `npm run build` writes them to out/, and any web server can serve them.
export default {
  output: "export",
  images: { unoptimized: true },
  assetPrefix: process.env.ASSET_PREFIX || undefined,
  turbopack: { root: __dirname },
} satisfies NextConfig;
