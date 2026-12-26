import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SquareError } from 'square';
import {
  GENERIC_PAYMENT_ERROR_MESSAGE,
  getPaymentErrorMessage,
  isPaymentOutcomeUnknown,
  paymentFailureKind,
  PaymentError,
  PaymentsService,
} from './payments.service';

describe('getPaymentErrorMessage', () => {
  it('should return user-friendly message for CARD_DECLINED', () => {
    const errors = [{ code: 'CARD_DECLINED', detail: 'Card declined' }];
    expect(getPaymentErrorMessage(errors)).toBe(
      'Your card was declined. Please try a different card.'
    );
  });

  it('should return user-friendly message for CVV_FAILURE', () => {
    const errors = [{ code: 'CVV_FAILURE', detail: 'CVV check failed' }];
    expect(getPaymentErrorMessage(errors)).toBe(
      'The CVV number is incorrect. Please check your card details and try again.'
    );
  });

  it('should return user-friendly message for INSUFFICIENT_FUNDS', () => {
    const errors = [
      { code: 'INSUFFICIENT_FUNDS', detail: 'Insufficient funds' },
    ];
    expect(getPaymentErrorMessage(errors)).toBe(
      'Insufficient funds. Please try a different payment method.'
    );
  });

  it('should return user-friendly message for INVALID_EXPIRATION', () => {
    const errors = [{ code: 'INVALID_EXPIRATION' }];
    expect(getPaymentErrorMessage(errors)).toBe(
      'The card expiration date is invalid. Please check your card details.'
    );
  });

  it('should return user-friendly message for ADDRESS_VERIFICATION_FAILURE', () => {
    const errors = [{ code: 'ADDRESS_VERIFICATION_FAILURE' }];
    expect(getPaymentErrorMessage(errors)).toBe(
      "The ZIP code doesn't match the one your bank has for this card. Please check the ZIP code and try again."
    );
  });

  it('should return user-friendly message for CARD_EXPIRED', () => {
    const errors = [{ code: 'CARD_EXPIRED' }];
    expect(getPaymentErrorMessage(errors)).toBe(
      'Your card has expired. Please use a different card.'
    );
  });

  it('should return user-friendly message for CARD_TOKEN_EXPIRED', () => {
    const errors = [{ code: 'CARD_TOKEN_EXPIRED' }];
    expect(getPaymentErrorMessage(errors)).toBe(
      'Your payment session has expired. Please refresh the page and try again.'
    );
  });

  it("never shows Square's own detail for a code we have no wording for", () => {
    const errors = [
      {
        code: 'SOME_UNKNOWN_CODE',
        detail: "Authorization error: 'SOME_UNKNOWN_CODE'",
      },
    ];
    expect(getPaymentErrorMessage(errors)).toBe(GENERIC_PAYMENT_ERROR_MESSAGE);
  });

  it.each([
    ['TRANSACTION_LIMIT', /over a limit on your card/],
    ['PAN_FAILURE', /card number is invalid/],
    ['CARD_DECLINED_VERIFICATION_REQUIRED', /call the number on the back/],
    ['CARD_DECLINED_CALL_ISSUER', /call the number on the back/],
    ['INVALID_POSTAL_CODE', /ZIP code/],
    ['BAD_EXPIRATION', /expiration date/],
    ['TEMPORARY_ERROR', /try again in a minute/],
  ])('has plain wording for %s', (code, wording) => {
    expect(getPaymentErrorMessage([{ code, detail: 'raw' }])).toMatch(wording);
  });

  it('should check all errors in array for known codes', () => {
    const errors = [
      { code: 'SOME_OTHER_ERROR' },
      { code: 'CARD_DECLINED' },
    ];
    expect(getPaymentErrorMessage(errors)).toBe(
      'Your card was declined. Please try a different card.'
    );
  });
});

describe('PaymentError', () => {
  it('should store user message and square error code', () => {
    const error = new PaymentError('Your card was declined.', 'CARD_DECLINED');
    expect(error.message).toBe('Your card was declined.');
    expect(error.userMessage).toBe('Your card was declined.');
    expect(error.squareErrorCode).toBe('CARD_DECLINED');
    expect(error.name).toBe('PaymentError');
  });

  it('should be an instance of Error', () => {
    const error = new PaymentError('Test message');
    expect(error).toBeInstanceOf(Error);
  });

  it('works without squareErrorCode', () => {
    const error = new PaymentError('Something failed');
    expect(error.squareErrorCode).toBeUndefined();
  });
});

// ── PaymentsService tests ───────────────────────────────────────────────

function createMockClient() {
  return {
    payments: {
      create: vi.fn(),
      get: vi.fn(),
      cancel: vi.fn(),
      cancelByIdempotencyKey: vi.fn(),
    },
    refunds: {
      refundPayment: vi.fn(),
    },
  };
}

describe('isPaymentOutcomeUnknown', () => {
  it('is false for a decline, which is an answer', () => {
    expect(
      isPaymentOutcomeUnknown(new PaymentError('declined', 'CARD_DECLINED'))
    ).toBe(false);
    expect(
      isPaymentOutcomeUnknown(new PaymentError('cvv', 'CVV_FAILURE'))
    ).toBe(false);
  });

  it('is true when Square gave no code (a timeout or dropped connection)', () => {
    expect(isPaymentOutcomeUnknown(new PaymentError('generic'))).toBe(true);
    expect(isPaymentOutcomeUnknown(new Error('socket hang up'))).toBe(true);
  });

  it.each(['INTERNAL_SERVER_ERROR', 'SERVICE_UNAVAILABLE', 'GATEWAY_TIMEOUT'])(
    'is true for a Square server error (%s)',
    (code) => {
      expect(isPaymentOutcomeUnknown(new PaymentError('generic', code))).toBe(
        true
      );
    }
  );
});

describe('PaymentsService', () => {
  let mockClient: ReturnType<typeof createMockClient>;
  let service: PaymentsService;

  const basePaymentInput = {
    sourceId: 'cnon:card-nonce-123',
    amountCents: 4500,
    idempotencyKey: 'idem-key-001',
    locationId: 'loc-001',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockClient = createMockClient();
    // oxlint-disable-next-line typescript/no-explicit-any
    service = new PaymentsService(mockClient as any);
  });

  describe('createPayment for a gift card (#301)', () => {
    it('authorizes only, accepts a partial amount and reports what was approved', async () => {
      mockClient.payments.create.mockResolvedValue({
        payment: {
          id: 'gc-pay',
          status: 'APPROVED',
          amountMoney: { amount: BigInt(2000), currency: 'USD' },
          totalMoney: { amount: BigInt(2000), currency: 'USD' },
        },
      });

      const result = await service.createPayment({
        ...basePaymentInput,
        sourceId: 'gftok:token',
        autocomplete: false,
        acceptPartialAuthorization: true,
        orderId: 'order-1',
      });

      expect(result.amountCents).toBe(2000);
      expect(result.status).toBe('APPROVED');
      expect(mockClient.payments.create).toHaveBeenCalledWith(
        expect.objectContaining({
          sourceId: 'gftok:token',
          autocomplete: false,
          acceptPartialAuthorization: true,
          orderId: 'order-1',
        })
      );
    });

    it('leaves partial authorization off the request unless asked', async () => {
      mockClient.payments.create.mockResolvedValue({
        payment: { id: 'p', status: 'APPROVED', totalMoney: { amount: BigInt(1) } },
      });
      await service.createPayment({ ...basePaymentInput, autocomplete: false });
      const request = mockClient.payments.create.mock.calls[0][0];
      expect(request.autocomplete).toBe(false);
      expect('acceptPartialAuthorization' in request).toBe(false);
    });
  });

  describe('cancelPayment', () => {
    it('voids the payment', async () => {
      mockClient.payments.cancel.mockResolvedValue({ payment: { id: 'p-1' } });
      await service.cancelPayment('p-1');
      expect(mockClient.payments.cancel).toHaveBeenCalledWith({ paymentId: 'p-1' });
    });

    it('throws when Square reports errors', async () => {
      mockClient.payments.cancel.mockResolvedValue({
        errors: [{ code: 'BAD_REQUEST', detail: 'already completed' }],
      });
      await expect(service.cancelPayment('p-1')).rejects.toThrow(
        'already completed'
      );
    });
  });

  describe('cancelPaymentByIdempotencyKey', () => {
    it('voids by the key that created the payment', async () => {
      mockClient.payments.cancelByIdempotencyKey.mockResolvedValue({});
      await service.cancelPaymentByIdempotencyKey('reg-gc-1');
      expect(mockClient.payments.cancelByIdempotencyKey).toHaveBeenCalledWith({
        idempotencyKey: 'reg-gc-1',
      });
    });

    it('throws when Square reports errors', async () => {
      mockClient.payments.cancelByIdempotencyKey.mockResolvedValue({
        errors: [{ code: 'NOT_FOUND' }],
      });
      await expect(
        service.cancelPaymentByIdempotencyKey('k')
      ).rejects.toThrow('NOT_FOUND');
    });
  });

  describe('createPayment', () => {
    it('creates a payment and returns the result', async () => {
      mockClient.payments.create.mockResolvedValue({
        payment: {
          id: 'pay-001',
          status: 'COMPLETED',
          receiptUrl: 'https://squareup.com/receipt/123',
          totalMoney: { amount: BigInt(4500), currency: 'USD' },
        },
      });

      const result = await service.createPayment(basePaymentInput);

      expect(result).toEqual({
        paymentId: 'pay-001',
        status: 'COMPLETED',
        receiptUrl: 'https://squareup.com/receipt/123',
        totalCents: 4500,
        amountCents: 4500,
      });

      expect(mockClient.payments.create).toHaveBeenCalledWith({
        sourceId: 'cnon:card-nonce-123',
        idempotencyKey: 'idem-key-001',
        amountMoney: { amount: BigInt(4500), currency: 'USD' },
        locationId: 'loc-001',
        autocomplete: true,
        buyerEmailAddress: undefined,
        note: undefined,
        referenceId: undefined,
        orderId: undefined,
      });
    });

    it('passes optional fields through to Square API', async () => {
      mockClient.payments.create.mockResolvedValue({
        payment: {
          id: 'pay-002',
          status: 'COMPLETED',
          totalMoney: { amount: BigInt(4500) },
        },
      });

      await service.createPayment({
        ...basePaymentInput,
        buyerEmailAddress: 'test@example.com',
        note: 'Pottery class registration',
        referenceId: 'reg-abc',
        orderId: 'order-xyz',
      });

      expect(mockClient.payments.create).toHaveBeenCalledWith(
        expect.objectContaining({
          buyerEmailAddress: 'test@example.com',
          note: 'Pottery class registration',
          referenceId: 'reg-abc',
          orderId: 'order-xyz',
        })
      );
    });

    it('throws PaymentError when Square SDK throws SquareError', async () => {
      const squareError = new SquareError({ message: 'Card declined' });
      Object.defineProperty(squareError, 'errors', {
        value: [{ code: 'CARD_DECLINED', detail: 'Card was declined' }],
        writable: true,
      });

      mockClient.payments.create.mockRejectedValue(squareError);

      try {
        await service.createPayment(basePaymentInput);
        expect.fail('Should have thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(PaymentError);
        expect((error as PaymentError).userMessage).toBe(
          'Your card was declined. Please try a different card.'
        );
        expect((error as PaymentError).squareErrorCode).toBe('CARD_DECLINED');
      }
    });

    it('throws PaymentError when Square SDK throws SquareError without errors array', async () => {
      const squareError = new SquareError({ message: 'Server error' });

      mockClient.payments.create.mockRejectedValue(squareError);

      try {
        await service.createPayment(basePaymentInput);
        expect.fail('Should have thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(PaymentError);
        // The raw HTTP message is for logs, not the family.
        expect((error as PaymentError).userMessage).toBe(
          GENERIC_PAYMENT_ERROR_MESSAGE
        );
        expect((error as PaymentError).squareDetail).toBe('Server error');
      }
    });

    it('throws PaymentError when generic Error is thrown', async () => {
      mockClient.payments.create.mockRejectedValue(
        new Error('Network timeout')
      );

      try {
        await service.createPayment(basePaymentInput);
        expect.fail('Should have thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(PaymentError);
        expect((error as PaymentError).userMessage).toBe(
          GENERIC_PAYMENT_ERROR_MESSAGE
        );
        expect((error as PaymentError).squareDetail).toBe('Network timeout');
        expect((error as PaymentError).squareErrorCode).toBeUndefined();
      }
    });

    it('throws PaymentError when non-Error value is thrown', async () => {
      mockClient.payments.create.mockRejectedValue('string error');

      try {
        await service.createPayment(basePaymentInput);
        expect.fail('Should have thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(PaymentError);
        expect((error as PaymentError).userMessage).toBe(
          GENERIC_PAYMENT_ERROR_MESSAGE
        );
      }
    });

    it('throws PaymentError when response contains errors', async () => {
      mockClient.payments.create.mockResolvedValue({
        errors: [
          { code: 'INSUFFICIENT_FUNDS', detail: 'Not enough money' },
        ],
        payment: { id: 'pay-fail' },
      });

      try {
        await service.createPayment(basePaymentInput);
        expect.fail('Should have thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(PaymentError);
        expect((error as PaymentError).userMessage).toBe(
          'Insufficient funds. Please try a different payment method.'
        );
        expect((error as PaymentError).squareErrorCode).toBe(
          'INSUFFICIENT_FUNDS'
        );
      }
    });

    it('throws PaymentError when response has no payment object', async () => {
      mockClient.payments.create.mockResolvedValue({});

      try {
        await service.createPayment(basePaymentInput);
        expect.fail('Should have thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(PaymentError);
        expect((error as PaymentError).userMessage).toBe(
          GENERIC_PAYMENT_ERROR_MESSAGE
        );
      }
    });

    it('handles missing receiptUrl gracefully', async () => {
      mockClient.payments.create.mockResolvedValue({
        payment: {
          id: 'pay-no-receipt',
          status: 'APPROVED',
          totalMoney: { amount: BigInt(2500) },
        },
      });

      const result = await service.createPayment(basePaymentInput);
      expect(result.receiptUrl).toBeUndefined();
      expect(result.status).toBe('APPROVED');
    });

    it('handles missing totalMoney gracefully', async () => {
      mockClient.payments.create.mockResolvedValue({
        payment: {
          id: 'pay-no-money',
          status: 'COMPLETED',
        },
      });

      const result = await service.createPayment(basePaymentInput);
      expect(result.totalCents).toBe(0);
    });

    it('handles missing status gracefully', async () => {
      mockClient.payments.create.mockResolvedValue({
        payment: {
          id: 'pay-no-status',
          totalMoney: { amount: BigInt(4500) },
        },
      });

      const result = await service.createPayment(basePaymentInput);
      expect(result.status).toBe('UNKNOWN');
    });
  });

  describe('refundPayment', () => {
    const baseRefundInput = {
      paymentId: 'pay-001',
      amountCents: 4500,
      idempotencyKey: 'refund-idem-001',
    };

    it('creates a refund and returns the result', async () => {
      mockClient.refunds.refundPayment.mockResolvedValue({
        refund: {
          id: 'refund-001',
          status: 'PENDING',
          amountMoney: { amount: BigInt(4500), currency: 'USD' },
        },
      });

      const result = await service.refundPayment(baseRefundInput);

      expect(result).toEqual({
        refundId: 'refund-001',
        status: 'PENDING',
        amountCents: 4500,
      });

      expect(mockClient.refunds.refundPayment).toHaveBeenCalledWith({
        paymentId: 'pay-001',
        idempotencyKey: 'refund-idem-001',
        amountMoney: { amount: BigInt(4500), currency: 'USD' },
        reason: undefined,
      });
    });

    it('passes reason through to Square API', async () => {
      mockClient.refunds.refundPayment.mockResolvedValue({
        refund: {
          id: 'refund-002',
          status: 'COMPLETED',
          amountMoney: { amount: BigInt(2000) },
        },
      });

      await service.refundPayment({
        ...baseRefundInput,
        reason: 'Customer requested cancellation',
      });

      expect(mockClient.refunds.refundPayment).toHaveBeenCalledWith(
        expect.objectContaining({
          reason: 'Customer requested cancellation',
        })
      );
    });

    it('throws when response contains errors', async () => {
      mockClient.refunds.refundPayment.mockResolvedValue({
        errors: [
          { code: 'REFUND_ALREADY_PENDING', detail: 'Already pending' },
        ],
      });

      await expect(
        service.refundPayment(baseRefundInput)
      ).rejects.toThrow('Square refund error: Already pending');
    });

    it('falls back to code when error has no detail', async () => {
      mockClient.refunds.refundPayment.mockResolvedValue({
        errors: [{ code: 'SOME_CODE' }],
      });

      await expect(
        service.refundPayment(baseRefundInput)
      ).rejects.toThrow('Square refund error: SOME_CODE');
    });

    it('shows Unknown error when error has neither detail nor code', async () => {
      mockClient.refunds.refundPayment.mockResolvedValue({
        errors: [{}],
      });

      await expect(
        service.refundPayment(baseRefundInput)
      ).rejects.toThrow('Square refund error: Unknown error');
    });

    it('throws when response has no refund object', async () => {
      mockClient.refunds.refundPayment.mockResolvedValue({});

      await expect(
        service.refundPayment(baseRefundInput)
      ).rejects.toThrow('Square refund failed: no refund in response');
    });

    it('handles missing amountMoney gracefully', async () => {
      mockClient.refunds.refundPayment.mockResolvedValue({
        refund: {
          id: 'refund-003',
          status: 'COMPLETED',
        },
      });

      const result = await service.refundPayment(baseRefundInput);
      expect(result.amountCents).toBe(0);
    });

    it('handles missing status gracefully', async () => {
      mockClient.refunds.refundPayment.mockResolvedValue({
        refund: {
          id: 'refund-004',
          amountMoney: { amount: BigInt(4500) },
        },
      });

      const result = await service.refundPayment(baseRefundInput);
      expect(result.status).toBe('UNKNOWN');
    });
  });

  describe('getPayment', () => {
    it('returns payment details', async () => {
      mockClient.payments.get.mockResolvedValue({
        payment: {
          id: 'pay-001',
          status: 'COMPLETED',
          totalMoney: { amount: BigInt(4500), currency: 'USD' },
          refundedMoney: { amount: BigInt(0), currency: 'USD' },
          receiptUrl: 'https://squareup.com/receipt/123',
          createdAt: '2026-05-15T14:00:00Z',
        },
      });

      const result = await service.getPayment('pay-001');

      expect(result).toEqual({
        paymentId: 'pay-001',
        status: 'COMPLETED',
        amountCents: 4500,
        refundedCents: 0,
        receiptUrl: 'https://squareup.com/receipt/123',
        createdAt: '2026-05-15T14:00:00Z',
        orderId: undefined,
        customerId: undefined,
      });

      expect(mockClient.payments.get).toHaveBeenCalledWith({
        paymentId: 'pay-001',
      });
    });

    it('surfaces orderId, customerId and status for POS sale processing', async () => {
      mockClient.payments.get.mockResolvedValue({
        payment: {
          id: 'pay-pos',
          status: 'COMPLETED',
          orderId: 'order-99',
          customerId: 'cust-42',
          totalMoney: { amount: BigInt(4770) },
          refundedMoney: { amount: BigInt(0) },
          receiptUrl: 'https://squareup.com/receipt/pos',
          createdAt: '2026-07-11T10:00:00Z',
        },
      });

      const result = await service.getPayment('pay-pos');

      expect(result.orderId).toBe('order-99');
      expect(result.customerId).toBe('cust-42');
      expect(result.status).toBe('COMPLETED');
    });

    it('reads a payment made with a Square gift card (no card details)', async () => {
      mockClient.payments.get.mockResolvedValue({
        payment: {
          id: 'pay-gc',
          status: 'COMPLETED',
          sourceType: 'SQUARE_GIFT_CARD',
          orderId: 'order-gc',
          totalMoney: { amount: BigInt(4500) },
          refundedMoney: { amount: BigInt(0) },
          createdAt: '2026-11-07T10:00:00Z',
        },
      });

      const result = await service.getPayment('pay-gc');

      expect(result).toEqual(
        expect.objectContaining({
          paymentId: 'pay-gc',
          status: 'COMPLETED',
          amountCents: 4500,
          orderId: 'order-gc',
        })
      );
    });

    it('throws when response contains errors', async () => {
      mockClient.payments.get.mockResolvedValue({
        errors: [{ detail: 'Payment not found', code: 'NOT_FOUND' }],
      });

      await expect(service.getPayment('pay-nonexistent')).rejects.toThrow(
        'Square get payment error: Payment not found'
      );
    });

    it('falls back to code when error has no detail', async () => {
      mockClient.payments.get.mockResolvedValue({
        errors: [{ code: 'NOT_FOUND' }],
      });

      await expect(service.getPayment('pay-nonexistent')).rejects.toThrow(
        'Square get payment error: NOT_FOUND'
      );
    });

    it('throws when payment is not in response', async () => {
      mockClient.payments.get.mockResolvedValue({});

      await expect(service.getPayment('pay-missing')).rejects.toThrow(
        'Square payment not found: pay-missing'
      );
    });

    it('handles missing refundedMoney gracefully', async () => {
      mockClient.payments.get.mockResolvedValue({
        payment: {
          id: 'pay-002',
          status: 'COMPLETED',
          totalMoney: { amount: BigInt(2500) },
          createdAt: '2026-05-15T14:00:00Z',
        },
      });

      const result = await service.getPayment('pay-002');
      expect(result.refundedCents).toBe(0);
      expect(result.receiptUrl).toBeUndefined();
    });

    it('handles missing totalMoney gracefully', async () => {
      mockClient.payments.get.mockResolvedValue({
        payment: {
          id: 'pay-003',
          status: 'COMPLETED',
          createdAt: '2026-01-01T00:00:00Z',
        },
      });

      const result = await service.getPayment('pay-003');
      expect(result.amountCents).toBe(0);
    });

    it('defaults createdAt when not provided', async () => {
      mockClient.payments.get.mockResolvedValue({
        payment: {
          id: 'pay-004',
          status: 'COMPLETED',
          totalMoney: { amount: BigInt(1000) },
        },
      });

      const result = await service.getPayment('pay-004');
      expect(result.createdAt).toBeDefined();
      expect(new Date(result.createdAt).getTime()).not.toBeNaN();
    });

    it('handles missing status gracefully', async () => {
      mockClient.payments.get.mockResolvedValue({
        payment: {
          id: 'pay-005',
          totalMoney: { amount: BigInt(1000) },
          createdAt: '2026-01-01T00:00:00Z',
        },
      });

      const result = await service.getPayment('pay-005');
      expect(result.status).toBe('UNKNOWN');
    });
  });
});

describe('paymentFailureKind', () => {
  it.each([
    ['CARD_DECLINED', 'declined'],
    ['INSUFFICIENT_FUNDS', 'declined'],
    ['CARD_EXPIRED', 'declined'],
    ['VALUE_TOO_LONG', 'rejected'],
    ['RATE_LIMITED', 'rejected'],
    ['GATEWAY_TIMEOUT', 'unknown'],
    ['TEMPORARY_ERROR', 'unknown'],
    // About an earlier request, which may have taken the money.
    ['IDEMPOTENCY_KEY_REUSED', 'unknown'],
  ])('%s is %s', (code, kind) => {
    expect(paymentFailureKind(new PaymentError('message', code))).toBe(kind);
  });

  it('no answer at all is unknown, never a decline', () => {
    expect(paymentFailureKind(new Error('socket hang up'))).toBe('unknown');
    expect(paymentFailureKind(new PaymentError('message'))).toBe('unknown');
  });
});
