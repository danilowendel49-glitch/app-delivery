import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Pacotes do monorepo escritos em TypeScript.
  transpilePackages: ["@app/shared", "@app/ui"],
  // Demonstração: os apps (versão web) ficam em /app e /parceiro como páginas únicas.
  async rewrites() {
    return {
      beforeFiles: [],
      afterFiles: [],
      fallback: [
        { source: "/app", destination: "/app/index.html" },
        { source: "/app/:path*", destination: "/app/index.html" },
        { source: "/parceiro", destination: "/parceiro/index.html" },
        { source: "/parceiro/:path*", destination: "/parceiro/index.html" },
      ],
    };
  },
};

export default nextConfig;
