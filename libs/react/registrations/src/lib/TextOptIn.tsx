import { useId, type ReactElement } from 'react';
import { Box, Checkbox, FormControlLabel, Link } from '@mui/material';

const SITE = 'https://mapleandsprucefolkarts.com';

/** Which texts the buyer asked for. */
export interface TextChoices {
  reminders: boolean;
  review: boolean;
}

export const NO_TEXTS: TextChoices = { reminders: false, review: false };

/**
 * Consent to class texts at checkout. Both boxes start unticked, and there are
 * two because the carriers want service texts and promotional ones agreed to
 * separately. The fine print is what they require at the point of sign-up: who
 * is texting, how often, cost, STOP and HELP, and both policies. It always
 * shows, so people read it before they tick, and so do Twilio's reviewers, who
 * never tick anything. Change it only together with the site's Text Message
 * Terms and the registered campaign.
 */
export function TextOptIn({
  value,
  onChange,
}: {
  value: TextChoices;
  onChange: (value: TextChoices) => void;
}): ReactElement {
  const headingId = useId();
  const box = (key: keyof TextChoices, label: string): ReactElement => (
    <FormControlLabel
      control={
        <Checkbox
          name={key === 'reminders' ? 'textReminders' : 'textReview'}
          checked={value[key]}
          onChange={(e) => onChange({ ...value, [key]: e.target.checked })}
          sx={{ pl: 0, py: 0.75 }}
        />
      }
      label={label}
      sx={{ display: 'flex', mx: 0 }}
    />
  );
  return (
    <Box role="group" aria-labelledby={headingId}>
      <Box
        id={headingId}
        sx={{ fontFamily: 'fontFamily', color: 'text.primary' }}
      >
        Text me (optional)
      </Box>
      {box('reminders', 'Class reminders')}
      {box('review', 'Ask me for a review of my class')}
      <Box
        sx={{
          mt: 0.5,
          fontFamily: 'fontFamily',
          fontSize: 14,
          lineHeight: 1.45,
          color: 'text.secondary',
        }}
      >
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
    </Box>
  );
}
