// Lint for the studio's JavaScript. CI runs it with ESLint 9:
//   npm install --no-save --no-package-lock eslint@9 globals@16 && npx eslint .
// Only checks that catch real faults are on (undefined names, unused code,
// unreachable code); formatting is left alone.
import js from '@eslint/js';
import globals from 'globals';

const faults = {
  ...js.configs.recommended.rules,
  'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true }],
  'no-empty': ['error', { allowEmptyCatch: true }],
  // Off: deliberate patterns used across the code base.
  'no-control-regex': 'off',
  'no-cond-assign': 'off',
  'no-constant-condition': 'off',
  'no-fallthrough': 'off',
  'no-useless-escape': 'off',
  'no-case-declarations': 'off',
  'no-prototype-builtins': 'off',
};

export default [
  { ignores: ['vendor/**', 'node_modules/**', 'docs/history/**', 'unraid/**', 'tests/fixtures/qrcode-generator-2.0.4.mjs'] },
  {
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.browser } },
    rules: faults,
  },
  {
    files: ['*-worker.js'],
    languageOptions: { globals: { ...globals.worker } },
  },
  {
    files: ['*-worklet.js'],
    languageOptions: { globals: { ...globals.audioWorklet } },
  },
  {
    files: ['tests/**/*.mjs', 'tools/**/*.mjs'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    // Browser tests: Node code that also hands functions to the page.
    files: ['tests/**/*.cjs', 'tools/**/*.cjs', 'companion/**/*.js'],
    // no-undef is off because page.evaluate callbacks use names the page defines.
    languageOptions: { sourceType: 'commonjs', globals: { ...globals.node, ...globals.browser } },
    rules: { ...faults, 'no-undef': 'off' },
  },
];
