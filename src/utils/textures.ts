import {
  Currency,
  Product,
  formatInrPrice,
  getEffectivePriceInr,
} from '../data/products';

const PAPER = '#F2EFE9';
const INK = '#151515';
const COBALT = '#1F3FB0';
const VERMILION = '#D63B24';
const OBSIDIAN = '#171614';
const GOLD = '#D8B66B';

export interface ProductTextures {
  spineUrl: string;
  coverUrl: string;
}

export interface MaterialTextures {
  pageEdgeUrl: string;
  backBoardUrl: string;
  shelfDeckUrl: string;
}

const textureCache = new Map<string, Record<string, ProductTextures>>();
let cachedMaterials: MaterialTextures | null = null;

function drawIllustration(
  ctx: CanvasRenderingContext2D,
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  ctx.save();
  ctx.translate(x, y);

  switch (id) {
    case 'almanac': {
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(2, w * 0.012);
      const cx = w * 0.5;
      const cy = h * 0.5;
      const r = Math.min(w, h) * 0.36;
      ctx.fillStyle = COBALT;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeRect(cx - r * 0.9, cy - r * 0.9, r * 1.8, r * 1.8);
      ctx.fillStyle = VERMILION;
      ctx.beginPath();
      ctx.arc(cx + r * 0.45, cy - r * 0.45, r * 0.24, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = PAPER;
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.5, cy);
      ctx.lineTo(cx + r * 0.5, cy);
      ctx.moveTo(cx, cy - r * 0.5);
      ctx.lineTo(cx, cy + r * 0.5);
      ctx.stroke();
      break;
    }
    case 'quiet': {
      const cx = w * 0.5;
      const cy = h * 0.52;
      ctx.fillStyle = VERMILION;
      ctx.beginPath();
      ctx.arc(cx, cy - h * 0.08, Math.min(w, h) * 0.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(2, w * 0.012);
      for (let i = 0; i < 6; i++) {
        const yy = cy + i * (h * 0.075);
        ctx.beginPath();
        ctx.moveTo(w * 0.14, yy);
        ctx.bezierCurveTo(
          w * 0.35,
          yy - h * 0.03,
          w * 0.65,
          yy + h * 0.03,
          w * 0.86,
          yy,
        );
        ctx.stroke();
      }
      break;
    }
    case 'typemargin': {
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(2, w * 0.012);
      ctx.fillStyle = COBALT;
      ctx.fillRect(w * 0.16, h * 0.16, w * 0.34, h * 0.68);
      ctx.fillStyle = VERMILION;
      ctx.fillRect(w * 0.54, h * 0.42, w * 0.3, h * 0.42);
      ctx.strokeRect(w * 0.12, h * 0.12, w * 0.76, h * 0.76);
      ctx.beginPath();
      ctx.moveTo(w * 0.12, h * 0.12);
      ctx.lineTo(w * 0.88, h * 0.88);
      ctx.moveTo(w * 0.88, h * 0.12);
      ctx.lineTo(w * 0.12, h * 0.88);
      ctx.stroke();
      break;
    }
    case 'editorialos': {
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(2, w * 0.012);
      const cols = 3;
      const rows = 4;
      const gx = w * 0.14;
      const gy = h * 0.14;
      const cw = (w * 0.72) / cols;
      const ch = (h * 0.72) / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if ((r + c) % 3 === 0) {
            ctx.fillStyle = COBALT;
            ctx.fillRect(gx + c * cw + 4, gy + r * ch + 4, cw - 8, ch - 8);
          } else if (r === 1 && c === 2) {
            ctx.fillStyle = VERMILION;
            ctx.fillRect(gx + c * cw + 4, gy + r * ch + 4, cw - 8, ch - 8);
          }
          ctx.strokeRect(gx + c * cw + 4, gy + r * ch + 4, cw - 8, ch - 8);
        }
      }
      break;
    }
    case 'monolith': {
      ctx.fillStyle = INK;
      ctx.fillRect(w * 0.22, h * 0.18, w * 0.28, h * 0.66);
      ctx.fillStyle = COBALT;
      ctx.fillRect(w * 0.42, h * 0.28, w * 0.36, h * 0.48);
      ctx.fillStyle = VERMILION;
      ctx.beginPath();
      ctx.arc(w * 0.68, h * 0.22, Math.min(w, h) * 0.11, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'ledger': {
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(2, w * 0.012);
      for (let i = 0; i < 8; i++) {
        const y0 = h * 0.18 + i * (h * 0.085);
        ctx.beginPath();
        ctx.moveTo(w * 0.14, y0);
        ctx.lineTo(w * 0.86, y0);
        ctx.stroke();
      }
      ctx.fillStyle = VERMILION;
      ctx.fillRect(w * 0.2, h * 0.26, w * 0.16, h * 0.46);
      ctx.fillStyle = COBALT;
      ctx.fillRect(w * 0.44, h * 0.36, w * 0.16, h * 0.36);
      ctx.fillStyle = INK;
      ctx.fillRect(w * 0.68, h * 0.18, w * 0.14, h * 0.54);
      break;
    }
    case 'auraclip': {
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(2, w * 0.014);
      ctx.fillStyle = COBALT;
      ctx.fillRect(w * 0.16, h * 0.22, w * 0.56, h * 0.48);
      ctx.fillStyle = PAPER;
      ctx.fillRect(w * 0.28, h * 0.32, w * 0.56, h * 0.48);
      ctx.strokeRect(w * 0.28, h * 0.32, w * 0.56, h * 0.48);
      ctx.fillStyle = VERMILION;
      ctx.fillRect(w * 0.36, h * 0.42, w * 0.38, h * 0.08);
      ctx.fillStyle = INK;
      ctx.fillRect(w * 0.36, h * 0.56, w * 0.28, h * 0.06);
      break;
    }
    case 'typegrid': {
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(2, w * 0.012);
      const bars = [0.22, 0.34, 0.5, 0.68, 0.86];
      bars.forEach((ratio, idx) => {
        ctx.fillStyle = idx % 2 === 0 ? COBALT : VERMILION;
        const bh = h * 0.11;
        ctx.fillRect(w * 0.12, h * (0.14 + idx * 0.15), w * 0.76 * ratio, bh);
        ctx.strokeRect(w * 0.12, h * (0.14 + idx * 0.15), w * 0.76, bh);
      });
      break;
    }
    case 'focustape': {
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(2, w * 0.014);
      ctx.fillStyle = INK;
      ctx.fillRect(w * 0.12, h * 0.24, w * 0.76, h * 0.52);
      ctx.fillStyle = PAPER;
      ctx.beginPath();
      ctx.arc(w * 0.34, h * 0.5, Math.min(w, h) * 0.15, 0, Math.PI * 2);
      ctx.arc(w * 0.66, h * 0.5, Math.min(w, h) * 0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = VERMILION;
      ctx.beginPath();
      ctx.arc(w * 0.34, h * 0.5, Math.min(w, h) * 0.06, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = COBALT;
      ctx.beginPath();
      ctx.arc(w * 0.66, h * 0.5, Math.min(w, h) * 0.06, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'compiler': {
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(2, w * 0.012);
      const top = [w * 0.5, h * 0.2];
      const midL = [w * 0.26, h * 0.5];
      const midR = [w * 0.74, h * 0.5];
      const bot1 = [w * 0.16, h * 0.8];
      const bot2 = [w * 0.4, h * 0.8];
      const bot3 = [w * 0.62, h * 0.8];
      const bot4 = [w * 0.84, h * 0.8];
      ctx.beginPath();
      ctx.moveTo(top[0], top[1]);
      ctx.lineTo(midL[0], midL[1]);
      ctx.moveTo(top[0], top[1]);
      ctx.lineTo(midR[0], midR[1]);
      ctx.moveTo(midL[0], midL[1]);
      ctx.lineTo(bot1[0], bot1[1]);
      ctx.moveTo(midL[0], midL[1]);
      ctx.lineTo(bot2[0], bot2[1]);
      ctx.moveTo(midR[0], midR[1]);
      ctx.lineTo(bot3[0], bot3[1]);
      ctx.moveTo(midR[0], midR[1]);
      ctx.lineTo(bot4[0], bot4[1]);
      ctx.stroke();

      const nodes = [
        [top, COBALT],
        [midL, VERMILION],
        [midR, INK],
        [bot1, INK],
        [bot2, COBALT],
        [bot3, VERMILION],
        [bot4, INK],
      ] as const;

      nodes.forEach(([pt, col]) => {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], Math.min(w, h) * 0.075, 0, Math.PI * 2);
        ctx.fill();
      });
      break;
    }
    case 'critique': {
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(2, w * 0.012);
      ctx.strokeRect(w * 0.14, h * 0.16, w * 0.72, h * 0.68);
      ctx.strokeStyle = VERMILION;
      ctx.lineWidth = Math.max(3, w * 0.02);
      ctx.beginPath();
      ctx.arc(w * 0.56, h * 0.48, Math.min(w, h) * 0.22, 0.2, Math.PI * 1.9);
      ctx.stroke();
      ctx.fillStyle = COBALT;
      ctx.fillRect(w * 0.22, h * 0.26, w * 0.24, h * 0.36);
      break;
    }
    case 'playbook': {
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(2, w * 0.012);
      ctx.fillStyle = COBALT;
      ctx.beginPath();
      ctx.moveTo(w * 0.14, h * 0.78);
      ctx.lineTo(w * 0.38, h * 0.56);
      ctx.lineTo(w * 0.56, h * 0.64);
      ctx.lineTo(w * 0.86, h * 0.22);
      ctx.lineTo(w * 0.86, h * 0.78);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = VERMILION;
      ctx.beginPath();
      ctx.arc(w * 0.86, h * 0.22, Math.min(w, h) * 0.08, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeRect(w * 0.14, h * 0.18, w * 0.72, h * 0.6);
      break;
    }
    case 'spatialui': {
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(2, w * 0.013);
      for (let i = 0; i < 4; i++) {
        const inset = i * 0.09;
        ctx.fillStyle = i === 1 ? COBALT : i === 2 ? VERMILION : 'transparent';
        if (i === 1 || i === 2) {
          ctx.fillRect(
            w * (0.14 + inset),
            h * (0.14 + inset),
            w * (0.72 - inset * 2),
            h * (0.72 - inset * 2),
          );
        }
        ctx.strokeRect(
          w * (0.14 + inset),
          h * (0.14 + inset),
          w * (0.72 - inset * 2),
          h * (0.72 - inset * 2),
        );
      }
      break;
    }
    case 'credential': {
      const cx = w * 0.5;
      const cy = h * 0.46;
      const r = Math.min(w, h) * 0.28;
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(2, w * 0.014);
      ctx.fillStyle = VERMILION;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = PAPER;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.52, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = COBALT;
      ctx.fillRect(cx - r * 0.35, cy + r * 0.65, r * 0.28, r * 0.65);
      ctx.fillRect(cx + r * 0.07, cy + r * 0.65, r * 0.28, r * 0.65);
      break;
    }
    case 'studiovault':
    case 'atelier': {
      const cx = w * 0.5;
      const cy = h * 0.5;
      const r = Math.min(w, h) * 0.34;
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = Math.max(2, w * 0.012);
      ctx.strokeRect(w * 0.14, h * 0.14, w * 0.72, h * 0.72);
      ctx.fillStyle = COBALT;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.78, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = GOLD;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.94, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = GOLD;
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 0.45);
      ctx.lineTo(cx + r * 0.35, cy);
      ctx.lineTo(cx, cy + r * 0.45);
      ctx.lineTo(cx - r * 0.35, cy);
      ctx.closePath();
      ctx.fill();
      break;
    }
    default: {
      // Deterministic Risograph composition for dynamically created Admin editions
      let hash = 0;
      for (let i = 0; i < id.length; i++) {
        hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
      }
      const cx = w * (0.38 + (hash % 24) / 100);
      const cy = h * (0.4 + ((hash >> 3) % 20) / 100);
      const r = Math.min(w, h) * 0.28;
      ctx.fillStyle = hash % 2 === 0 ? COBALT : VERMILION;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = hash % 2 === 0 ? VERMILION : COBALT;
      ctx.fillRect(w * 0.2, h * 0.56, w * 0.58, h * 0.22);
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(2, w * 0.012);
      ctx.strokeRect(w * 0.14, h * 0.14, w * 0.72, h * 0.72);
      break;
    }
  }
  ctx.restore();
}

function drawPaperTexture(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  isSpine = false,
  baseColor = PAPER,
) {
  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, w, h);

  // Subtle woven cardstock grain lines (GPU-fast vector strokes)
  ctx.strokeStyle = 'rgba(20, 20, 20, 0.022)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let y = 0; y < h; y += 6) {
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
  }
  ctx.stroke();

  // Studio overhead keylight + lower edge falloff
  const vGrad = ctx.createLinearGradient(0, 0, 0, h);
  vGrad.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
  vGrad.addColorStop(0.28, 'rgba(255, 255, 255, 0)');
  vGrad.addColorStop(0.84, 'rgba(0, 0, 0, 0.04)');
  vGrad.addColorStop(1, 'rgba(0, 0, 0, 0.16)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, w, h);

  // Cylindrical spine shading vs flat cover binding hinge
  const hGrad = ctx.createLinearGradient(0, 0, w, 0);
  if (isSpine) {
    hGrad.addColorStop(0, 'rgba(0, 0, 0, 0.20)');
    hGrad.addColorStop(0.08, 'rgba(255, 255, 255, 0.34)');
    hGrad.addColorStop(0.28, 'rgba(255, 255, 255, 0.08)');
    hGrad.addColorStop(0.76, 'rgba(0, 0, 0, 0.03)');
    hGrad.addColorStop(0.94, 'rgba(0, 0, 0, 0.22)');
    hGrad.addColorStop(1, 'rgba(0, 0, 0, 0.32)');
  } else {
    hGrad.addColorStop(0, 'rgba(255, 255, 255, 0.36)');
    hGrad.addColorStop(0.025, 'rgba(0, 0, 0, 0.20)');
    hGrad.addColorStop(0.055, 'rgba(255, 255, 255, 0.14)');
    hGrad.addColorStop(0.11, 'rgba(0, 0, 0, 0)');
    hGrad.addColorStop(0.95, 'rgba(0, 0, 0, 0.02)');
    hGrad.addColorStop(1, 'rgba(0, 0, 0, 0.18)');
  }
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, 0, w, h);

  // Tactile outer board bevel rule
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(1.5, 1.5, w - 3, h - 3);
  ctx.strokeStyle = 'rgba(20, 20, 20, 0.18)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(0.75, 0.75, w - 1.5, h - 1.5);
}

function isDarkColorHex(hex?: string): boolean {
  if (!hex) return false;
  const clean = hex.trim().replace(/^#/, '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return false;
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance < 0.42;
}

function renderSpineCanvas(product: Product): string {
  const w = 142;
  const h = 840;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return '';

  const isExtraIncomeSpine = product.id === 'extraincome';
  const isPremium = product.category === 'PREMIUM' && !product.coverBgColor;
  const spineBg = product.coverBgColor || (isPremium ? OBSIDIAN : PAPER);
  const darkSurface = isPremium || isDarkColorHex(spineBg);
  const fgInk = darkSurface ? '#F4EFE4' : INK;
  const accentCol = darkSurface
    ? GOLD
    : isExtraIncomeSpine
      ? INK
      : product.accent === 'cobalt'
        ? COBALT
        : VERMILION;

  drawPaperTexture(ctx, w, h, true, spineBg);

  // Embossed horizontal rib grooves along spine
  const grooveStroke = darkSurface ? 'rgba(216, 182, 107, 0.38)' : 'rgba(20, 20, 20, 0.16)';
  const grooveHighlight = darkSurface ? 'rgba(255, 255, 255, 0.16)' : 'rgba(255, 255, 255, 0.36)';
  ctx.lineWidth = 1;
  for (const ry of [176, 688]) {
    ctx.strokeStyle = grooveStroke;
    ctx.beginPath();
    ctx.moveTo(10, ry);
    ctx.lineTo(w - 10, ry);
    ctx.stroke();
    ctx.strokeStyle = grooveHighlight;
    ctx.beginPath();
    ctx.moveTo(10, ry + 1.5);
    ctx.lineTo(w - 10, ry + 1.5);
    ctx.stroke();
  }

  // Top color accent band
  ctx.fillStyle = accentCol;
  ctx.fillRect(10, 14, w - 20, 8);

  if (isExtraIncomeSpine) {
    // Signature yellow/black spine badge strictly for "Extra Income, No Drama."
    ctx.fillStyle = INK;
    ctx.fillRect(18, 42, w - 36, 98);
    ctx.fillStyle = product.coverBgColor || '#FFC83D';
    ctx.textAlign = 'center';
    ctx.font = '700 22px "Inter Tight", sans-serif';
    ctx.fillText('NO', w * 0.5, 82);
    ctx.fillText('DRAMA.', w * 0.5, 114);
  } else {
    drawIllustration(ctx, product.id, 14, 34, w - 28, 132);
  }

  // Divider line
  ctx.strokeStyle = darkSurface ? 'rgba(216, 182, 107, 0.34)' : 'rgba(20,20,20,0.22)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(16, 178);
  ctx.lineTo(w - 16, 178);
  ctx.stroke();

  // Vertical title along spine
  ctx.save();
  ctx.translate(w * 0.5, 456);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = fgInk;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = isExtraIncomeSpine
    ? '700 30px "Inter Tight", sans-serif'
    : '600 32px "Newsreader", Georgia, serif';
  ctx.fillText(product.title.toUpperCase(), 0, 0, 496);
  ctx.restore();

  // Bottom AuraX / edition mark & format badge
  ctx.fillStyle = darkSurface ? GOLD : isExtraIncomeSpine ? INK : COBALT;
  ctx.textAlign = 'center';
  ctx.font = '600 18px "Inter Tight", sans-serif';
  ctx.fillText(isExtraIncomeSpine ? 'OBEROI' : 'AURAX', w * 0.5, h - 78);

  ctx.strokeStyle = darkSurface ? GOLD : INK;
  ctx.lineWidth = 2;
  ctx.strokeRect(20, h - 58, w - 40, 32);
  ctx.fillStyle = fgInk;
  ctx.font = '600 13px "Inter Tight", sans-serif';
  ctx.fillText(product.categoryLabel.toUpperCase(), w * 0.5, h - 38);

  return c.toDataURL('image/webp', 0.92);
}

function renderCoverCanvas(product: Product, formattedPrice: string): string {
  const w = 474;
  const h = 900;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return '';

  const isPremium = product.category === 'PREMIUM';
  const baseBg = isPremium ? OBSIDIAN : PAPER;
  const fgInk = isPremium ? '#F4EFE4' : INK;
  const mutedInk = isPremium ? '#B6AF9F' : '#5D5A53';

  drawPaperTexture(ctx, w, h, false, baseBg);

  // Outer edition rule
  ctx.strokeStyle = isPremium ? GOLD : INK;
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, w - 40, h - 40);

  // Top label bar
  ctx.fillStyle = isPremium ? GOLD : COBALT;
  ctx.font = '600 16px "Inter Tight", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(isPremium ? 'AURAX PREMIUM RESERVE' : 'AURAX DIGITAL EDITION', 38, 58);

  ctx.fillStyle = fgInk;
  ctx.textAlign = 'right';
  ctx.fillText(product.version.toUpperCase(), w - 38, 58);

  ctx.strokeStyle = isPremium ? 'rgba(216, 182, 107, 0.35)' : 'rgba(20,20,20,0.22)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(38, 76);
  ctx.lineTo(w - 38, 76);
  ctx.stroke();

  // Editorial Serif Title
  ctx.fillStyle = fgInk;
  ctx.textAlign = 'left';
  ctx.font = '400 50px "Newsreader", Georgia, serif';
  const words = product.title.split(' ');
  let line1 = '';
  let line2 = '';
  for (const word of words) {
    if ((line1 + ' ' + word).trim().length <= 13 && line2 === '') {
      line1 = (line1 + ' ' + word).trim();
    } else {
      line2 = (line2 + ' ' + word).trim();
    }
  }
  ctx.fillText(line1, 38, 136);
  if (line2) {
    ctx.fillText(line2, 38, 192);
  }

  // Edition subtitle
  ctx.fillStyle = mutedInk;
  ctx.font = 'italic 400 20px "Newsreader", Georgia, serif';
  ctx.fillText(product.editionLine, 38, line2 ? 232 : 186, w - 76);

  // Main Risograph Artwork
  drawIllustration(ctx, product.id, 38, 256, w - 76, 470);

  // Bottom hairline & specs
  ctx.strokeStyle = isPremium ? GOLD : INK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(38, 754);
  ctx.lineTo(w - 38, 754);
  ctx.stroke();

  ctx.fillStyle = fgInk;
  ctx.font = '600 16px "Inter Tight", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`${product.categoryLabel.toUpperCase()} · ${product.shortFormat}`, 38, 792, w - 180);

  ctx.fillStyle = mutedInk;
  ctx.font = '500 15px "Inter Tight", sans-serif';
  ctx.fillText(product.pagesOrSpecs.toUpperCase(), 38, 822, w - 180);

  // Price Badge bottom right
  const badgeW = 92;
  const badgeH = 44;
  ctx.fillStyle = isPremium ? GOLD : product.accent === 'cobalt' ? COBALT : VERMILION;
  ctx.fillRect(w - 38 - badgeW, 782, badgeW, badgeH);
  ctx.fillStyle = isPremium ? OBSIDIAN : '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.font = '600 20px "Inter Tight", sans-serif';
  ctx.fillText(formattedPrice, w - 38 - badgeW / 2, 811, 80);

  return c.toDataURL('image/webp', 0.92);
}

export function generateAllTextures(
  products: Product[],
  currency: Currency,
  forceRefresh = false,
): Record<string, ProductTextures> {
  const sig = `${currency}:${products
    .map(
      (p) =>
        `${p.id}|${p.title}|${p.editionLine}|${p.subtitle || ''}|${p.author || ''}|${p.category}|${p.categoryLabel}|${p.shortFormat}|${p.version}|${p.pagesOrSpecs}|${p.priceInr ?? ''}|${p.priceUsd}|${p.discountPercent || 0}|${p.accent}|${p.coverBgColor || ''}|${p.coverImageUrl || ''}|${p.spineImageUrl || ''}|${p.visible !== false}|${Boolean(p.bestseller)}`,
    )
    .join(';')}`;

  if (!forceRefresh && textureCache.has(sig)) {
    return textureCache.get(sig)!;
  }
  const map: Record<string, ProductTextures> = {};
  for (const p of products) {
    const effInr = getEffectivePriceInr(p);
    map[p.id] = {
      spineUrl: renderSpineCanvas(p),
      coverUrl: renderCoverCanvas(p, formatInrPrice(effInr)),
    };
  }
  textureCache.set(sig, map);
  return map;
}

export function getMaterialTextures(): MaterialTextures {
  if (cachedMaterials) return cachedMaterials;

  // 1. Stacked Paper Page Edges (.pg-back, .cap-top, .cap-bot)
  const pe = document.createElement('canvas');
  pe.width = 96;
  pe.height = 320;
  const pCtx = pe.getContext('2d');
  if (pCtx) {
    pCtx.fillStyle = '#EAE4D8';
    pCtx.fillRect(0, 0, 96, 320);
    // Crisp individual leaf striations
    for (let x = 8; x < 88; x += 3) {
      pCtx.fillStyle = x % 6 === 0 ? 'rgba(60, 50, 35, 0.14)' : 'rgba(255, 255, 255, 0.35)';
      pCtx.fillRect(x, 0, 1, 320);
    }
    // Hardcover board lips on left & right of page block
    pCtx.fillStyle = '#2B2926';
    pCtx.fillRect(0, 0, 7, 320);
    pCtx.fillRect(89, 0, 7, 320);
    // Recessed ambient occlusion shadow inside board lip
    const rim = pCtx.createLinearGradient(0, 0, 96, 0);
    rim.addColorStop(0.07, 'rgba(0,0,0,0.28)');
    rim.addColorStop(0.18, 'rgba(0,0,0,0)');
    rim.addColorStop(0.82, 'rgba(0,0,0,0)');
    rim.addColorStop(0.93, 'rgba(0,0,0,0.28)');
    pCtx.fillStyle = rim;
    pCtx.fillRect(0, 0, 96, 320);
    // Top/bottom woven headband strip
    pCtx.fillStyle = '#1F3FB0';
    pCtx.fillRect(7, 0, 82, 5);
    pCtx.fillRect(7, 315, 82, 5);
  }

  // 2. Back Hardcover Linen Board (.bk)
  const bk = document.createElement('canvas');
  bk.width = 160;
  bk.height = 320;
  const bCtx = bk.getContext('2d');
  if (bCtx) {
    bCtx.fillStyle = '#21201E';
    bCtx.fillRect(0, 0, 160, 320);
    bCtx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
    bCtx.lineWidth = 1;
    bCtx.beginPath();
    for (let i = 0; i < 320; i += 4) {
      bCtx.moveTo(0, i);
      bCtx.lineTo(160, i);
    }
    for (let j = 0; j < 160; j += 4) {
      bCtx.moveTo(j, 0);
      bCtx.lineTo(j, 320);
    }
    bCtx.stroke();
    const bGrad = bCtx.createLinearGradient(0, 0, 160, 320);
    bGrad.addColorStop(0, 'rgba(255,255,255,0.08)');
    bGrad.addColorStop(0.5, 'rgba(0,0,0,0)');
    bGrad.addColorStop(1, 'rgba(0,0,0,0.28)');
    bCtx.fillStyle = bGrad;
    bCtx.fillRect(0, 0, 160, 320);
    // Subtle embossed blind-stamp colophon
    bCtx.strokeStyle = 'rgba(255,255,255,0.14)';
    bCtx.strokeRect(64, 240, 32, 16);
  }

  // 3. Smoked Architectural Walnut & Brushed Stone Shelf Surface
  const sh = document.createElement('canvas');
  sh.width = 512;
  sh.height = 128;
  const sCtx = sh.getContext('2d');
  if (sCtx) {
    const base = sCtx.createLinearGradient(0, 0, 0, 128);
    base.addColorStop(0, '#36322D');
    base.addColorStop(0.55, '#292521');
    base.addColorStop(1, '#1D1A17');
    sCtx.fillStyle = base;
    sCtx.fillRect(0, 0, 512, 128);
    // Subtle long architectural wood grain fibers
    for (let y = 2; y < 128; y += 3) {
      sCtx.fillStyle =
        y % 9 === 0 ? 'rgba(255, 235, 205, 0.045)' : 'rgba(10, 8, 6, 0.16)';
      sCtx.fillRect(0, y, 512, 1 + (y % 2));
    }
    // Subtle satin center sheen
    const sheen = sCtx.createLinearGradient(0, 0, 512, 0);
    sheen.addColorStop(0, 'rgba(0,0,0,0.22)');
    sheen.addColorStop(0.5, 'rgba(255,248,236,0.10)');
    sheen.addColorStop(1, 'rgba(0,0,0,0.22)');
    sCtx.fillStyle = sheen;
    sCtx.fillRect(0, 0, 512, 128);
  }

  cachedMaterials = {
    pageEdgeUrl: pe.toDataURL('image/webp', 0.9),
    backBoardUrl: bk.toDataURL('image/webp', 0.9),
    shelfDeckUrl: sh.toDataURL('image/webp', 0.9),
  };
  return cachedMaterials;
}

export function clearTextureCache() {
  textureCache.clear();
}
