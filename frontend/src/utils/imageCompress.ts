export interface CompressedImageResult {
  base64Data: string;
  dataUrl: string;
  fileName: string;
  mimeType: string;
  sizeKb: number;
}

/**
 * Compress and resize a user-selected photo on the client side via HTML5 Canvas
 * so large phone photos (4-12MB) upload quickly and safely within GAS limits.
 */
export async function compressImageFile(
  file: File,
  maxDimension = 1600,
  quality = 0.82
): Promise<CompressedImageResult> {
  const objectUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('無法讀取圖片，請確認格式為 JPG / PNG / WebP'));
      image.src = objectUrl;
    });

    let { width, height } = img;
    if (width > maxDimension || height > maxDimension) {
      const scale = maxDimension / Math.max(width, height);
      width = Math.round(width * scale);
      height = Math.round(height * scale);
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('瀏覽器不支援 Canvas 圖片壓縮');
    }

    ctx.drawImage(img, 0, 0, width, height);

    const mimeType = 'image/jpeg';
    const dataUrl = canvas.toDataURL(mimeType, quality);
    const commaIdx = dataUrl.indexOf(',');
    const base64Data = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;

    const baseName = file.name.replace(/\.[^/.]+$/, '') || `photo-${Date.now()}`;
    const fileName = `${baseName}.jpg`;
    const sizeKb = Math.max(1, Math.round((base64Data.length * 3) / 4 / 1024));

    return {
      base64Data,
      dataUrl,
      fileName,
      mimeType,
      sizeKb,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
