import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // React Three Fiber components animate three.js objects by mutating them inside useFrame,
    // outside React's render: the documented R3F pattern, which this compiler rule cannot tell apart.
    files: ["src/components/{scene,machine,environment}/**/*.tsx", "src/components/winner/Celebration.tsx"],
    rules: { "react-hooks/immutability": "off" },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Standalone offline helper, not part of the app bundle.
    "tools/**",
  ]),
]);

export default eslintConfig;
