import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Ship data/sample.json with the server build so the demo works anywhere.
  outputFileTracingIncludes: { "/**": ["./data/sample.json"] },
};

export default nextConfig;
