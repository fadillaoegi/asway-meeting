import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Clean architecture: dependensi hanya boleh mengarah ke dalam (domain <- application <- luar).
const layer = (files, forbidden, message) => ({
  files,
  rules: {
    "no-restricted-imports": [
      "error",
      { patterns: [{ regex: `(^@|\\.\\.)/(${forbidden.join("|")})(/|$)`, message }] },
    ],
  },
});
const innerLayers = (files) => ({
  files,
  rules: {
    "no-restricted-imports": [
      "error",
      {
        patterns: [
          {
            regex: "^(?!\\.|zod$)",
            message: "Domain, contracts, dan application tidak boleh bergantung pada library atau framework.",
          },
          {
            regex: "/(infrastructure|server|client|app)(/|$)",
            message: "Lapisan dalam tidak boleh mengenal lapisan luar.",
          },
        ],
      },
    ],
  },
});

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  innerLayers(["src/domain/**", "src/contracts/**", "src/application/**"]),
  layer(["src/infrastructure/**"], ["server", "client", "app"], "Infrastructure hanya mengenal application, contracts, dan domain."),
  layer(["src/client/**"], ["application", "infrastructure", "server", "domain"], "Klien hanya berbicara lewat contracts."),
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "release/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
