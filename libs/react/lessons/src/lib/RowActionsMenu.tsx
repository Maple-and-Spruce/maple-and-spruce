'use client';

/** The ⋮ menu on a row, holding one or more groups of actions. */
import { useState } from 'react';
import { Divider, IconButton, Menu, MenuItem } from '@mui/material';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import type { LessonAction } from './lesson-actions';

export interface RowActionsMenuProps {
  /** Drawn in order, with a line between groups. Empty groups are left out. */
  groups: LessonAction[][];
  /** Names the row for screen readers: "More for Tue, Dec 1, 1:30 PM". */
  when: string;
  disabled?: boolean;
}

export function RowActionsMenu({ groups, when, disabled }: RowActionsMenuProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const filled = groups.filter((group) => group.length > 0);
  if (filled.length === 0) return null;

  return (
    <>
      <IconButton
        size="small"
        disabled={disabled}
        aria-label={`More for ${when}`}
        aria-haspopup="menu"
        onClick={(e) => setAnchor(e.currentTarget)}
      >
        <MoreVertIcon fontSize="small" />
      </IconButton>
      <Menu
        anchorEl={anchor}
        open={anchor !== null}
        onClose={() => setAnchor(null)}
      >
        {filled.flatMap((group, i) => [
          ...(i > 0 ? [<Divider key={`divider-${i}`} />] : []),
          ...group.map((item) => (
            <MenuItem
              key={`${i}-${item.text}`}
              onClick={() => {
                setAnchor(null);
                item.run();
              }}
              sx={item.danger ? { color: 'error.main' } : undefined}
            >
              {item.text}
            </MenuItem>
          )),
        ])}
      </Menu>
    </>
  );
}
