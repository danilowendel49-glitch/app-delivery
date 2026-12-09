import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Pacotes do monorepo escritos em TypeScript.
  transpilePackages: ["@app/shared", "@app/ui"],
};

export default nextConfig;
