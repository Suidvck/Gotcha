type DrawSource = ImageBitmap | HTMLImageElement;

export function isPlainImage(f: File): boolean {
  return /^image\/(jpeg|png|webp)$/.test(f.type);
}

export async function toJpegOrNull(f: File): Promise<File | null> {
  if (isPlainImage(f)) return f;

  let source: DrawSource | null = null;
  try {
    source = await createImageBitmap(f);
  } catch {
    source = null;
  }
  if (!source) source = await decodeViaImage(f);
  if (!source) return null;

  return drawToJpeg(source, f);
}

async function decodeViaImage(f: File): Promise<HTMLImageElement | null> {
  const url = URL.createObjectURL(f);
  try {
    const img = new Image();
    img.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("decode failed"));
      img.src = url;
    });
    return img;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function drawToJpeg(source: DrawSource, f: File): Promise<File | null> {
  const maxDim = 1600;
  const scale = Math.min(1, maxDim / Math.max(source.width, source.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(source.width * scale);
  canvas.height = Math.round(source.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.9));
  if (!blob) return null;
  return new File([blob], f.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
}