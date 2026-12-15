import type { NextConfig } from "next";

const list = (value: string | undefined) =>
  (value ?? "").split(",").map((s) => s.trim()).filter(Boolean);

const nextConfig: NextConfig = {
  // @kanban/shared exports TypeScript source, so Next has to compile it.
  transpilePackages: ["@kanban/shared"],
  // Dev only: extra hostnames allowed to load the dev server (e.g. a LAN IP).
  allowedDevOrigins: list(process.env.ALLOWED_DEV_ORIGINS),
  async rewrites() {
    const api = process.env.API_URL ?? "http://localhost:4000";
    return [{ source: "/api/:path*", destination: `${api}/:path*` }];
  },
};

export default nextConfig;