export { startRecording, type Recording } from '@lazo/web-kit';

/**
 * Re-encodes a photo as JPEG, at most 2000 px wide or tall: phone photos (HEIC included, where the
 * browser can show them) upload faster and the model reads them as well.
 */
export async function photoToJpeg(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob === null) reject(new Error('Could not read the photo'));
        else resolve(blob);
      },
      'image/jpeg',
      0.85,
    );
  });
}
