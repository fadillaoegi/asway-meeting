import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Indikator dev menutupi tombol Mute di pojok kiri bawah; error tetap ditampilkan.
  devIndicators: false,
  // Alamat komputer ini dilihat dari container perekam (LiveKit Egress).
  allowedDevOrigins: ["host.docker.internal"],
  // Diisi scripts/build-release.mjs; dibaca /api/health supaya update-vps.sh tahu versi yang berjalan.
  env: { APP_BUILD: process.env.APP_BUILD ?? "dev" },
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
