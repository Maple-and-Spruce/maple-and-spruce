import { defineConfig } from 'oxlint';
import sonarjs from 'eslint-plugin-sonarjs';

/**
 * The repo's one linter config. Run it with `pnpm lint`.
 *
 * Rules named without a prefix, `typescript/` and `react/` are Oxlint's own.
 * `sonarjs/`, `@nx/` and `maple/` run as JavaScript plugins, which is why
 * `eslint` is still installed: those packages load it, but it is never run.
 *
 * To silence one line, use `// oxlint-disable-next-line <rule> -- <why>`.
 */

const errors = (rules: string[]) =>
  Object.fromEntries(rules.map((rule) => [rule, 'error' as const]));
const warnings = (rules: string[]) =>
  Object.fromEntries(rules.map((rule) => [rule, 'warn' as const]));

export default defineConfig({
  plugins: ['typescript', 'react'],
  jsPlugins: [
    'eslint-plugin-sonarjs',
    '@nx/eslint-plugin',
    './tools/oxlint-maple-plugin.mjs',
  ],
  // Rules are listed one by one, so an Oxlint upgrade never adds new failures.
  categories: { correctness: 'off' },
  options: { reportUnusedDisableDirectives: 'warn' },
  ignorePatterns: [
    '.nx',
    '**/dist',
    '**/out-tsc',
    '**/.next',
    '**/storybook-static',
    '**/vitest.config.*.timestamp*',
  ],
  rules: {
    ...(sonarjs.configs.recommended.rules as Record<string, 'error' | 'off'>),
    ...errors([
      // JavaScript mistakes
      'for-direction',
      'no-array-constructor',
      'no-async-promise-executor',
      'no-compare-neg-zero',
      'no-cond-assign',
      'no-constant-binary-expression',
      'no-constant-condition',
      'no-control-regex',
      'no-debugger',
      'no-delete-var',
      'no-dupe-else-if',
      'no-duplicate-case',
      'no-empty',
      'no-empty-character-class',
      'no-empty-pattern',
      'no-empty-static-block',
      'no-ex-assign',
      'no-extra-boolean-cast',
      'no-fallthrough',
      'no-global-assign',
      'no-invalid-regexp',
      'no-irregular-whitespace',
      'no-loss-of-precision',
      'no-misleading-character-class',
      'no-nonoctal-decimal-escape',
      'no-prototype-builtins',
      'no-regex-spaces',
      'no-self-assign',
      'no-shadow-restricted-names',
      'no-sparse-arrays',
      'no-unassigned-vars',
      'no-unsafe-finally',
      'no-unsafe-optional-chaining',
      'no-unused-expressions',
      'no-unused-labels',
      'no-unused-private-class-members',
      'no-useless-backreference',
      'no-useless-catch',
      'no-useless-escape',
      'no-var',
      'prefer-const',
      'prefer-rest-params',
      'prefer-spread',
      'require-yield',
      'use-isnan',
      'valid-typeof',
      // TypeScript
      'typescript/adjacent-overload-signatures',
      'typescript/ban-ts-comment',
      'typescript/no-duplicate-enum-values',
      'typescript/no-extra-non-null-assertion',
      'typescript/no-misused-new',
      'typescript/no-namespace',
      'typescript/no-non-null-asserted-optional-chain',
      'typescript/no-this-alias',
      'typescript/no-unnecessary-type-constraint',
      'typescript/no-unsafe-declaration-merging',
      'typescript/no-unsafe-function-type',
      'typescript/no-wrapper-object-types',
      'typescript/prefer-as-const',
      'typescript/prefer-namespace-keyword',
      'typescript/triple-slash-reference',
      // This repo's own (tools/oxlint-maple-plugin.mjs)
      'maple/no-mui-color-path',
    ]),
    // Warnings mark problems the code already had when each rule arrived. Fix
    // the last one of a kind, then move the rule up to an error.
    ...warnings([
      'no-case-declarations',
      'no-empty-function',
      'no-unused-vars',
      'no-useless-assignment',
      'preserve-caught-error',
      'typescript/no-empty-interface',
      'typescript/no-empty-object-type',
      'typescript/no-explicit-any',
      'typescript/no-inferrable-types',
      'typescript/no-non-null-assertion',
      'react/exhaustive-deps',
      'react/rules-of-hooks',
      'sonarjs/assertions-in-tests',
      'sonarjs/no-clear-text-protocols',
      'sonarjs/no-dead-store',
      'sonarjs/no-floating-point-equality',
      'sonarjs/no-globals-shadowing',
      'sonarjs/no-hardcoded-passwords',
      'sonarjs/no-nested-conditional',
      'sonarjs/no-nested-template-literals',
      'sonarjs/no-skipped-tests',
      'sonarjs/no-small-switch',
      'sonarjs/no-unused-vars',
      'sonarjs/parameterized-tests',
      'sonarjs/prefer-specific-assertions',
      'sonarjs/pseudo-random',
      'sonarjs/public-static-readonly',
      'sonarjs/slow-regex',
      'sonarjs/super-linear-regex',
      'sonarjs/todo-tag',
      'sonarjs/unused-import',
      'sonarjs/use-type-alias',
    ]),
    // Finds nothing under Oxlint (it needs an ESLint parser), so do not pretend it runs.
    'sonarjs/no-commented-code': 'off',
    'sonarjs/cognitive-complexity': ['warn', 15],
    'sonarjs/no-duplicate-string': ['warn', { threshold: 5 }],
    // Needs Nx's project graph and passes silently without it; `pnpm lint` builds it.
    '@nx/enforce-module-boundaries': [
      'error',
      {
        // Libs here are bundled from source, never built on their own.
        enforceBuildableLibDependency: false,
        depConstraints: [{ sourceTag: '*', onlyDependOnLibsWithTags: ['*'] }],
      },
    ],
  },
  overrides: [
    {
      // Browser code runs in the viewer's local time, where clocks change.
      files: [
        'libs/react/**/*.{ts,tsx}',
        'apps/maple-spruce/src/**/*.{ts,tsx}',
        'apps/webflow-components/src/**/*.{ts,tsx}',
      ],
      rules: { 'maple/no-day-as-24-hours': 'error' },
    },
    {
      files: ['**/*.spec.{ts,tsx}', '**/*.stories.{ts,tsx}'],
      rules: { 'maple/no-day-as-24-hours': 'off' },
    },
  ],
});
