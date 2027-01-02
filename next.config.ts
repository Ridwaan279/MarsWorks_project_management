import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The Prisma engine is a native binary; bundling it breaks the server build.
  serverExternalPackages: ["@prisma/client", "@prisma/adapter-pg"],
  poweredByHeader: false,
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        // Nobody may put the site inside their own page, where a click meant
        // for something else could land on Allow or Delete.
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    },
  ],
};

export default nextConfig;
