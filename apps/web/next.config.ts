import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,

  /**
   * Linting runs once for the whole monorepo from the root (`npm run lint`),
   * against the shared flat config, which is also what CI runs. Letting
   * `next build` start a second, differently-configured ESLint pass over the
   * same files would duplicate the work and report a different set of rules
   * than the gate does, so the build sticks to building.
   */
  eslint: {
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
