import type { ReactElement } from 'react';
import { Checkbox, FormControlLabel } from '@mui/material';

/**
 * Consent to marketing email at checkout (#35). It starts unticked, and it
 * says how often we write.
 */
export function MarketingOptIn({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}): ReactElement {
  return (
    <FormControlLabel
      control={
        <Checkbox
          name="marketingOptIn"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          sx={{ pl: 0 }}
        />
      }
      label="Add me to your mailing list (every 1–2 weeks)"
      // Close to the email box it belongs to.
      sx={{ mt: -1, mx: 0 }}
    />
  );
}
