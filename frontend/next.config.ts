import type { NextConfig } from "next";

// Backend calls are proxied server-side by app/api/[...path]/route.ts (no rewrites needed).
const nextConfig: NextConfig = {
  poweredByHeader: false,
};

export default nextConfig;
