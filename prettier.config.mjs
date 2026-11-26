/**
 * Formatting choices for the JavaScript lint base.
 * These are Prettier's defaults, written out so they can be changed on purpose.
 * eslint.config.mjs turns ESLint's formatting rules off, so this file wins.
 */

export default {
  printWidth: 80,
  tabWidth: 2,
  useTabs: false,
  semi: true,
  singleQuote: false,
  trailingComma: "all",
  arrowParens: "always",
  endOfLine: "lf",
};
