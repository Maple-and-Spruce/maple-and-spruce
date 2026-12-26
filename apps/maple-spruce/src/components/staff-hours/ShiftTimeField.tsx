'use client';

import { useEffect, useRef, useState } from 'react';
import { Autocomplete, TextField, Typography } from '@mui/material';
import {
  formatWorkMinutes,
  formatWorkShiftTime,
  parseWorkShiftTime,
  workShiftDuration,
  workShiftTimeOptions,
} from '@maple/ts/domain';

/**
 * A time to type loosely (`9`, `930`, `1:15p`) or pick from a list of
 * 15-minute steps. An end time's list starts after `start` and shows how long
 * the shift would be, the way calendar apps do it.
 */
export function ShiftTimeField({
  label,
  value,
  onChange,
  start,
  latest,
  error,
}: {
  label: string;
  /** `HH:mm`, or empty when nothing readable is typed. */
  value: string;
  onChange: (time: string) => void;
  /** Given for an end time. */
  start?: string;
  /** Minutes after midnight; later times are not offered. */
  latest?: number;
  error?: string;
}) {
  const shown = value ? formatWorkShiftTime(value) : '';
  const [text, setText] = useState(shown);
  const [isTyping, setIsTyping] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  /** The arrow keys have moved into the list since the last typing. */
  const usedArrows = useRef(false);

  // Follow a value set from outside, such as the form clearing after a save,
  // but leave the text alone while someone is typing it.
  useEffect(() => {
    if (!isTyping) setText(shown);
  }, [shown, isTyping]);

  const options = workShiftTimeOptions(start || undefined, latest);
  return (
    <Autocomplete
      freeSolo
      fullWidth
      disableClearable
      openOnFocus
      open={isOpen}
      onOpen={() => setIsOpen(true)}
      onClose={() => setIsOpen(false)}
      options={options}
      value={value}
      inputValue={text}
      getOptionLabel={(time) => (time ? formatWorkShiftTime(time) : '')}
      // Typing moves the list to that time instead of matching text.
      filterOptions={(all) => (isTyping && value ? all.filter((time) => time >= value) : all)}
      onInputChange={(_event, next, reason) => {
        if (reason !== 'input') return;
        setIsTyping(true);
        usedArrows.current = false;
        setText(next);
        onChange(parseWorkShiftTime(next, start || undefined) ?? '');
      }}
      onChange={(_event, time) => {
        // Enter on typed text arrives here as that text; it is already saved.
        if (!options.includes(time)) return;
        setIsTyping(false);
        setText(formatWorkShiftTime(time));
        onChange(time);
      }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') usedArrows.current = true;
        // Enter after typing submits the form with what was typed, rather than
        // picking the list's nearest time.
        if (event.key === 'Enter' && isTyping && !usedArrows.current) {
          event.defaultMuiPrevented = true;
          // Out of the way of whatever saving has to say.
          setIsOpen(false);
        }
      }}
      onBlur={() => {
        // Writes a readable time out in full; leaves anything else to be fixed.
        if (value) setIsTyping(false);
      }}
      renderOption={({ key, ...props }, time) => (
        <li key={key} {...props}>
          {formatWorkShiftTime(time)}
          {start && (
            <Typography component="span" variant="body2" color="textSecondary" sx={{ whiteSpace: 'pre' }}>
              {'  '}
              ({formatWorkMinutes(workShiftDuration({ startTime: start, endTime: time }))})
            </Typography>
          )}
        </li>
      )}
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          placeholder={start === undefined ? '9:30 AM' : '4:30 PM'}
          error={Boolean(error)}
          helperText={error}
        />
      )}
    />
  );
}
