import js from '@eslint/js';

/**
 * Shared flat ESLint config for the platform-neutral workspace packages
 * (@lineup/shared, @lineup/sdk, @lineup/theme). The mobile app keeps its own
 * eslint-config-expo and the web app its eslint-config-next; a package that
 * wants linting re-exports this from its own eslint.config.mjs.
 */
export default [
  js.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
    },
    rules: {},
  },
  {
    ignores: ['dist/**', 'node_modules/**'],
  },
];
