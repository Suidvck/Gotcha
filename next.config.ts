import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async rewrites() {
    return {
      // Serve the plain, framework-free page at "/" (URL stays "/").
      beforeFiles: [{ source: "/", destination: "/face.html" }],
    };
  },
  async redirects() {
    // Hide the /face.html path; the canonical URL is the root.
    return [{ source: "/face.html", destination: "/", permanent: false }];
  },
};

export default nextConfig;
