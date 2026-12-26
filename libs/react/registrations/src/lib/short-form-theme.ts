import type { CSSProperties } from 'react';
import { createTheme } from '@mui/material/styles';
import { colors, fonts, text, theme } from '@maple/react/theme';

/**
 * Look of the short registration form: the redesigned class page's greens and
 * rounded shapes. Kept beside the form, not in the shared theme, because the
 * admin app and today's form must not change with it.
 */
export const shortFormTokens = {
  sage: '#4f6143',
  sageDark: '#3f4e35',
  /** Behind a chosen option: a light tint, so it never looks like the main button. */
  sageTint: '#eef1e6',
  brown: text.primary,
  muted: '#5f594d',
  fieldBorder: '#8b8f78',
  /** Hairlines between lines of text. */
  rule: '#d9dbcb',
  fieldRadius: 18,
  pillRadius: 999,
  /** Smallest comfortable size for a finger. */
  tapTarget: 44,
  mainButtonHeight: 54,
} as const;

const t = shortFormTokens;

/** Applied inside the short form only. */
export const shortFormTheme = createTheme(theme, {
  palette: {
    primary: {
      main: t.sage,
      light: t.fieldBorder,
      dark: t.sageDark,
      contrastText: colors.white,
    },
    text: { primary: t.brown, secondary: t.muted },
  },
  shape: { borderRadius: t.fieldRadius },
  components: {
    MuiTypography: {
      // Clear space between a heading and the line under it.
      styleOverrides: { gutterBottom: { marginBottom: 14 } },
    },
    MuiButton: {
      styleOverrides: {
        root: {
          borderRadius: t.pillRadius,
          minHeight: t.tapTarget,
          fontSize: 16,
          // Day and hour choices: a green border and light tint when chosen.
          '&[aria-pressed]': {
            borderRadius: t.fieldRadius,
            border: `1.5px solid ${t.fieldBorder}`,
            backgroundColor: colors.white,
            color: t.brown,
            boxShadow: 'none',
          },
          '&[aria-pressed="true"]': {
            borderColor: t.sage,
            // Thicker by shadow, so choosing one does not move the others.
            boxShadow: `inset 0 0 0 1px ${t.sage}`,
            backgroundColor: t.sageTint,
          },
          '&[aria-pressed].Mui-disabled': { color: t.muted, opacity: 0.6 },
        },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: t.fieldRadius,
          '& .MuiOutlinedInput-notchedOutline': {
            borderColor: t.fieldBorder,
            borderWidth: 1.5,
          },
        },
      },
    },
    MuiTextField: {
      styleOverrides: {
        root: { '& .MuiOutlinedInput-root': { borderRadius: t.fieldRadius } },
      },
    },
  },
});

/**
 * The main button. Inline, because on Webflow it is moved out of the widget's
 * shadow root together with the card box, where MUI's styles do not reach.
 */
export function shortMainButtonStyle(disabled: boolean): CSSProperties {
  return {
    width: '100%',
    boxSizing: 'border-box',
    minHeight: t.mainButtonHeight,
    padding: '14px 24px',
    fontSize: 17,
    fontWeight: 600,
    fontFamily: fonts.button,
    color: colors.white,
    backgroundColor: t.sage,
    border: 'none',
    borderRadius: t.pillRadius,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.6 : 1,
    transition: 'opacity 0.2s',
  };
}
