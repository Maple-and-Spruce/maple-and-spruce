'use client';

import { useState, useRef, useCallback } from 'react';
import {
  Box,
  Typography,
  IconButton,
  CircularProgress,
  Alert,
} from '@mui/material';
import CloudUploadIcon from '@mui/icons-material/CloudUpload';
import DeleteIcon from '@mui/icons-material/Delete';
import {
  PICKABLE_IMAGE_TYPES,
  prepareImageForUpload,
} from '../image-compression';

/**
 * Image upload state using discriminated union pattern
 */
export type ImageUploadState =
  | { status: 'idle' }
  | { status: 'removed' } // User explicitly removed the image
  | { status: 'previewing'; previewUrl: string; file: File }
  | { status: 'uploading'; previewUrl: string }
  | { status: 'success'; url: string }
  | { status: 'error'; error: string; previewUrl?: string };

interface ImageUploadProps {
  /** Current state of the upload */
  state: ImageUploadState;
  /**
   * Called when a file is selected, after validation and in-browser
   * compression. `file` is the shrunk JPEG, not the original.
   */
  onFileSelected: (file: File, previewUrl: string) => void;
  /** Called when the remove button is clicked */
  onRemove: () => void;
  /** Optional existing image URL to display */
  existingImageUrl?: string;
  /** Optional label for the upload area */
  label?: string;
  /** Validate + compress a picked file. Overridable for tests. */
  prepareFile?: typeof prepareImageForUpload;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/**
 * Image upload component with drag-and-drop support
 *
 * Based on the pattern from Mountain Sol Platform's ImageUploadComponent.
 * Uses discriminated unions for state management (not boolean flags).
 *
 * @example
 * const [uploadState, setUploadState] = useState<ImageUploadState>({ status: 'idle' });
 *
 * <ImageUpload
 *   state={uploadState}
 *   onFileSelected={(file, previewUrl) => {
 *     setUploadState({ status: 'previewing', previewUrl, file });
 *   }}
 *   onRemove={() => setUploadState({ status: 'idle' })}
 *   existingImageUrl={artist?.photoUrl}
 * />
 */
export function ImageUpload({
  state,
  onFileSelected,
  onRemove,
  existingImageUrl,
  label = 'Photo',
  prepareFile = prepareImageForUpload,
}: ImageUploadProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [isPreparing, setIsPreparing] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  /**
   * Validate and process the selected file
   */
  const processFile = useCallback(
    async (picked: File) => {
      setValidationError(null);
      setIsPreparing(true);
      try {
        const result = await prepareFile(picked);
        if (!result.ok) {
          setValidationError(result.error);
          return;
        }
        const previewUrl = await readAsDataUrl(result.file);
        onFileSelected(result.file, previewUrl);
      } finally {
        setIsPreparing(false);
      }
    },
    [onFileSelected, prepareFile]
  );

  const handleFileChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (file) {
        processFile(file);
      }
      // Reset input so the same file can be selected again
      event.target.value = '';
    },
    [processFile]
  );

  const handleDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      setIsDragging(false);

      const file = event.dataTransfer.files?.[0];
      if (file) {
        processFile(file);
      }
    },
    [processFile]
  );

  const handleClick = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  // Determine what image to display
  // If user explicitly removed the image, don't fall back to existingImageUrl
  const displayUrl =
    state.status === 'removed'
      ? undefined
      : state.status === 'success'
        ? state.url
        : state.status === 'previewing' || state.status === 'uploading'
          ? state.previewUrl
          : state.status === 'error' && state.previewUrl
            ? state.previewUrl
            : existingImageUrl;

  const isUploading = state.status === 'uploading';
  const hasImage = !!displayUrl;

  return (
    <Box>
      <Typography variant="subtitle2" sx={{ mb: 1 }}>
        {label}
      </Typography>
      {/* Error display */}
      {validationError && (
        <Alert severity="error" sx={{ mb: 1 }} onClose={() => setValidationError(null)}>
          {validationError}
        </Alert>
      )}
      {state.status === 'error' && (
        <Alert severity="error" sx={{ mb: 1 }}>
          {state.error}
        </Alert>
      )}
      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept={PICKABLE_IMAGE_TYPES.join(',')}
        onChange={handleFileChange}
        style={{ display: 'none' }}
      />
      {hasImage ? (
        /* Image preview with remove button */
        (<Box
          sx={{
            position: 'relative',
            width: '100%',
            maxWidth: 300,
            borderRadius: 1,
            overflow: 'hidden',
          }}
        >
          <Box
            component="img"
            src={displayUrl}
            alt="Preview"
            sx={{
              width: '100%',
              height: 'auto',
              display: 'block',
              opacity: isUploading ? 0.5 : 1,
            }}
          />
          {isUploading && (
            <Box
              sx={{
                position: 'absolute',
                top: '50%',
                left: '50%',
                transform: 'translate(-50%, -50%)',
              }}
            >
              <CircularProgress />
            </Box>
          )}
          {!isUploading && (
            <IconButton
              onClick={onRemove}
              sx={{
                position: 'absolute',
                top: 8,
                right: 8,
                bgcolor: 'rgba(0, 0, 0, 0.5)',
                color: 'white',
                '&:hover': {
                  bgcolor: 'rgba(0, 0, 0, 0.7)',
                },
              }}
              size="small"
              aria-label="Remove image"
            >
              <DeleteIcon />
            </IconButton>
          )}
        </Box>)
      ) : (
        /* Drop zone */
        (<Box
          onClick={isPreparing ? undefined : handleClick}
          aria-busy={isPreparing}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          sx={{
            border: '2px dashed',
            borderColor: isDragging ? 'primary.main' : 'divider',
            borderRadius: 1,
            p: 4,
            textAlign: 'center',
            cursor: 'pointer',
            bgcolor: isDragging ? 'action.hover' : 'transparent',
            transition: 'all 0.2s',
            '&:hover': {
              borderColor: 'primary.main',
              bgcolor: 'action.hover',
            },
          }}
        >
          {isPreparing ? (
            <>
              <CircularProgress size={40} sx={{ mb: 1 }} />
              <Typography variant="body2" color="textSecondary">
                Preparing photo…
              </Typography>
            </>
          ) : (
            <>
              <CloudUploadIcon
                sx={{ fontSize: 48, color: 'text.secondary', mb: 1 }}
              />
              <Typography variant="body2" color="textSecondary">
                Drag and drop an image here, or click to browse
              </Typography>
              <Typography variant="caption" color="textSecondary">
                JPEG, PNG, WebP, GIF or HEIC. Large phone photos are shrunk
                automatically.
              </Typography>
            </>
          )}
        </Box>)
      )}
    </Box>
  );
}
