import { defineConfig } from "tsup";

// The SDK ships self-contained: the internal @launchsoftly/eval-core and
// @launchsoftly/types packages are bundled in (noExternal) rather than declared
// as runtime dependencies, so consumers install a single package.
export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm", "cjs"],
  // `resolve` inlines the internal packages' type declarations into the emitted
  // .d.ts, so consumers don't need @launchsoftly/types installed for types.
  dts: { resolve: ["@launchsoftly/types", "@launchsoftly/eval-core"] },
  clean: true,
  sourcemap: true,
  treeshake: true,
  minify: false,
  noExternal: ["@launchsoftly/eval-core", "@launchsoftly/types"],
  outExtension({ format }) {
    return { js: format === "cjs" ? ".cjs" : ".js" };
  },
});
