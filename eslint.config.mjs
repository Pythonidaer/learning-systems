/**
 * Plain JavaScript ESLint config for Learning Systems.
 * Copied from Pythonidaer/llm-instruction-toolkit
 * commit 4b204b81ca6140da1db90e4de8b9ad9767bbbd06
 * (code-style-guide/eslint), then adapted to this repository:
 * classic browser scripts in web/, CommonJS tests, and ESM config files.
 * The root package has no "type" field. Toolkit rules keep their original
 * text and use the .mjs extension so only that folder is ESM.
 * React, TypeScript, and Next are not included.
 * Python is outside this config.
 */

import path from "node:path";

import { includeIgnoreFile } from "@eslint/compat";
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import { configs, plugins } from "eslint-config-airbnb-extended";
import { rules as prettierConfigRules } from "eslint-config-prettier";
import prettierPlugin from "eslint-plugin-prettier";
import globals from "globals";

import actionableTodo from "./rules/actionable-todo.mjs";
import noCommentedCode from "./rules/no-commented-code.mjs";
import strictCamelCase from "./rules/strict-camel-case.mjs";

const gitignorePath = path.resolve(".", ".gitignore");

const jsConfig = defineConfig([
  // ESLint recommended config
  {
    name: "js/config",
    ...js.configs.recommended,
  },
  // Stylistic plugin
  plugins.stylistic,
  // Import X plugin
  plugins.importX,
  // Airbnb base recommended config
  ...configs.base.recommended,
]);

const toolkitPlugin = {
  meta: { name: "toolkit" },
  rules: {
    "actionable-todo": actionableTodo,
    "no-commented-code": noCommentedCode,
    "strict-camel-case": strictCamelCase,
  },
};

const toolkitConfig = defineConfig([
  // Node ESM needs the extension on a local import. Airbnb's rule rejects it.
  // The override names only the lint setup, so extension checks stay in place
  // for the rest of the project.
  {
    name: "toolkit/local-esm",
    files: ["eslint.config.mjs", "prettier.config.mjs", "rules/**/*.mjs"],
    languageOptions: {
      sourceType: "module",
      globals: globals.node,
    },
    rules: {
      "import-x/extensions": "off",
      // These files are the lint setup. Their imports are dev dependencies.
      "import-x/no-extraneous-dependencies": [
        "error",
        { devDependencies: true },
      ],
    },
  },
  // Toolkit checks Airbnb Extended does not express.
  {
    name: "toolkit/comments",
    plugins: {
      toolkit: toolkitPlugin,
    },
    rules: {
      "toolkit/actionable-todo": "error",
      "toolkit/no-commented-code": "error",
    },
  },
  {
    name: "toolkit/javascript-names",
    files: ["**/*.js", "**/*.mjs", "**/*.cjs"],
    plugins: {
      toolkit: toolkitPlugin,
    },
    rules: {
      "toolkit/strict-camel-case": "error",
    },
  },
]);

// Airbnb Extended sets parserOptions.ecmaVersion to 6. Flat config keeps that
// value unless a later block replaces parserOptions, so optional catch and
// other current syntax need an explicit override.
const studioGlobals = {
  ...globals.browser,
  marked: "readonly",
  module: "readonly",
};
["LSData", "LSProgress", "LSMarkdown", "LSStorage"].forEach((name) => {
  studioGlobals[name] = "readonly";
});

const environmentConfig = defineConfig([
  {
    name: "learning-systems/language",
    files: ["**/*.{js,mjs,cjs}"],
    languageOptions: {
      ecmaVersion: "latest",
      parserOptions: {
        ecmaVersion: "latest",
      },
    },
  },
  {
    name: "learning-systems/browser",
    files: ["web/**/*.js"],
    ignores: ["web/marked.umd.js"],
    languageOptions: {
      sourceType: "script",
      parserOptions: {
        ecmaVersion: "latest",
        sourceType: "script",
      },
      globals: studioGlobals,
    },
    // These files are classic scripts, not modules. The directive is what
    // turns strict mode on in the browser.
    rules: {
      strict: "off",
    },
  },
  {
    name: "learning-systems/commonjs-tests",
    files: ["tests/**/*.cjs"],
    languageOptions: {
      sourceType: "commonjs",
      parserOptions: {
        ecmaVersion: "latest",
        sourceType: "commonjs",
      },
      globals: globals.node,
    },
    rules: {
      "import-x/no-extraneous-dependencies": [
        "error",
        { devDependencies: true },
      ],
    },
  },
]);

const prettierConfig = defineConfig([
  // Prettier plugin
  {
    name: "prettier/plugin/config",
    plugins: {
      prettier: prettierPlugin,
    },
  },
  // Prettier config
  {
    name: "prettier/config",
    rules: {
      ...prettierConfigRules,
      "prettier/prettier": "error",
    },
  },
]);

export default defineConfig([
  {
    ignores: [
      "**/*.{ts,tsx,mts,cts}",
      "web/marked.umd.js",
      "content/**",
      "migrations/**",
      "source-snapshots/**",
      "dist/**",
    ],
  },
  // Ignore files and folders listed in .gitignore
  includeIgnoreFile(gitignorePath),
  ...jsConfig,
  ...toolkitConfig,
  ...environmentConfig,
  ...prettierConfig,
]);
