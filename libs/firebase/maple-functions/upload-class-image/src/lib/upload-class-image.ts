/**
 * Upload Class Image Cloud Function
 *
 * Uploads a class photo to Firebase Storage (admin only).
 *
 * Following the pattern from uploadArtistImage.
 * Images are stored in Firebase Storage and made publicly accessible.
 * The returned URL can be stored in the class's imageUrl field.
 *
 * The portal resizes the photo before sending it and may also send a
 * card-sized thumbnail (see `prepareImageWithThumbnail` in @maple/react/ui).
 * It is saved beside the photo and returned as `thumbnailUrl`.
 */
import {
  createAdminFunction,
  FirebaseProject,
  throwValidationError,
} from '@maple/firebase/functions';
import { imageUploadValidation } from '@maple/ts/validation';
import { getStorage } from 'firebase-admin/storage';
import type {
  UploadClassImageRequest,
  UploadClassImageResponse,
} from '@maple/ts/firebase/api-types';

export const uploadClassImage = createAdminFunction<
  UploadClassImageRequest,
  UploadClassImageResponse
>(async (data) => {
  const {
    classId,
    imageBase64,
    contentType,
    thumbnailBase64,
    thumbnailContentType,
  } = data;

  const validation = imageUploadValidation({ imageBase64, contentType });
  if (validation.hasErrors()) {
    throwValidationError(validation.getErrors());
  }

  const hasThumbnail = thumbnailBase64 !== undefined;
  if (hasThumbnail) {
    const thumbValidation = imageUploadValidation({
      imageBase64: thumbnailBase64,
      contentType: thumbnailContentType,
    });
    if (thumbValidation.hasErrors()) {
      const errors = thumbValidation.getErrors();
      // Report under the request's own field names, not the suite's.
      throwValidationError({
        ...(errors['imageBase64'] && {
          thumbnailBase64: errors['imageBase64'],
        }),
        ...(errors['contentType'] && {
          thumbnailContentType: errors['contentType'],
        }),
      });
    }
  }

  // Get Firebase Storage bucket for current project
  const bucket = getStorage().bucket(FirebaseProject.storageBucket);

  // One timestamp for both files, so the thumbnail sits beside its photo.
  const timestamp = Date.now();
  const folder = classId ? `classes/${classId}` : 'classes/temp';

  const save = async (
    name: string,
    base64: string,
    type: string,
  ): Promise<string> => {
    const extension = type.split('/')[1] || 'jpg';
    const fileName = `${folder}/${name}.${extension}`;
    await bucket.file(fileName).save(Buffer.from(base64, 'base64'), {
      metadata: { contentType: type },
    });
    // Public Firebase Storage URL. Requires storage.rules to allow public
    // read access for the classes/ path.
    return `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(fileName)}?alt=media`;
  };

  const url = await save(`photo_${timestamp}`, imageBase64, contentType);
  const thumbnailUrl =
    hasThumbnail && thumbnailContentType
      ? await save(
          `photo_${timestamp}_thumb`,
          thumbnailBase64,
          thumbnailContentType,
        )
      : undefined;

  return {
    success: true,
    url,
    ...(thumbnailUrl && { thumbnailUrl }),
  };
});
