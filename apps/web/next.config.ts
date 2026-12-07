import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Static export for Vercel / any static host (the app is fully client-side).
  ...(process.env.NEXT_STATIC_EXPORT === "1" ? { output: "export" as const } : {}),
  // Separate output directory for e2e builds so they never overwrite a production build.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  transpilePackages: ["@qey/sdk"],
};

export default nextConfig;
