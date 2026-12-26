'use client';

import type { ReactElement } from 'react';
import {
  Box,
  FormControl,
  FormControlLabel,
  FormLabel,
  Radio,
  RadioGroup,
  TextField,
  Typography,
} from '@mui/material';
import { GIFT_CARD_MESSAGE_MAX_LENGTH, type RegistrationGift } from '@maple/ts/domain';

export interface GiftSeatValues {
  /** The first seat is for someone else. */
  isGift: boolean;
  recipientName: string;
  message: string;
  sendTo: RegistrationGift['sendTo'];
  recipientEmail: string;
}

export const NO_GIFT: GiftSeatValues = {
  isGift: false,
  recipientName: '',
  message: '',
  sendTo: 'buyer',
  recipientEmail: '',
};

/** Flush with the fields below, where MUI would hang the circle outside the form. */
const radioSx = { pl: 0 } as const;
const choiceSx = { mx: 0 } as const;

/**
 * "Who is this seat for?", asked first so the rest of the form is about the
 * right person. For a gift it asks who, what the card says, and how they find
 * out. Shared by both layouts of the class registration form.
 */
export function GiftSeatFields({
  values,
  onChange,
  errors,
  disabled,
}: {
  values: GiftSeatValues;
  onChange: (change: Partial<GiftSeatValues>) => void;
  errors: {
    recipientName?: string | null;
    recipientEmail?: string | null;
    message?: string | null;
  };
  disabled: boolean;
}): ReactElement {
  const left = GIFT_CARD_MESSAGE_MAX_LENGTH - values.message.length;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <FormControl component="fieldset" disabled={disabled}>
        <FormLabel component="legend">Who is this seat for?</FormLabel>
        <RadioGroup
          value={values.isGift ? 'gift' : 'me'}
          onChange={(e) => onChange({ isGift: e.target.value === 'gift' })}
        >
          <FormControlLabel
            value="me"
            control={<Radio sx={radioSx} />}
            sx={choiceSx}
            label="Me"
          />
          <FormControlLabel
            value="gift"
            control={<Radio sx={radioSx} />}
                sx={choiceSx}
            label="Someone else, as a gift"
          />
        </RadioGroup>
      </FormControl>

      {values.isGift && (
        <>
          <Typography variant="body2" color="textSecondary">
            We put their name on the class list and make a card for you to give them.
          </Typography>
          <TextField
            label="Their name"
            value={values.recipientName}
            onChange={(e) => onChange({ recipientName: e.target.value })}
            error={!!errors.recipientName}
            helperText={errors.recipientName}
            autoComplete="off"
            disabled={disabled}
            required
            fullWidth
          />
          <TextField
            label="Your message (optional)"
            value={values.message}
            onChange={(e) => onChange({ message: e.target.value })}
            error={!!errors.message || left < 0}
            helperText={
              errors.message ??
              (left < 0 ? `${-left} characters too long` : `${left} characters left`)
            }
            multiline
            minRows={2}
            disabled={disabled}
            fullWidth
          />
          <FormControl component="fieldset" disabled={disabled}>
            <FormLabel component="legend">How will they find out?</FormLabel>
            <RadioGroup
              value={values.sendTo}
              onChange={(e) =>
                onChange({ sendTo: e.target.value as GiftSeatValues['sendTo'] })
              }
            >
              <FormControlLabel
                value="buyer"
                control={<Radio sx={radioSx} />}
                sx={choiceSx}
                label="I will tell them. Email only me, with the card to print."
              />
              <FormControlLabel
                value="recipient"
                control={<Radio sx={radioSx} />}
                sx={choiceSx}
                label="Email them now"
              />
            </RadioGroup>
          </FormControl>
          {values.sendTo === 'recipient' && (
            <TextField
              label="Their email"
              type="email"
              value={values.recipientEmail}
              onChange={(e) => onChange({ recipientEmail: e.target.value })}
              error={!!errors.recipientEmail}
              helperText={
                errors.recipientEmail ?? 'We also remind them on the day of the class.'
              }
              autoComplete="off"
              disabled={disabled}
              required
              fullWidth
            />
          )}
        </>
      )}
    </Box>
  );
}
