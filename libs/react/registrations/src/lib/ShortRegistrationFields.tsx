'use client';

/**
 * The questions of the short registration form: name, email and how many
 * people, with everything optional behind a link.
 *
 * Display only. `RegistrationCheckoutForm` holds every answer and does the
 * pricing, checking and paying, the same way for both layouts.
 */
import { useId, type ReactElement, type ReactNode } from 'react';
import {
  Box,
  Button,
  FormHelperText,
  OutlinedInput,
  type OutlinedInputProps,
} from '@mui/material';
import { fonts } from '@maple/react/theme';
import { MarketingOptIn } from './MarketingOptIn';
import { TextOptIn, type TextChoices } from './TextOptIn';
import { shortFormTokens as t } from './short-form-theme';
import { EmailTypoHint } from './EmailTypoHint';

/** One extra person's row, as far as this form shows it. */
export interface ShortExtraPerson {
  name: string;
  email: string;
  nameError?: string | null;
  emailError?: string | null;
}

interface ShortRegistrationFieldsProps {
  /** The first seat is for someone else, so the name and email say "your". */
  isGift?: boolean;
  name: string;
  nameError: string | null;
  onNameChange: (value: string) => void;
  email: string;
  emailError: string | null;
  onEmailChange: (value: string) => void;

  /** Set for a private-hours class, which books one group instead of seats. */
  group?: {
    size: number | null;
    max: number;
    error: string | null;
    onChange: (size: number | null) => void;
  };

  /** How many people, the buyer included. */
  quantity: number;
  maxQuantity: number;
  /** Open seats, to say why the count stops. */
  seatsLeft: number;
  onAddPerson: () => void;
  onRemovePerson: () => void;
  extraPeople: ShortExtraPerson[];
  onExtraPersonChange: (
    index: number,
    change: { name?: string; email?: string }
  ) => void;
  extraPeopleOpen: boolean;
  onToggleExtraPeople: () => void;

  moreOpen: boolean;
  onToggleMore: () => void;
  discountCode: string;
  onDiscountCodeChange: (value: string) => void;
  onApplyDiscount: () => void;
  /** Leaving the box prices the code too, in case Apply is never pressed. */
  onDiscountBlur: () => void;
  discountMessage: { kind: 'applied' | 'notApplied'; text: string } | null;
  marketingOptIn: boolean;
  onMarketingOptInChange: (value: boolean) => void;
  /** Whether to ask about texts at all. */
  offerTexts: boolean;
  texts: TextChoices;
  onTextsChange: (value: TextChoices) => void;
  phone: string;
  phoneError: string | null;
  onPhoneChange: (value: string) => void;
  note: string;
  noteError: string | null;
  onNoteChange: (value: string) => void;

  /** A price is being worked out. */
  pricing: boolean;
  /** The payment is being sent: nothing that sets the price may change. */
  locked: boolean;
}

export function ShortRegistrationFields(
  props: ShortRegistrationFieldsProps
): ReactElement {
  const { group } = props;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
      <Field
        label={props.isGift ? 'Your name' : 'Name'}
        value={props.name}
        onChange={(e) => props.onNameChange(e.target.value)}
        error={props.nameError}
        autoComplete="name"
        required
      />
      <Box>
        <Field
          label={props.isGift ? 'Your email' : 'Email'}
          type="email"
          inputMode="email"
          value={props.email}
          onChange={(e) => props.onEmailChange(e.target.value)}
          error={props.emailError}
          autoComplete="email"
          required
        />
        <EmailTypoHint email={props.email} onAccept={props.onEmailChange} />
      </Box>
      <MarketingOptIn
        checked={props.marketingOptIn}
        onChange={props.onMarketingOptInChange}
      />
      {props.offerTexts && (
        <TextOptIn value={props.texts} onChange={props.onTextsChange} />
      )}
      {/* Once they ask for texts the number is needed, so it leaves the
          optional section and sits under the box. */}
      {(props.texts.reminders || props.texts.review) && (
        <Field
          label="Mobile number"
          type="tel"
          inputMode="tel"
          value={props.phone}
          onChange={(e) => props.onPhoneChange(e.target.value)}
          error={props.phoneError}
          autoComplete="tel"
          required
        />
      )}

      {group ? (
        <Field
          label={`How many in your group? (up to ${group.max})`}
          type="number"
          inputMode="numeric"
          value={group.size ?? ''}
          onChange={(e) => {
            const n = parseInt(e.target.value, 10);
            group.onChange(Number.isNaN(n) ? null : n);
          }}
          error={group.error}
          inputProps={{ min: 1, max: group.max, step: 1 }}
          required
        />
      ) : (
        <People {...props} />
      )}

      <MoreDetails {...props} />
    </Box>
  );
}

/** The count, and the extra people's names and emails behind a link. */
function People({
  quantity,
  maxQuantity,
  seatsLeft,
  onAddPerson,
  onRemovePerson,
  extraPeople,
  onExtraPersonChange,
  extraPeopleOpen,
  onToggleExtraPeople,
  locked,
}: ShortRegistrationFieldsProps): ReactElement {
  const labelId = useId();
  const atMax = quantity >= maxQuantity;
  return (
    <Box>
      <Box
        role="group"
        aria-labelledby={labelId}
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          columnGap: 2,
          rowGap: 1,
        }}
      >
        <Box id={labelId} sx={labelSx}>
          How many people?
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          <StepButton
            label="One fewer person"
            onClick={onRemovePerson}
            disabled={locked || quantity <= 1}
          >
            −
          </StepButton>
          <Box
            component="output"
            aria-live="polite"
            data-testid="people-count"
            sx={{
              minWidth: 40,
              textAlign: 'center',
              fontFamily: fonts.button,
              fontSize: 20,
              fontWeight: 600,
            }}
          >
            {quantity}
          </Box>
          <StepButton
            label="One more person"
            onClick={onAddPerson}
            disabled={locked || atMax}
          >
            +
          </StepButton>
        </Box>
      </Box>

      {atMax && seatsLeft > 0 && (
        <Box sx={{ ...noteSx, mt: 1 }}>
          {seatsLeft <= maxQuantity
            ? `Only ${seatsLeft} ${seatsLeft === 1 ? 'seat' : 'seats'} left.`
            : `You can sign up ${maxQuantity} people at a time.`}
        </Box>
      )}

      {extraPeople.length > 0 && (
        <Disclosure
          label="Add their names and emails (optional)"
          open={extraPeopleOpen}
          onToggle={onToggleExtraPeople}
        >
          <Box sx={noteSx}>
            Add an email and we&apos;ll send that person a confirmation too.
          </Box>
          {extraPeople.map((person, i) => (
            <Box
              key={i}
              role="group"
              aria-label={`Person ${i + 2}`}
              sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}
            >
              <Field
                label={`Person ${i + 2} name`}
                value={person.name}
                onChange={(e) =>
                  onExtraPersonChange(i, { name: e.target.value })
                }
                error={person.nameError}
                autoComplete="off"
              />
              <Field
                label={`Person ${i + 2} email`}
                type="email"
                inputMode="email"
                value={person.email}
                onChange={(e) =>
                  onExtraPersonChange(i, { email: e.target.value })
                }
                error={person.emailError}
                autoComplete="off"
              />
            </Box>
          ))}
        </Disclosure>
      )}
    </Box>
  );
}

function MoreDetails({
  moreOpen,
  onToggleMore,
  discountCode,
  onDiscountCodeChange,
  onApplyDiscount,
  onDiscountBlur,
  discountMessage,
  texts,
  phone,
  phoneError,
  onPhoneChange,
  note,
  noteError,
  onNoteChange,
  pricing,
  locked,
}: ShortRegistrationFieldsProps): ReactElement {
  const wantsTexts = texts.reminders || texts.review;
  return (
    <Disclosure
      label={
        wantsTexts
          ? 'Add a discount code or note'
          : 'Add a discount code, phone or note'
      }
      open={moreOpen}
      onToggle={onToggleMore}
    >
      <Box>
        <Field
          label="Discount code"
          value={discountCode}
          onChange={(e) => onDiscountCodeChange(e.target.value)}
          onBlur={onDiscountBlur}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onApplyDiscount();
          }}
          autoComplete="off"
          disabled={locked}
          inputProps={{ autoCapitalize: 'characters', spellCheck: false }}
          beside={
            <Button
              variant="outlined"
              onClick={onApplyDiscount}
              disabled={locked || pricing || !discountCode.trim()}
              sx={{ px: 2.5, flexShrink: 0 }}
            >
              Apply
            </Button>
          }
        />
        {discountMessage && (
          <Box
            role="status"
            sx={{
              ...noteSx,
              mt: 1,
              color:
                discountMessage.kind === 'applied' ? t.sage : 'error.main',
            }}
          >
            {discountMessage.text}
          </Box>
        )}
      </Box>
      {!wantsTexts && (
        <Field
          label="Phone (optional)"
          type="tel"
          inputMode="tel"
          value={phone}
          onChange={(e) => onPhoneChange(e.target.value)}
          error={phoneError}
          autoComplete="tel"
        />
      )}
      <Field
        label="Note (optional)"
        value={note}
        onChange={(e) => onNoteChange(e.target.value)}
        error={noteError}
        multiline
        minRows={2}
        placeholder="Allergies, access needs, anything else"
      />
    </Disclosure>
  );
}

/** A link that opens what is under it. */
function Disclosure({
  label,
  open,
  onToggle,
  children,
}: {
  label: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}): ReactElement {
  const id = useId();
  return (
    <Box>
      <Box
        component="button"
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={onToggle}
        sx={{
          display: 'inline-flex',
          alignItems: 'center',
          minHeight: t.tapTarget,
          p: 0,
          border: 0,
          background: 'none',
          color: t.sage,
          fontFamily: fonts.button,
          fontSize: 16,
          fontWeight: 600,
          lineHeight: 1.35,
          textAlign: 'left',
          textDecoration: 'underline',
          textUnderlineOffset: '3px',
          cursor: 'pointer',
          '&:focus-visible': focusRing,
        }}
      >
        {label}
      </Box>
      {open && (
        <Box
          id={id}
          sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, pt: 1 }}
        >
          {children}
        </Box>
      )}
    </Box>
  );
}

/** A label above its box; text underneath only when something is wrong. */
function Field({
  label,
  error,
  beside,
  ...input
}: Omit<OutlinedInputProps, 'error' | 'label' | 'id'> & {
  label: string;
  error?: string | null;
  /** Sits on the same line as the box, e.g. an Apply button. */
  beside?: ReactNode;
}): ReactElement {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <Box>
      <Box
        component="label"
        htmlFor={id}
        sx={{ ...labelSx, display: 'block', mb: 0.75 }}
      >
        {label}
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <OutlinedInput
          {...input}
          id={id}
          error={!!error}
          fullWidth
          aria-describedby={error ? errorId : undefined}
          sx={{
            // 16px or more, or an iPhone zooms the page when it is tapped.
            fontSize: 17,
            minHeight: 52,
          }}
        />
        {beside}
      </Box>
      {error && (
        <FormHelperText id={errorId} error sx={{ mx: 0, fontSize: 15 }}>
          {error}
        </FormHelperText>
      )}
    </Box>
  );
}

function StepButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled: boolean;
  children: ReactNode;
}): ReactElement {
  return (
    <Box
      component="button"
      type="button"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      sx={{
        width: 48,
        height: 48,
        p: 0,
        borderRadius: '50%',
        border: `1.5px solid ${t.fieldBorder}`,
        backgroundColor: 'background.paper',
        color: t.sage,
        fontFamily: fonts.button,
        fontSize: 24,
        lineHeight: 1,
        cursor: 'pointer',
        // Quick taps count people; they should not zoom the page.
        touchAction: 'manipulation',
        '&:disabled': { opacity: 0.4, cursor: 'not-allowed' },
        '&:focus-visible': focusRing,
      }}
    >
      {children}
    </Box>
  );
}

const labelSx = {
  fontFamily: fonts.button,
  fontSize: 16,
  fontWeight: 600,
  color: 'text.primary',
} as const;

const noteSx = {
  fontFamily: fonts.body,
  fontSize: 15,
  lineHeight: 1.45,
  color: 'text.secondary',
} as const;

const focusRing = {
  outline: `3px solid ${t.sage}`,
  outlineOffset: 2,
} as const;
