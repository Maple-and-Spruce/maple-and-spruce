import type { ReactElement } from 'react';
import { Box, Checkbox, FormControlLabel, Link } from '@mui/material';

const SITE = 'https://mapleandsprucefolkarts.com';

/**
 * Consent to class texts at checkout. It starts unticked. The fine print is
 * what the carriers require at the point of sign-up: who is texting, how
 * often, cost, STOP and HELP, and both policies. Change it only together with
 * the site's Text Message Terms and the registered campaign.
 */
export function TextOptIn({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}): ReactElement {
  return (
    <Box>
      <FormControlLabel
        control={
          <Checkbox
            checked={checked}
            onChange={(e) => onChange(e.target.checked)}
            sx={{ pl: 0 }}
          />
        }
        label="Text me class reminders and a review link"
        sx={{ mt: -1, mx: 0 }}
      />
      {checked && (
        <Box sx={{ fontSize: 14, lineHeight: 1.45, color: 'text.secondary' }}>
          Maple &amp; Spruce sends up to 2 texts per class. Message and data
          rates may apply. Reply STOP to end or HELP for help.{' '}
          <Link href={`${SITE}/text-message-terms`} target="_blank" rel="noopener">
            Terms
          </Link>{' '}
          &middot;{' '}
          <Link href={`${SITE}/privacy-policy`} target="_blank" rel="noopener">
            Privacy
          </Link>
        </Box>
      )}
    </Box>
  );
}
