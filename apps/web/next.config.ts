import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // @kanban/shared exports TypeScript source, so Next has to compile it.
  transpilePackages: ["@kanban/shared"],
  async rewrites() {
    return [{ source: "/api/:path*", destination: "http://localhost:4000/:path*" }];
  },
};

export default nextConfig;