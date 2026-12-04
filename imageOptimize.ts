/**
 * Client-side image optimization helper for Admin uploads.
 * Resizes oversized uploads while preserving aspect ratio and encodes to compact WebP.
 */
export async function compressImageToWebpDataUrl(
  file: File,
  maxDimension = 1400,
  quality = 0.84,
): Promise<string> {
  const readAsRawDataUrl = (): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () =>
        resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => reject(new Error('Failed to read image file.'));
      reader.readAsDataURL(file);
    });

  if (file.type === 'image/svg+xml') {
    return readAsRawDataUrl();
  }

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const srcW = img.naturalWidth || img.width || 1000;
        const srcH = img.naturalHeight || img.height || 1000;
        const scale = Math.min(1, maxDimension / Math.max(srcW, srcH));
        const targetW = Math.max(1, Math.round(srcW * scale));
        const targetH = Math.max(1, Math.round(srcH * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          void readAsRawDataUrl().then(resolve).catch(() => resolve(''));
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const webpDataUrl = canvas.toDataURL('image/webp', quality);
        URL.revokeObjectURL(objectUrl);
        if (webpDataUrl && webpDataUrl.startsWith('data:image/webp')) {
          resolve(webpDataUrl);
          return;
        }
        resolve(canvas.toDataURL('image/png'));
      } catch {
        URL.revokeObjectURL(objectUrl);
        void readAsRawDataUrl().then(resolve).catch(() => resolve(''));
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      void readAsRawDataUrl().then(resolve).catch(() => resolve(''));
    };
    img.src = objectUrl;
  });
}
