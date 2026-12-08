import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Reading recordings are multipart uploads of up to 7 MB (two minutes of audio).
  experimental: { serverActions: { bodySizeLimit: '8mb' } },
};

export default nextConfig;
