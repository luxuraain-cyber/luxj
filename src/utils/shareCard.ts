import type {JewelryPiece, ResellerAccount} from '../types';
import {formatCurrency} from './finance';

function loadImageForCanvas(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    if (/^https?:\/\//i.test(src)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        if (lines.length >= maxLines) {
          return lines;
        }
      }
      current = word;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

export async function generateResellerShareCardBlob(params: {
  piece: JewelryPiece;
  sellingPrice: number;
  reseller: ResellerAccount;
  storeUrl: string;
}): Promise<Blob | null> {
  const {piece, sellingPrice, reseller, storeUrl} = params;
  const width = 1080;
  const height = 1350;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Warm blush-rose luxury backdrop
  const bgGradient = ctx.createLinearGradient(0, 0, width, height);
  bgGradient.addColorStop(0, '#FDF5F2');
  bgGradient.addColorStop(1, '#F5DDD4');
  ctx.fillStyle = bgGradient;
  ctx.fillRect(0, 0, width, height);

  // Outer frame
  ctx.strokeStyle = '#D4A67C';
  ctx.lineWidth = 3;
  ctx.strokeRect(36, 36, width - 72, height - 72);

  // Store header
  ctx.fillStyle = '#8C5A2B';
  ctx.font = '500 26px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  const eyebrow = (reseller.storeTagline || 'CURATED ARTIFICIAL JEWELLERY').toUpperCase();
  ctx.fillText(eyebrow.slice(0, 44), width / 2, 108);

  ctx.fillStyle = '#522B14';
  ctx.font = '600 54px "Cormorant Garamond", Georgia, serif';
  ctx.fillText(reseller.boutiqueName.slice(0, 32), width / 2, 168);

  // Product photo container
  const imgX = 110;
  const imgY = 212;
  const imgSize = 860;

  ctx.fillStyle = '#FFFBF9';
  ctx.fillRect(imgX - 16, imgY - 16, imgSize + 32, imgSize + 32);
  ctx.strokeStyle = '#E4C8BC';
  ctx.lineWidth = 2;
  ctx.strokeRect(imgX - 16, imgY - 16, imgSize + 32, imgSize + 32);

  const img = await loadImageForCanvas(piece.image);
  if (img) {
    const scale = Math.max(imgSize / img.naturalWidth, imgSize / img.naturalHeight);
    const drawW = img.naturalWidth * scale;
    const drawH = img.naturalHeight * scale;
    const drawX = imgX + (imgSize - drawW) / 2;
    const drawY = imgY + (imgSize - drawH) / 2;

    ctx.save();
    ctx.beginPath();
    ctx.rect(imgX, imgY, imgSize, imgSize);
    ctx.clip();
    ctx.drawImage(img, drawX, drawY, drawW, drawH);
    ctx.restore();
  } else {
    ctx.fillStyle = '#F6E2DA';
    ctx.fillRect(imgX, imgY, imgSize, imgSize);
  }

  // Category & SKU line
  ctx.fillStyle = '#8C5A2B';
  ctx.font = '500 24px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${piece.category} · ${piece.sku}`, width / 2, 1134);

  // Product title
  ctx.fillStyle = '#522B14';
  ctx.font = '600 44px "Cormorant Garamond", Georgia, serif';
  const titleLines = wrapCanvasText(ctx, piece.name, 860, 1);
  ctx.fillText(titleLines[0] || piece.name, width / 2, 1186);

  // Price + privileges bar
  ctx.fillStyle = '#5A3118';
  ctx.fillRect(110, 1216, 860, 74);

  ctx.fillStyle = '#FFFBF9';
  ctx.font = '600 34px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`Price: ${formatCurrency(sellingPrice)}`, 144, 1264);

  ctx.font = '400 22px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'right';
  const footerContact = reseller.whatsappNumber
    ? `Order: ${reseller.whatsappNumber}`
    : storeUrl.replace(/^https?:\/\//, '').slice(0, 38);
  ctx.fillText(footerContact, 936, 1262);

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png', 0.95);
  });
}

export async function shareOrDownloadResellerCard(params: {
  piece: JewelryPiece;
  sellingPrice: number;
  reseller: ResellerAccount;
  storeUrl: string;
}): Promise<'shared' | 'downloaded' | 'failed'> {
  const blob = await generateResellerShareCardBlob(params);
  if (!blob) return 'failed';

  const safeSlug = params.piece.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const fileName = `${safeSlug || 'jewellery'}-story-card.png`;
  const file = new File([blob], fileName, {type: 'image/png'});
  const shareText = `${params.piece.name} — ${formatCurrency(params.sellingPrice)}\nShop from ${params.reseller.boutiqueName}: ${params.storeUrl}`;

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({files: [file]})
  ) {
    try {
      await navigator.share({
        title: `${params.piece.name} | ${params.reseller.boutiqueName}`,
        text: shareText,
        files: [file],
      });
      return 'shared';
    } catch {
      // Fall back to download if share sheet cancelled or unsupported
    }
  }

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return 'downloaded';
}
