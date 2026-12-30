import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Indikator dev menutupi tombol Mute di pojok kiri bawah; error tetap ditampilkan.
  devIndicators: false,
  // Alamat komputer ini dilihat dari container perekam (LiveKit Egress).
  allowedDevOrigins: ["host.docker.internal"],
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
