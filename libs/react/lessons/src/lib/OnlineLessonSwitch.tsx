'use client';

/**
 * In person or online, the same switch when adding a lesson and editing one.
 *
 * An online lesson uses no room, so it needs no block: the dialogs hide both
 * while this is on, and any time can be saved.
 */
import {
  FormControl,
  FormControlLabel,
  FormHelperText,
  Switch,
} from '@mui/material';

interface OnlineLessonSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
}

export function OnlineLessonSwitch({
  checked,
  onChange,
}: OnlineLessonSwitchProps) {
  return (
    <FormControl>
      <FormControlLabel
        control={
          <Switch
            checked={checked}
            onChange={(e) => onChange(e.target.checked)}
          />
        }
        label="Online lesson"
      />
      {checked && (
        <FormHelperText sx={{ mx: 0 }}>
          No room or block needed. Any time works.
        </FormHelperText>
      )}
    </FormControl>
  );
}
