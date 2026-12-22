import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';
import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import { playwright } from '@vitest/browser-playwright';

const dirname =
  typeof __dirname !== 'undefined'
    ? __dirname
    : path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  // Pre-bundle deep imports reachable only through a single story so Vite's
  // optimizer doesn't discover them mid-run and reload (which fails in-flight
  // browser tests). Covers RosterDialog's Download icon and the calendar-links
  // page's icons + Material subcomponents (Snackbar et al. aren't scanned from
  // other stories, so they'd otherwise trigger a mid-run re-optimize).
  optimizeDeps: {
    include: [
      '@mui/icons-material/Download',
      // Replace lost card on the gift card dialog (#332).
      '@mui/icons-material/SwapHoriz',
      '@mui/icons-material/ContentCopy',
      '@mui/icons-material/EventAvailable',
      '@mui/icons-material/OpenInNew',
      '@mui/material/Box',
      '@mui/material/Card',
      '@mui/material/CardContent',
      '@mui/material/Chip',
      '@mui/material/Divider',
      '@mui/material/IconButton',
      '@mui/material/Link',
      '@mui/material/Snackbar',
      '@mui/material/Stack',
      '@mui/material/Tooltip',
      '@mui/material/Typography',
      '@mui/icons-material/CheckCircle',
      '@mui/icons-material/AccountBalanceWallet',
      '@mui/icons-material/EventBusy',
      '@mui/icons-material/MeetingRoom',
      '@mui/icons-material/ChevronLeft',
      '@mui/icons-material/ChevronRight',
      '@mui/icons-material/Today',
      'qrcode.react',
      // Printed gift certificate barcodes (#314).
      'jsbarcode',
      // The student page tables (#84) and pay-ahead card (legacy #864). Paid is the one
      // that tripped a mid-run re-optimize; the rest are listed so the next
      // story to reach one first does not trip it again.
      // Sort icon in the shared DataTable.
      '@mui/icons-material/UnfoldMore',
      '@mui/icons-material/Search',
      '@mui/icons-material/ExpandMore',
      '@mui/icons-material/Palette',
      '@mui/icons-material/Storefront',
      '@mui/icons-material/Payments',
      '@mui/icons-material/Settings',
      '@mui/icons-material/Home',
      '@mui/icons-material/MusicNote',
      '@mui/material/Collapse',
      '@mui/material/InputAdornment',
      '@mui/material/Menu',
      '@mui/material/MenuItem',
      '@mui/material/ButtonBase',
      '@mui/material/Popover',
      '@mui/material/styles',
      '@mui/icons-material/AccountBalance',
      '@mui/icons-material/AdminPanelSettings',
      '@mui/icons-material/Business',
      '@mui/icons-material/Campaign',
      '@mui/icons-material/FolderShared',
      '@mui/icons-material/Language',
      '@mui/icons-material/ListAlt',
      '@mui/icons-material/Phone',
      '@mui/icons-material/RocketLaunch',
      '@mui/icons-material/School',
      '@mui/icons-material/ShoppingCart',
      '@mui/icons-material/Add',
      '@mui/icons-material/Block',
      '@mui/icons-material/Cancel',
      '@mui/icons-material/CreditCard',
      '@mui/icons-material/Delete',
      // Product photos: listing photos + walkthrough crops.
      '@mui/icons-material/AddPhotoAlternate',
      '@mui/icons-material/CloudUpload',
      '@mui/icons-material/FolderOpen',
      '@mui/icons-material/Edit',
      '@mui/icons-material/Event',
      '@mui/icons-material/MonetizationOn',
      '@mui/icons-material/MoreVert',
      '@mui/icons-material/Paid',
      '@mui/icons-material/PersonOff',
      '@mui/icons-material/PersonOutlined',
      '@mui/icons-material/ReceiptLong',
      '@mui/icons-material/Send',
      '@mui/icons-material/Stars',
      '@mui/icons-material/WarningAmber',
      '@mui/icons-material/StickyNote2Outlined',
    ],
  },
  plugins: [
    storybookTest({
      configDir: path.join(dirname, 'apps/maple-spruce/.storybook'),
    }),
  ],
  test: {
    name: 'storybook',
    dir: dirname,
    browser: {
      enabled: true,
      headless: true,
      // Render every story in the studio's timezone, as Katie and the teachers
      // see it. The CI runner is UTC, which has no daylight saving, so a story
      // set in a clock-change week could never fail there (My Week's day
      // labels slipped a day in the Nov 1 2026 fall-back week).
      provider: playwright({
        contextOptions: { timezoneId: 'America/New_York' },
      }),
      instances: [{ browser: 'chromium' }],
    },
    coverage: {
      provider: 'istanbul',
      reporter: ['json'],
      reportsDirectory: path.join(dirname, 'coverage/storybook'),
      // The stories are the tests, not the code under test. Vitest 4 left
      // them out of coverage by default; Vitest 5 counts them, which pads
      // lines/functions in the merged report and drags branches down.
      exclude: ['**/*.stories.tsx'],
    },
  },
});
