export const PRODUCT_IMAGE_SIZE = 800;

export type SquareImageFitMode = 'crop' | 'fit';

export interface FormattedSquareImage {
  blob: Blob;
  dataUrl: string;
  mimeType: string;
  ext: string;
  width: number;
  height: number;
}

const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_SOURCE_FILE_BYTES = 10 * 1024 * 1024;

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode the selected image.'));
    img.src = src;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Failed to encode 800x800 image.'));
        }
      },
      mimeType,
      quality
    );
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read encoded image data.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read encoded image data.'));
    reader.readAsDataURL(blob);
  });
}

export async function formatProductImageTo800Square(
  file: File,
  mode: SquareImageFitMode = 'crop'
): Promise<FormattedSquareImage> {
  if (!ALLOWED_IMAGE_MIME_TYPES.has(file.type)) {
    throw new Error('Please upload a JPG, PNG, or WebP jewellery photograph.');
  }
  if (file.size > MAX_SOURCE_FILE_BYTES) {
    throw new Error('Please upload a jewellery image under 10 MB.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const canvas = document.createElement('canvas');
    canvas.width = PRODUCT_IMAGE_SIZE;
    canvas.height = PRODUCT_IMAGE_SIZE;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas image processing is unavailable in this browser.');
    }

    ctx.fillStyle = '#FFFBF9';
    ctx.fillRect(0, 0, PRODUCT_IMAGE_SIZE, PRODUCT_IMAGE_SIZE);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;

    if (mode === 'crop') {
      const scale = Math.max(PRODUCT_IMAGE_SIZE / srcW, PRODUCT_IMAGE_SIZE / srcH);
      const drawW = srcW * scale;
      const drawH = srcH * scale;
      const dx = (PRODUCT_IMAGE_SIZE - drawW) / 2;
      const dy = (PRODUCT_IMAGE_SIZE - drawH) / 2;
      ctx.drawImage(img, dx, dy, drawW, drawH);
    } else {
      const scale = Math.min(PRODUCT_IMAGE_SIZE / srcW, PRODUCT_IMAGE_SIZE / srcH);
      const drawW = srcW * scale;
      const drawH = srcH * scale;
      const dx = (PRODUCT_IMAGE_SIZE - drawW) / 2;
      const dy = (PRODUCT_IMAGE_SIZE - drawH) / 2;
      ctx.drawImage(img, dx, dy, drawW, drawH);
    }

    const targetMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
    const targetExt = targetMime === 'image/png' ? 'png' : 'jpg';
    const blob = await canvasToBlob(canvas, targetMime, 0.9);
    const dataUrl = await blobToDataUrl(blob);

    return {
      blob,
      dataUrl,
      mimeType: targetMime,
      ext: targetExt,
      width: PRODUCT_IMAGE_SIZE,
      height: PRODUCT_IMAGE_SIZE,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
