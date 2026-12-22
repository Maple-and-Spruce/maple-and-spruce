import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

import type { StorybookConfig } from '@storybook/nextjs-vite';

const config: StorybookConfig = {
  stories: [
    '../src/**/*.stories.@(js|jsx|ts|tsx|mdx)',
    '../../../libs/react/*/src/**/*.stories.@(js|jsx|ts|tsx)',
    // The public Webflow widgets. They ship outside the admin app, but they are
    // React and they carry the ad-tracking that pays for the classes — a play
    // story is the only place their Pixel behavior is exercised in a real
    // browser rather than jsdom.
    '../../webflow-components/src/**/*.stories.@(js|jsx|ts|tsx)',
  ],
  addons: [
    getAbsolutePath('@storybook/addon-a11y'),
    getAbsolutePath('@storybook/addon-vitest'),
  ],
  framework: {
    name: getAbsolutePath('@storybook/nextjs-vite'),
    options: {},
  },
  staticDirs: ['../public'],
  // Pre-bundle icons that only appear in a single story. Otherwise Vite's dep
  // optimizer discovers them mid-run and reloads, which fails in-flight
  // Storybook (vitest) tests — see RosterDialog's Download icon.
  async viteFinal(viteConfig) {
    const { mergeConfig } = await import('vite');
    const { default: tsconfigPaths } = await import('vite-tsconfig-paths');
    return mergeConfig(viteConfig, {
      // On Vite 8, @storybook/nextjs-vite resolves `@maple/*` through Vite's
      // native `resolve.tsconfigPaths`, which only applies a tsconfig's paths
      // to files that tsconfig `include`s. Stories and `.storybook/preview.tsx`
      // sit outside every include (the libs' tsconfig.lib.json excludes
      // stories), so every story failed to resolve its imports. Resolve from
      // tsconfig.base.json instead, the same way the unit-test config does.
      plugins: [
        tsconfigPaths({
          projects: [
            fileURLToPath(new URL('../../../tsconfig.base.json', import.meta.url)),
          ],
        }),
      ],
      optimizeDeps: {
        include: [
          '@mui/icons-material/Download',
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
          // Student page tables (#84) + pay-ahead card (legacy #864). Keep in step with
          // vitest.storybook.config.ts.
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
    });
  },
};

function getAbsolutePath(value: string): string {
  return dirname(fileURLToPath(import.meta.resolve(`${value}/package.json`)));
}

export default config;
