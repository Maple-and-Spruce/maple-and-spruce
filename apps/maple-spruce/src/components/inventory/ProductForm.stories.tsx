import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import { fn, expect, userEvent, within, waitFor } from 'storybook/test';
import { Button, Box, Typography } from '@mui/material';
import { ProductForm } from './ProductForm';
import type { Product, CreateProductInput } from '@maple/ts/domain';
import {
  mockProduct,
  mockProductNoImage,
  mockProductMultiVariant,
  mockProductDraftReadyToSell,
  mockArtists,
  mockCategories,
} from '@maple/react/storybook-fixtures';

// ============================================================
// WRAPPER COMPONENT FOR STATEFUL TESTS
// This simulates real app usage where dialog opens/closes dynamically
// ============================================================

interface EditFlowWrapperProps {
  products: Product[];
  onSubmit: (data: CreateProductInput) => Promise<void>;
}

/**
 * Wrapper that simulates the real app flow:
 * 1. Shows a list of products with "Edit" buttons
 * 2. Clicking "Edit" opens the dialog with that product's data
 * 3. Allows testing the full closed → open → populated transition
 */
function EditFlowWrapper({ products, onSubmit }: EditFlowWrapperProps) {
  const [open, setOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | undefined>();

  const handleEdit = (product: Product) => {
    setEditingProduct(product);
    setOpen(true);
  };

  const handleClose = () => {
    setOpen(false);
    setEditingProduct(undefined);
  };

  return (
    <Box sx={{ p: 2, minWidth: 400 }}>
      <Typography variant="h6" sx={{ mb: 2 }}>
        Products
      </Typography>
      {products.map((product) => (
        <Box
          key={product.id}
          sx={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            p: 1,
            mb: 1,
            border: '1px solid #ddd',
            borderRadius: 1,
          }}
        >
          <Typography data-testid={`product-name-${product.id}`}>
            {product.squareCache.name}
          </Typography>
          <Button
            size="small"
            variant="outlined"
            onClick={() => handleEdit(product)}
            data-testid={`edit-btn-${product.id}`}
          >
            Edit
          </Button>
        </Box>
      ))}

      <ProductForm
        open={open}
        onClose={handleClose}
        onSubmit={onSubmit}
        product={editingProduct}
        artists={mockArtists}
        categories={mockCategories}
      />
    </Box>
  );
}

const meta = {
  component: ProductForm,
  title: 'Inventory/ProductForm',
  parameters: {
    layout: 'centered',
    // Disable a11y for these tests to focus on interaction testing
    a11y: { disable: true },
  },
  args: {
    onClose: fn(),
    onSubmit: fn(),
    artists: mockArtists,
    categories: mockCategories,
  },
} satisfies Meta<typeof ProductForm>;

/**
 * Helper to get the dialog content which renders in a portal (document.body)
 */
const getDialogCanvas = () => within(document.body);

/**
 * Helper to wait for dialog to be fully rendered with form content
 */
const waitForDialog = async () => {
  const canvas = getDialogCanvas();
  await waitFor(() => {
    // Wait for both dialog and form content to be present
    expect(canvas.getByRole('dialog')).toBeInTheDocument();
    expect(canvas.getByLabelText(/product name/i)).toBeInTheDocument();
  });
  return canvas;
};

export default meta;
type Story = StoryObj<typeof ProductForm>;

// ============================================================
// VISUAL STORIES
// ============================================================

/**
 * Dialog is closed (not visible)
 */
export const Closed: Story = {
  args: {
    open: false,
    isSubmitting: false,
  },
};

/**
 * Create new product - empty form
 */
export const CreateNew: Story = {
  args: {
    open: true,
    isSubmitting: false,
  },
};

/**
 * Edit existing product - form pre-filled
 */
export const EditExisting: Story = {
  args: {
    open: true,
    product: mockProduct,
    isSubmitting: false,
  },
};

/**
 * Form is submitting - buttons disabled
 */
export const Submitting: Story = {
  args: {
    open: true,
    product: mockProduct,
    isSubmitting: true,
  },
};

/**
 * Edit a product that has multiple variants — shows the variants table
 * instead of the single price/qty pair.
 */
export const EditMultiVariant: Story = {
  args: {
    open: true,
    product: mockProductMultiVariant,
    isSubmitting: false,
  },
};

/**
 * Test: Switching from single → multi variant mode reveals the variants
 * table and seeds the first row with the existing price/qty.
 */
export const SwitchToMultiVariant: Story = {
  args: {
    open: true,
    isSubmitting: false,
  },
  play: async () => {
    const canvas = await waitForDialog();

    // Single mode: simple Price + Quantity inputs are visible.
    expect(canvas.getByLabelText(/price/i)).toBeInTheDocument();
    expect(canvas.getByLabelText(/quantity/i)).toBeInTheDocument();

    const switchButton = canvas.getByRole('button', {
      name: /multiple variants/i,
    });
    await userEvent.click(switchButton);

    // Multi mode: variant property + at least 2 per-row Label inputs appear.
    await waitFor(() => {
      expect(canvas.getByLabelText(/variant property/i)).toBeInTheDocument();
      expect(canvas.getAllByLabelText(/^label/i).length).toBeGreaterThanOrEqual(
        2
      );
    });
  },
};

// ============================================================
// INTERACTION TESTS (play functions)
// ============================================================

/**
 * Test: Shows validation errors when submitting empty form
 *
 * This test verifies the signals-based validation:
 * 1. Initially no errors shown
 * 2. Click Add button
 * 3. Validation errors appear for required fields
 */
export const ValidationErrorsOnEmptySubmit: Story = {
  args: {
    open: true,
    isSubmitting: false,
  },
  play: async ({ args }) => {
    const canvas = await waitForDialog();

    // Initially, no error messages should be visible
    // (errors only show after first submit attempt)
    const nameInput = canvas.getByLabelText(/product name/i);
    expect(nameInput).not.toHaveAttribute('aria-invalid', 'true');

    // Click the Add button to trigger validation
    const addButton = canvas.getByRole('button', { name: /add/i });
    await userEvent.click(addButton);

    // Now validation errors should appear
    // Name field should show error
    await expect(nameInput).toHaveAttribute('aria-invalid', 'true');

    // onSubmit should NOT have been called (form is invalid)
    await expect(args.onSubmit).not.toHaveBeenCalled();
  },
};

/**
 * Test: Errors clear as user types
 *
 * Demonstrates the key benefit of signals-based validation:
 * errors update automatically as the user types.
 */
export const ErrorsClearOnInput: Story = {
  args: {
    open: true,
    isSubmitting: false,
  },
  play: async () => {
    const canvas = await waitForDialog();

    // Trigger validation by clicking Add
    const addButton = canvas.getByRole('button', { name: /add/i });
    await userEvent.click(addButton);

    // Name field should have error
    const nameInput = canvas.getByLabelText(/product name/i);
    await expect(nameInput).toHaveAttribute('aria-invalid', 'true');

    // Type a valid name
    await userEvent.type(nameInput, 'Handmade Pottery Bowl');

    // Error should be cleared automatically (no manual clearing needed!)
    await expect(nameInput).not.toHaveAttribute('aria-invalid', 'true');
  },
};

/**
 * Test: Fill form and submit successfully
 *
 * Complete flow: fill all required fields, submit, verify callback.
 */
export const FillAndSubmit: Story = {
  args: {
    open: true,
    isSubmitting: false,
    onSubmit: fn().mockResolvedValue(undefined),
  },
  play: async ({ args }) => {
    const canvas = await waitForDialog();

    // Fill in product name
    const nameInput = canvas.getByLabelText(/product name/i);
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, 'Handmade Pottery Bowl');

    // Select an artist from dropdown
    // MUI Select renders as a combobox - find it by looking for comboboxes then selecting the first one
    // which should be the Artist select (appears before Category select in the form)
    const comboboxes = canvas.getAllByRole('combobox');
    const artistCombobox = comboboxes[0]; // First combobox is the Artist select
    await userEvent.click(artistCombobox);
    // Select first active artist option from the dropdown
    const artistOption = await canvas.findByRole('option', {
      name: /sarah johnson/i,
    });
    await userEvent.click(artistOption);

    // Fill in price
    const priceInput = canvas.getByLabelText(/price/i);
    await userEvent.clear(priceInput);
    await userEvent.type(priceInput, '45.00');

    // Fill in quantity
    const quantityInput = canvas.getByLabelText(/quantity/i);
    await userEvent.clear(quantityInput);
    await userEvent.type(quantityInput, '5');

    // Submit the form
    const addButton = canvas.getByRole('button', { name: /add/i });
    await userEvent.click(addButton);

    // Verify onSubmit was called
    await expect(args.onSubmit).toHaveBeenCalledTimes(1);

    // Verify the submitted data structure
    const submittedData = (args.onSubmit as ReturnType<typeof fn>).mock
      .calls[0][0];
    await expect(submittedData).toMatchObject({
      name: 'Handmade Pottery Bowl',
      artistId: expect.any(String),
      priceCents: 4500, // $45.00 converted to cents
      quantity: 5,
      status: 'active',
    });
  },
};

/**
 * Test: Cancel button closes dialog
 */
export const CancelClosesDialog: Story = {
  args: {
    open: true,
    isSubmitting: false,
  },
  play: async ({ args }) => {
    const canvas = await waitForDialog();

    // Click cancel
    const cancelButton = canvas.getByRole('button', { name: /cancel/i });
    await userEvent.click(cancelButton);

    // Verify onClose was called
    await expect(args.onClose).toHaveBeenCalledTimes(1);
  },
};

/**
 * Test: Edit mode pre-fills form with product data
 */
export const EditModePreFillsData: Story = {
  args: {
    open: true,
    product: mockProduct,
    isSubmitting: false,
  },
  play: async () => {
    const canvas = await waitForDialog();

    // Verify form is pre-filled with product data
    const nameInput = canvas.getByLabelText(
      /product name/i
    ) as HTMLInputElement;
    await expect(nameInput.value).toBe(mockProduct.squareCache.name);

    // Verify price is converted from cents to dollars
    const priceInput = canvas.getByLabelText(/price/i) as HTMLInputElement;
    const expectedPrice = ((mockProduct.squareCache.priceCents ?? 0) / 100).toString();
    await expect(priceInput.value).toBe(expectedPrice);

    // Verify quantity
    const quantityInput = canvas.getByLabelText(
      /quantity/i
    ) as HTMLInputElement;
    await expect(quantityInput.value).toBe(
      (mockProduct.squareCache.quantity ?? 0).toString()
    );

    // Button should say "Update" not "Add"
    const updateButton = canvas.getByRole('button', { name: /update/i });
    await expect(updateButton).toBeInTheDocument();
  },
};

/**
 * Test: Commission rate field accepts percentage input
 */
export const CommissionRateInput: Story = {
  args: {
    open: true,
    isSubmitting: false,
  },
  play: async () => {
    const canvas = await waitForDialog();

    // Find commission rate input
    const commissionInput = canvas.getByLabelText(/custom commission rate/i);

    // Enter 35%
    await userEvent.type(commissionInput, '35');

    // Verify value (should be stored as percentage for display)
    await expect(commissionInput).toHaveValue(35);
  },
};

// ============================================================
// IMAGE UPLOAD ON CREATE STORIES
// ============================================================

/**
 * Create mode shows image upload component (not the old "add after creation" alert)
 *
 * This verifies the UX improvement where users can select an image
 * during product creation, not just when editing.
 */
export const CreateModeShowsImageUpload: Story = {
  args: {
    open: true,
    isSubmitting: false,
  },
  play: async () => {
    const canvas = await waitForDialog();

    // The ImageUpload component should be present with its drop zone
    // Look for the upload area text (not the old "can be added after creation" alert)
    const uploadArea = canvas.getByText(/drag.*drop|click to upload/i);
    await expect(uploadArea).toBeInTheDocument();

    // The old info alert should NOT be present
    const alerts = canvas.queryAllByRole('alert');
    const addAfterCreationAlert = alerts.find((alert) =>
      alert.textContent?.includes('after creation')
    );
    await expect(addAfterCreationAlert).toBeUndefined();
  },
};

/**
 * Edit mode also shows image upload (existing behavior preserved)
 */
export const EditModeShowsImageUpload: Story = {
  args: {
    open: true,
    product: mockProduct,
    isSubmitting: false,
  },
  play: async () => {
    const canvas = await waitForDialog();

    // Should show the existing image from the product
    const existingImage = canvas.getByRole('img');
    await expect(existingImage).toBeInTheDocument();
    await expect(existingImage).toHaveAttribute(
      'src',
      expect.stringContaining('picsum')
    );
  },
};

// ============================================================
// REAL USER FLOW TESTS (using wrapper component)
// These tests simulate the actual app behavior where dialog
// starts closed and opens dynamically with product data
// ============================================================

type WrapperStory = StoryObj<typeof EditFlowWrapper>;

/**
 * Test: Full edit flow - click Edit, verify populated, modify, submit
 *
 * This is the CRITICAL test that would have caught the useSignalEffect bug.
 * It simulates the real user flow:
 * 1. Dialog starts CLOSED (unlike other tests where open=true from start)
 * 2. User clicks "Edit" button on a product
 * 3. Dialog opens and should be populated with product data
 * 4. User modifies a field
 * 5. User submits the form
 * 6. onSubmit receives the updated data
 */
export const RealEditFlow: WrapperStory = {
  render: (args) => <EditFlowWrapper {...args} />,
  args: {
    products: [mockProduct, mockProductNoImage],
    onSubmit: fn().mockResolvedValue(undefined),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);

    // Step 1: Verify dialog is initially closed
    const dialog = within(document.body).queryByRole('dialog');
    expect(dialog).not.toBeInTheDocument();

    // Step 2: Click "Edit" on the first product
    const editButton = canvas.getByTestId('edit-btn-prod-001');
    await userEvent.click(editButton);

    // Step 3: Wait for dialog to open and verify it's populated
    const dialogCanvas = getDialogCanvas();
    await waitFor(() => {
      expect(dialogCanvas.getByRole('dialog')).toBeInTheDocument();
    });

    // CRITICAL CHECK: Verify form is populated with the product data
    // This is where the bug would manifest - fields would be empty
    const nameInput = dialogCanvas.getByLabelText(
      /product name/i
    ) as HTMLInputElement;
    await waitFor(() => {
      expect(nameInput.value).toBe(mockProduct.squareCache.name);
    });

    // Verify other fields are populated correctly
    const priceInput = dialogCanvas.getByLabelText(/price/i) as HTMLInputElement;
    expect(priceInput.value).toBe(
      ((mockProduct.squareCache.priceCents ?? 0) / 100).toString()
    );

    const quantityInput = dialogCanvas.getByLabelText(
      /quantity/i
    ) as HTMLInputElement;
    expect(quantityInput.value).toBe(
      (mockProduct.squareCache.quantity ?? 0).toString()
    );

    // Step 4: Modify the name field
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, 'Updated Ceramic Vase');

    // Step 5: Submit the form
    const updateButton = dialogCanvas.getByRole('button', { name: /update/i });
    await userEvent.click(updateButton);

    // Step 6: Verify onSubmit was called with updated data
    await waitFor(() => {
      expect(args.onSubmit).toHaveBeenCalledTimes(1);
    });

    const submittedData = (args.onSubmit as ReturnType<typeof fn>).mock
      .calls[0][0];
    expect(submittedData.name).toBe('Updated Ceramic Vase');
    // Other fields should retain their original values
    expect(submittedData.priceCents).toBe(mockProduct.squareCache.priceCents ?? 0);
    expect(submittedData.quantity).toBe(mockProduct.squareCache.quantity ?? 0);
  },
};

/**
 * Test: Edit multiple products sequentially
 *
 * Verifies that editing one product, closing, then editing another
 * correctly populates with the new product's data (not stale data).
 */
export const EditMultipleProductsSequentially: WrapperStory = {
  render: (args) => <EditFlowWrapper {...args} />,
  args: {
    products: [mockProduct, mockProductNoImage],
    onSubmit: fn().mockResolvedValue(undefined),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const dialogCanvas = getDialogCanvas();

    // Edit first product
    await userEvent.click(canvas.getByTestId('edit-btn-prod-001'));
    await waitFor(() => {
      expect(dialogCanvas.getByRole('dialog')).toBeInTheDocument();
    });

    // Verify first product's data is shown
    let nameInput = dialogCanvas.getByLabelText(
      /product name/i
    ) as HTMLInputElement;
    await waitFor(() => {
      expect(nameInput.value).toBe(mockProduct.squareCache.name);
    });

    // Close the dialog
    await userEvent.click(dialogCanvas.getByRole('button', { name: /cancel/i }));
    await waitFor(() => {
      expect(dialogCanvas.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Edit second product
    await userEvent.click(canvas.getByTestId('edit-btn-prod-002'));
    await waitFor(() => {
      expect(dialogCanvas.getByRole('dialog')).toBeInTheDocument();
    });

    // CRITICAL: Verify second product's data is shown (not first product's)
    nameInput = dialogCanvas.getByLabelText(
      /product name/i
    ) as HTMLInputElement;
    await waitFor(() => {
      expect(nameInput.value).toBe(mockProductNoImage.squareCache.name);
    });

    // Verify price matches second product
    const priceInput = dialogCanvas.getByLabelText(/price/i) as HTMLInputElement;
    expect(priceInput.value).toBe(
      ((mockProductNoImage.squareCache.priceCents ?? 0) / 100).toString()
    );
  },
};

// ============================================================
// DRAFTS AND LISTING FIELDS (#380)
// ============================================================

/**
 * A new draft can be saved with no maker and no price yet: those are what
 * keep it a draft. It says it stays out of Square, and offers no photo upload
 * (photos are stored in Square).
 */
export const CreateDraftWithoutMakerOrPrice: Story = {
  args: {
    open: true,
    isSubmitting: false,
    onSubmit: fn().mockResolvedValue(undefined),
  },
  play: async ({ args }) => {
    const canvas = await waitForDialog();

    await userEvent.type(canvas.getByLabelText(/product name/i), 'Striped shawl');

    // Artist, Category, Status, Put on Etsy?, Kind of stock
    const statusCombobox = canvas.getAllByRole('combobox')[2];
    await userEvent.click(statusCombobox);
    await userEvent.click(await canvas.findByRole('option', { name: 'Draft' }));

    await expect(
      canvas.getByText(/A draft stays out of Square/)
    ).toBeInTheDocument();
    await expect(
      canvas.getByText(/Leave blank if the maker is not known yet/)
    ).toBeInTheDocument();
    // A draft can have its identification photo before it is in Square.
    await expect(canvas.getByText('Identification photo')).toBeInTheDocument();
    await expect(
      canvas.queryByText(/Photos are stored in Square/)
    ).not.toBeInTheDocument();

    await userEvent.click(canvas.getByRole('button', { name: /^add$/i }));

    await waitFor(() => expect(args.onSubmit).toHaveBeenCalledTimes(1));
    const submitted = (args.onSubmit as ReturnType<typeof fn>).mock.calls[0][0];
    await expect(submitted).toMatchObject({
      name: 'Striped shawl',
      artistId: '',
      priceCents: 0,
      status: 'draft',
    });
  },
};

/**
 * Editing a draft that is not in Square: Active is not offered here, because
 * Make sellable is what puts it on sale.
 */
export const EditDraftOutsideSquare: Story = {
  args: {
    open: true,
    product: mockProductDraftReadyToSell,
    isSubmitting: false,
  },
  play: async () => {
    const canvas = await waitForDialog();

    await expect(
      canvas.getByText(/This draft is not in Square yet/)
    ).toBeInTheDocument();

    const statusCombobox = canvas.getAllByRole('combobox')[2];
    await userEvent.click(statusCombobox);
    const active = await canvas.findByRole('option', { name: 'Active' });
    await expect(active).toHaveAttribute('aria-disabled', 'true');
    await userEvent.keyboard('{Escape}');

    // Pre-filled listing fields
    await expect(canvas.getByRole('checkbox', { name: 'Counted by hand' })).not.toBeChecked();
    await expect(canvas.getByLabelText('Put on Etsy?')).toHaveTextContent('No, store only');
  },
};

/**
 * The listing fields go out with the rest of the product.
 */
export const ListingFieldsSubmit: Story = {
  args: {
    open: true,
    product: mockProduct,
    isSubmitting: false,
    onSubmit: fn().mockResolvedValue(undefined),
  },
  play: async ({ args }) => {
    const canvas = await waitForDialog();

    await userEvent.click(canvas.getByLabelText('Put on Etsy?'));
    await userEvent.click(await canvas.findByRole('option', { name: 'Yes' }));

    await userEvent.click(canvas.getByLabelText('Kind of stock'));
    await userEvent.click(await canvas.findByRole('option', { name: 'One of a kind' }));

    await userEvent.click(canvas.getByRole('checkbox', { name: 'Counted by hand' }));
    await userEvent.type(canvas.getByLabelText('Size'), '12 in across');
    await userEvent.type(canvas.getByLabelText('Materials'), 'maple, walnut oil');

    await userEvent.click(canvas.getByRole('button', { name: /update/i }));

    await waitFor(() => expect(args.onSubmit).toHaveBeenCalledTimes(1));
    const submitted = (args.onSubmit as ReturnType<typeof fn>).mock.calls[0][0];
    await expect(submitted).toMatchObject({
      etsyIntent: 'yes',
      listingMode: 'individual',
      countVerified: false,
      dimensions: '12 in across',
      materials: ['maple', 'walnut oil'],
    });
  },
};
