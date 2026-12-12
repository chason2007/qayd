import js from "@eslint/js";
import tseslint from "typescript-eslint";
import prettier from "eslint-config-prettier";
import nextPlugin from "@next/eslint-plugin-next";
import reactHooks from "eslint-plugin-react-hooks";

/**
 * Shared flat config for every workspace.
 *
 * Each workspace may add its own rules on top (apps/web pulls in the Next.js
 * plugin for React and App Router rules), but the baseline lives here so a
 * rule is not quietly stricter in one package than another.
 */
export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.next/**",
      "**/coverage/**",
      "uae-einvoice/**",
      "**/next-env.d.ts",
      "**/prisma/generated/**",
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommended,
  prettier,

  {
    rules: {
      // An unused variable is usually a half-finished edit, so fail on it —
      // but allow the _-prefix convention for deliberately ignored arguments.
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
      eqeqeq: ["error", "always", { null: "ignore" }],
      "no-console": "off",
    },
  },

  // The web app is the only workspace that renders anything, so the React and
  // Next.js rules are scoped to it rather than applied repo-wide.
  {
    files: ["apps/web/**/*.{ts,tsx}"],
    plugins: {
      "@next/next": nextPlugin,
      "react-hooks": reactHooks,
    },
    rules: {
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs["core-web-vitals"].rules,
      ...reactHooks.configs.recommended.rules,

      // This rule exists to catch <a href="/page"> where a <Link> belongs,
      // but it looks for a pages/ directory. The app is App Router only, so
      // the rule has nothing to check and would otherwise warn on every run.
      "@next/next/no-html-link-for-pages": "off",
    },
  },

  // Money is integer fils. A float literal in a monetary path is the single
  // most likely way this codebase could go wrong, so Number methods that
  // silently produce or accept floats are flagged in the core package.
  {
    files: ["packages/core/src/**/*.ts"],
    rules: {
      "no-restricted-globals": [
        "error",
        {
          name: "parseFloat",
          message:
            "Money is integer fils. Use parseAedToFils / parseAedToUnitPrice from money.ts.",
        },
      ],
    },
  },
);
