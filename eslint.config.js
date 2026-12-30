import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import astro from 'eslint-plugin-astro';

/*
 * Raw-HTML sinks are banned everywhere. Rich text must go through the sanitising pipeline in
 * src/lib/markdown.ts; client scripts build DOM nodes with textContent / append().
 */
const rawHtmlSinks = [
  {
    selector: 'AssignmentExpression[left.property.name=/^(innerHTML|outerHTML)$/]',
    message: 'Do not assign innerHTML/outerHTML. Use textContent/append(), or render through src/lib/markdown.ts.',
  },
  {
    selector: 'CallExpression[callee.property.name="insertAdjacentHTML"]',
    message: 'insertAdjacentHTML is an XSS sink. Build DOM nodes instead.',
  },
  {
    selector: 'CallExpression[callee.object.name="document"][callee.property.name=/^(write|writeln)$/]',
    message: 'document.write is not allowed.',
  },
];

export default defineConfig([
  globalIgnores([
    'dist/',
    '.astro/',
    'node_modules/',
    'coverage/',
    'reports/',
    'playwright-report/',
    'test-results/',
    'public/admin/decap/', // generated Decap CMS bundle
    'content/',
    'private-seed/',
  ]),

  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...astro.configs['flat/recommended'],
  ...astro.configs['flat/jsx-a11y-recommended'],

  {
    rules: {
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-script-url': 'error',
      'no-restricted-syntax': ['error', ...rawHtmlSinks],
      // `verbatimModuleSyntax` is on: type-only imports must be marked.
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' },
      ],
      // set:html is an injection point: only the four reviewed uses below are allowed.
      'astro/no-set-html-directive': 'error',
    },
  },

  // Reviewed set:html uses: sanitised Markdown output (md / mdInline), the fixed boot script and escaped JSON-LD.
  {
    files: [
      'src/components/Prose.astro',
      'src/components/DeclarationPreview.astro',
      'src/components/home/Hero.astro',
      'src/layouts/Base.astro',
    ],
    rules: { 'astro/no-set-html-directive': 'off' },
  },

  { files: ['src/scripts/**/*.ts', 'public/admin/**/*.js'], languageOptions: { globals: globals.browser } },
  {
    files: ['scripts/**', 'tests/**', '.claude/hooks/**', '*.config.{js,mjs,ts}', 'oauth-worker/test/**'],
    languageOptions: { globals: globals.node },
  },
  { files: ['oauth-worker/src/**'], languageOptions: { globals: { ...globals.serviceworker } } },

  // Tests deliberately contain javascript: URLs as NEGATIVE test vectors for the link and Markdown sanitisers.
  { files: ['tests/**'], rules: { 'no-script-url': 'off' } },
]);
