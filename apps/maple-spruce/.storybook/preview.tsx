import type { Preview } from '@storybook/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@maple/react/theme';
import '../src/app/global.css';

const preview: Preview = {
  decorators: [
    (Story) => (
      <ThemeProvider>
        <Story />
      </ThemeProvider>
    ),
    // The admin app's shared query cache (DataProvider), empty for each story.
    (Story, { loaded }) => (
      <QueryClientProvider client={loaded['queryClient'] as QueryClient}>
        <Story />
      </QueryClientProvider>
    ),
  ],
  loaders: [() => ({ queryClient: new QueryClient() })],
  parameters: {
    controls: { expanded: true },
    layout: 'centered',
    a11y: {
      // Accessibility testing is enabled for manual review in Storybook UI
      // Set to 'todo' so violations report as warnings without failing vitest
      // This allows us to review and fix a11y issues progressively
      test: 'todo',
    },
  },
};

export default preview;
