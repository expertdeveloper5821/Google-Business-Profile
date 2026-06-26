import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Strict mode for better React debugging
  reactStrictMode: true,
  // Disable the X-Powered-By header for security
  poweredByHeader: false,
  // Image domains can be configured here as needed
  images: {
    remotePatterns: [],
  },
};

export default nextConfig;
