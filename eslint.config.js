import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: [".claude/**"] },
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
      "@typescript-eslint/consistent-type-imports": "error",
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
  {
    // Async test doubles implement promise-returning interfaces without awaiting.
    files: ["**/*.test.ts", "**/*.test-helper.ts"],
    rules: { "@typescript-eslint/require-await": "off" },
  },
);
