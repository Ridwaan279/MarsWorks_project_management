import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The Prisma engine is a native binary; bundling it breaks the server build.
  serverExternalPackages: ["@prisma/client", "@prisma/adapter-pg"],
  // Nobody may put the page that allows an AI app inside their own, where a
  // click meant for something else could land on Allow.
  headers: async () => [
    {
      source: "/connect/:path*",
      headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Frame-Options", value: "DENY" },
      ],
    },
  ],
};

export default nextConfig;
