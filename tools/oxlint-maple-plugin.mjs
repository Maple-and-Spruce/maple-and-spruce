/**
 * Lint rules for mistakes that have bitten this repo. Loaded by
 * `oxlint.config.mts`. Selectors use ESLint's syntax.
 */

/** A rule that reports every node matching any of the selectors. */
const forbid = (message, selectors) => ({
  meta: { type: 'problem', schema: [] },
  create: (context) =>
    Object.fromEntries(
      selectors.map((selector) => [selector, (node) => context.report({ node, message })])
    ),
});

export default {
  meta: { name: 'maple' },
  rules: {
    // MUI 9: a component's `color` prop takes a name ('textSecondary', 'error'),
    // not a palette path. 'text.secondary' matches nothing and renders in the
    // default colour, with no type error.
    'no-mui-color-path': forbid(
      "MUI 9 ignores palette paths in the `color` prop. Use a name ('textSecondary', 'error') or move it to sx.",
      ["JSXAttribute[name.name='color'] Literal[value=/^[a-zA-Z]+\\.[a-zA-Z0-9]+$/]"]
    ),
    // In local time a day is not always 24 hours: adding 24h to a local midnight
    // landed My Week's Monday on Sunday 11 PM in the Nov 1 2026 fall-back week,
    // and stepping a series by 7 * 24h moved 4:00 PM lessons to 3:00 PM.
    'no-day-as-24-hours': forbid(
      'A calendar day is not always 24 hours (clock changes). Step days with addLocalDays or weeks with addWeeksOnWallClock (@maple/ts/domain). For a true duration, disable this line and say why.',
      [
        "BinaryExpression[operator='*']:has(> Literal[value=1000]):has(Literal[value=24]):has(Literal[value=60])",
        "BinaryExpression[operator='*']:has(> Literal[value=24]):has(> Identifier[name=/HOUR/])",
        'Literal[value=86400000], Literal[value=604800000]',
      ]
    ),
  },
};
