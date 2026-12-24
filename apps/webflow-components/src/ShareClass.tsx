import { useMemo, useState, type ReactElement } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import LinkIcon from '@mui/icons-material/Link';
import ShareIcon from '@mui/icons-material/Share';
import {
  buildClassShare,
  emailShareUrl,
  facebookShareUrl,
  smsShareUrl,
  trackShareClass,
  type ShareableClass,
  type ShareMethod,
} from './lib/share-class';

type CopyState = 'idle' | 'copied' | 'failed';

function canUseShareSheet(): boolean {
  return (
    typeof navigator !== 'undefined' && typeof navigator.share === 'function'
  );
}

/**
 * Invite friends to the class just booked.
 *
 * Where the browser has a share sheet (phones, most desktop browsers) the
 * button opens it. Elsewhere, or if the sheet fails, text, email and Facebook
 * links show inline. "Copy link" is always there.
 */
export function ShareClass({ cls }: { cls: ShareableClass }): ReactElement {
  const share = useMemo(() => buildClassShare(cls), [cls]);
  const [showLinks, setShowLinks] = useState(() => !canUseShareSheet());
  const [copyState, setCopyState] = useState<CopyState>('idle');

  const track = (method: ShareMethod): void =>
    trackShareClass(window, { classId: cls.classId, method });

  const openShareSheet = async (): Promise<void> => {
    try {
      await navigator.share(share);
      track('native');
    } catch (error) {
      // Closing the sheet without sharing is a choice, not a failure.
      if ((error as { name?: string } | null)?.name === 'AbortError') return;
      setShowLinks(true);
    }
  };

  const copyLink = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(share.url);
      setCopyState('copied');
      track('copy_link');
    } catch {
      setCopyState('failed');
    }
  };

  const links = [
    ['Text', smsShareUrl(share), 'text'],
    ['Email', emailShareUrl(share), 'email'],
    ['Facebook', facebookShareUrl(share), 'facebook'],
  ] as const;

  return (
    <Box
      data-testid="share-class"
      sx={{
        mb: 3,
        p: 2,
        textAlign: 'center',
        border: 1,
        borderColor: 'divider',
        borderRadius: 1,
        '@media print': { display: 'none' },
      }}
    >
      <Typography variant="h6" sx={{ fontWeight: 600 }}>
        Bring a friend
      </Typography>
      <Typography variant="body2" color="textSecondary" sx={{ mb: 2 }}>
        {cls.privateHours
          ? 'Send this to someone who would love it too.'
          : 'There’s still room. Invite someone to join you.'}
      </Typography>
      <Stack
        direction="row"
        useFlexGap
        spacing={1}
        sx={{ justifyContent: 'center', flexWrap: 'wrap' }}
      >
        {!showLinks && (
          <Button
            variant="contained"
            color="primary"
            startIcon={<ShareIcon />}
            onClick={openShareSheet}
          >
            Share this class
          </Button>
        )}
        <Button
          variant={showLinks ? 'contained' : 'text'}
          color="primary"
          startIcon={<LinkIcon />}
          onClick={copyLink}
        >
          {copyState === 'copied' ? 'Link copied' : 'Copy link'}
        </Button>
        {showLinks &&
          links.map(([label, href, method]) => (
            <Button
              key={method}
              variant="text"
              color="primary"
              component="a"
              href={href}
              {...(method === 'facebook'
                ? { target: '_blank', rel: 'noopener noreferrer' }
                : {})}
              onClick={() => track(method)}
            >
              {label}
            </Button>
          ))}
      </Stack>
      <Box role="status">
        {copyState === 'failed' && (
          <Typography
            variant="body2"
            sx={{ mt: 1, overflowWrap: 'anywhere', userSelect: 'all' }}
          >
            {share.url}
          </Typography>
        )}
      </Box>
    </Box>
  );
}
