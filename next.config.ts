import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: [
    '@google-cloud/tasks',
    '@google-cloud/storage',
    'firebase-admin',
  ],
};

export default nextConfig;
