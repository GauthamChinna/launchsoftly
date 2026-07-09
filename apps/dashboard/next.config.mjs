/** @type {import('next').NextConfig} */
const nextConfig = {
  // Workspace packages are TS source; let Next transpile them.
  transpilePackages: [
    "@launchsoftly/core",
    "@launchsoftly/types",
    "@launchsoftly/adapters-firestore",
  ],
  serverExternalPackages: ["firebase-admin"],
  // The workspace packages (and this app) use ESM `.js` import specifiers that
  // actually point at `.ts` sources. Webpack doesn't do that mapping by default;
  // extensionAlias makes it resolve `./x.js` → `./x.ts`.
  webpack: (config) => {
    config.resolve.extensionAlias = {
      ".js": [".ts", ".tsx", ".js", ".jsx"],
      ".mjs": [".mts", ".mjs"],
    };
    return config;
  },
};

export default nextConfig;
