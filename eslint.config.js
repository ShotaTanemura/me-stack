import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    files: ["**/*.ts"],
    extends: [
      js.configs.recommended,
      ...tseslint.configs.recommendedTypeChecked,
    ],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // Async test doubles implement promise-returning interfaces without awaiting.
      "@typescript-eslint/require-await": "off",
      "@typescript-eslint/consistent-type-imports": "error",
      // The scripts guard indexed access and parsed input defensively, and
      // noUncheckedIndexedAccess is off, so the rule flags those guards.
      "@typescript-eslint/no-unnecessary-condition": "off",
      "no-empty": ["error", { allowEmptyCatch: true }],
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/switch-exhaustiveness-check": "error",
    },
  },
  {
    // bun:test types `rejects.toThrow` as void, so awaiting it is flagged although
    // it returns a promise at runtime.
    files: ["**/*.test.ts"],
    rules: { "@typescript-eslint/await-thenable": "off" },
  },
);
