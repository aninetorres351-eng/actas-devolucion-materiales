import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import { PDFDocument } from 'pdf-lib';
import type { ActaPdf } from '../types/acta';
import { dataUrlToBytes } from './attachmentHelpers';

export interface ImageLoadStats {
  total: number;
  loaded: number;
  failed: number;
}

/**
 * Espera `frames` ciclos de requestAnimationFrame para asegurar que React
 * haya montado y pintado las etiquetas `<img>` en el DOM.
 */
export function waitForNextPaint(frames = 2): Promise<void> {
  return new Promise((resolve) => {
    let remaining = Math.max(1, frames);
    const step = () => {
      remaining -= 1;
      if (remaining <= 0) {
        resolve();
      } else {
        requestAnimationFrame(step);
      }
    };
    requestAnimationFrame(step);
  });
}

/**
 * Espera a que todas las etiquetas `<img>` dentro de `container` hayan terminado
 * de cargarse y decodificarse (o reportado error / timeout).
 */
export async function waitForImagesInContainer(
  container: HTMLElement,
  timeoutMs = 10000
): Promise<ImageLoadStats> {
  const imgs = Array.from(container.querySelectorAll('img')).filter((img) => {
    const attrSrc = img.getAttribute('src');
    return Boolean(attrSrc && attrSrc.trim().length > 0);
  });

  if (imgs.length === 0) {
    return { total: 0, loaded: 0, failed: 0 };
  }

  let loaded = 0;
  let failed = 0;

  await Promise.all(
    imgs.map((img) => {
      const tryDecode = async () => {
        if (typeof img.decode === 'function') {
          try {
            await img.decode();
          } catch {
            // Algunos navegadores lanzan decode() en SVG/data URLs aunque naturalWidth > 0
          }
        }
      };

      if (img.complete) {
        if (img.naturalWidth > 0) {
          return tryDecode().then(() => {
            loaded += 1;
          });
        }
        failed += 1;
        return Promise.resolve();
      }

      return new Promise<void>((resolve) => {
        let settled = false;
        const timer = window.setTimeout(() => {
          if (settled) return;
          settled = true;
          cleanup();
          if (img.complete && img.naturalWidth > 0) {
            loaded += 1;
          } else {
            failed += 1;
          }
          resolve();
        }, timeoutMs);

        const onLoad = () => {
          if (settled) return;
          settled = true;
          cleanup();
          void tryDecode().finally(() => {
            if (img.naturalWidth > 0) {
              loaded += 1;
            } else {
              failed += 1;
            }
            resolve();
          });
        };

        const onError = () => {
          if (settled) return;
          settled = true;
          cleanup();
          failed += 1;
          resolve();
        };

        const cleanup = () => {
          window.clearTimeout(timer);
          img.removeEventListener('load', onLoad);
          img.removeEventListener('error', onError);
        };

        img.addEventListener('load', onLoad, { once: true });
        img.addEventListener('error', onError, { once: true });
      });
    })
  );

  return { total: imgs.length, loaded, failed };
}

function downloadPdfBytes(bytes: Uint8Array, fileName: string): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: 'application/pdf' });
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);
}

function isSameOriginUrl(url: string, baseUri: string): boolean {
  try {
    const resolved = new URL(url, baseUri);
    return resolved.origin === window.location.origin;
  } catch {
    return false;
  }
}

async function waitForFontsReady(doc: Document, timeoutMs = 2500): Promise<void> {
  const fonts = (doc as Document & { fonts?: FontFaceSet }).fonts;
  if (!fonts || !fonts.ready) return;
  await Promise.race([
    fonts.ready.catch(() => {}),
    new Promise<void>((resolve) => window.setTimeout(resolve, timeoutMs)),
  ]);
}

const UNSUPPORTED_COLOR_FN_RE = /(?:oklch|oklab|color-mix|lab|lch|color)\(/gi;
const HAS_UNSUPPORTED_COLOR_RE = /(?:oklch|oklab|color-mix|lab|lch|color)\(/i;

let colorResolverCtx: CanvasRenderingContext2D | null = null;
const resolvedColorCache = new Map<string, string>();

function getColorResolverContext(): CanvasRenderingContext2D | null {
  if (colorResolverCtx) return colorResolverCtx;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 1;
  c.height = 1;
  colorResolverCtx = c.getContext('2d', { willReadFrequently: true });
  return colorResolverCtx;
}

/**
 * Convierte funciones de color modernas (`oklch`, `oklab`, `color-mix`, `color(...)`, etc.)
 * a formato `rgba(r, g, b, a)` compatible con `html2canvas` dentro de `html2pdf.js`.
 */
function resolveCssColorToRgba(expr: string, rootStyles?: CSSStyleDeclaration | null): string {
  const trimmed = expr.trim();
  const cached = resolvedColorCache.get(trimmed);
  if (cached) return cached;

  let expanded = trimmed;
  if (expanded.includes('var(') && rootStyles) {
    expanded = expanded.replace(/var\(\s*(--[a-zA-Z0-9_-]+)\s*(?:,\s*([^)]+))?\)/g, (_m, varName, fallback) => {
      const val = rootStyles.getPropertyValue(varName).trim();
      return val || (fallback ? fallback.trim() : 'transparent');
    });
  }

  if (expanded.includes('var(')) {
    return trimmed;
  }

  const ctx = getColorResolverContext();
  if (!ctx) return trimmed;

  try {
    if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && !CSS.supports('color', expanded)) {
      return trimmed;
    }
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = expanded;
    ctx.fillRect(0, 0, 1, 1);
    const data = ctx.getImageData(0, 0, 1, 1).data;
    const alpha = Number((data[3] / 255).toFixed(4));
    const rgba = alpha === 1 ? `rgb(${data[0]}, ${data[1]}, ${data[2]})` : `rgba(${data[0]}, ${data[1]}, ${data[2]}, ${alpha})`;
    resolvedColorCache.set(trimmed, rgba);
    return rgba;
  } catch {
    return trimmed;
  }
}

/**
 * Reemplaza expresiones con paréntesis balanceados de funciones de color no soportadas por html2canvas.
 */
function replaceUnsupportedColorFunctions(
  input: string,
  rootStyles?: CSSStyleDeclaration | null
): string {
  if (!input || !HAS_UNSUPPORTED_COLOR_RE.test(input)) return input;

  let out = '';
  let idx = 0;
  UNSUPPORTED_COLOR_FN_RE.lastIndex = 0;

  while (idx < input.length) {
    UNSUPPORTED_COLOR_FN_RE.lastIndex = idx;
    const match = UNSUPPORTED_COLOR_FN_RE.exec(input);
    if (!match) {
      out += input.slice(idx);
      break;
    }

    const start = match.index;
    const prevChar = start > 0 ? input[start - 1] : '';
    if (/[a-zA-Z0-9_-]/.test(prevChar)) {
      out += input.slice(idx, start + match[0].length);
      idx = start + match[0].length;
      continue;
    }

    out += input.slice(idx, start);

    let depth = 1;
    let cursor = start + match[0].length;
    while (cursor < input.length && depth > 0) {
      const ch = input[cursor];
      if (ch === '(') depth += 1;
      else if (ch === ')') depth -= 1;
      cursor += 1;
    }

    const fullExpr = input.slice(start, cursor);
    out += resolveCssColorToRgba(fullExpr, rootStyles);
    idx = cursor;
  }

  return out;
}

async function collectDocumentCssText(doc: Document): Promise<string> {
  const chunks: string[] = [];
  const baseUri = doc.baseURI || window.location.href;
  const rootStyles = doc.defaultView?.getComputedStyle(doc.documentElement) ?? null;

  for (const sheet of Array.from(doc.styleSheets)) {
    try {
      const rules = sheet.cssRules;
      if (rules && rules.length > 0) {
        let sheetCss = '';
        for (let i = 0; i < rules.length; i++) {
          sheetCss += rules[i].cssText + '\n';
        }
        if (sheetCss.trim()) {
          chunks.push(replaceUnsupportedColorFunctions(sheetCss, rootStyles));
          continue;
        }
      }
    } catch {
      // Hojas con SecurityError: intentamos fetch si es mismo origen
    }

    if (sheet.href && isSameOriginUrl(sheet.href, baseUri)) {
      try {
        const res = await fetch(sheet.href, { credentials: 'same-origin' });
        if (res.ok) {
          const text = await res.text();
          if (text.trim()) {
            chunks.push(replaceUnsupportedColorFunctions(text, rootStyles));
          }
        }
      } catch {
        // Ignorar errores de red individuales
      }
    }
  }

  const adopted = (doc as Document & { adoptedStyleSheets?: CSSStyleSheet[] }).adoptedStyleSheets;
  if (adopted && adopted.length > 0) {
    for (const sheet of adopted) {
      try {
        const rules = sheet.cssRules;
        if (rules && rules.length > 0) {
          let sheetCss = '';
          for (let i = 0; i < rules.length; i++) {
            sheetCss += rules[i].cssText + '\n';
          }
          if (sheetCss.trim()) {
            chunks.push(replaceUnsupportedColorFunctions(sheetCss, rootStyles));
          }
        }
      } catch {
        // Ignorar hojas inaccesibles
      }
    }
  }

  chunks.push(`
    @page {
      size: A4 landscape;
      margin: 10mm;
    }
  `);

  return chunks.join('\n');
}

const COLOR_STYLE_PROPS: Array<{ css: string; prop: keyof CSSStyleDeclaration }> = [
  { css: 'color', prop: 'color' },
  { css: 'background-color', prop: 'backgroundColor' },
  { css: 'border-top-color', prop: 'borderTopColor' },
  { css: 'border-right-color', prop: 'borderRightColor' },
  { css: 'border-bottom-color', prop: 'borderBottomColor' },
  { css: 'border-left-color', prop: 'borderLeftColor' },
  { css: 'outline-color', prop: 'outlineColor' },
  { css: 'text-decoration-color', prop: 'textDecorationColor' },
  { css: 'fill', prop: 'fill' },
  { css: 'stroke', prop: 'stroke' },
];

function sanitizeComputedColorsInSubtree(clonedDoc: Document, root: HTMLElement): void {
  const view = clonedDoc.defaultView || window;
  const rootStyles = view.getComputedStyle(clonedDoc.documentElement);
  const nodes = [root, ...Array.from(root.querySelectorAll<Element>('*'))];

  for (const el of nodes) {
    if (!(el instanceof HTMLElement || el instanceof SVGElement)) continue;
    const computed = view.getComputedStyle(el);

    for (const item of COLOR_STYLE_PROPS) {
      const val = String(computed[item.prop] || '');
      if (val && HAS_UNSUPPORTED_COLOR_RE.test(val)) {
        const safe = replaceUnsupportedColorFunctions(val, rootStyles);
        el.style.setProperty(item.css, safe);
      }
    }

    const bgImg = computed.backgroundImage;
    if (bgImg && bgImg !== 'none' && HAS_UNSUPPORTED_COLOR_RE.test(bgImg)) {
      el.style.backgroundImage = replaceUnsupportedColorFunctions(bgImg, rootStyles);
    }

    const boxShadow = computed.boxShadow;
    if (boxShadow && boxShadow !== 'none' && HAS_UNSUPPORTED_COLOR_RE.test(boxShadow)) {
      el.style.boxShadow = replaceUnsupportedColorFunctions(boxShadow, rootStyles);
    }
  }
}

function copyComputedStylesFallback(sourceRoot: HTMLElement, targetRoot: HTMLElement): void {
  const view = sourceRoot.ownerDocument?.defaultView || window;
  const rootStyles = view.getComputedStyle(sourceRoot.ownerDocument.documentElement);
  const sourceNodes = [sourceRoot, ...Array.from(sourceRoot.querySelectorAll<Element>('*'))];
  const targetNodes = [targetRoot, ...Array.from(targetRoot.querySelectorAll<Element>('*'))];
  const count = Math.min(sourceNodes.length, targetNodes.length);

  for (let i = 0; i < count; i++) {
    const src = sourceNodes[i];
    const dst = targetNodes[i];
    if (!(dst instanceof HTMLElement)) continue;
    const computed = view.getComputedStyle(src);
    const parts: string[] = [];
    for (let j = computed.length - 1; j >= 0; j--) {
      const prop = computed.item(j);
      if (!prop || prop.startsWith('--') || prop === 'all' || prop === 'd' || prop === 'content') {
        continue;
      }
      let val = computed.getPropertyValue(prop);
      if (!val) continue;
      if (HAS_UNSUPPORTED_COLOR_RE.test(val)) {
        val = replaceUnsupportedColorFunctions(val, rootStyles);
      }
      parts.push(`${prop}:${val}`);
    }
    if (parts.length > 0) {
      dst.style.cssText = parts.join(';') + ';';
    }
  }
}

export interface ExportActaPdfResult {
  fileName: string;
  mergedPdfs: number;
  mergedPages: number;
  skippedPdfs: string[];
  imageStats: ImageLoadStats;
}

/**
 * Genera el PDF del Acta usando `html2canvas-pro` a alta resolución (`scale: 3`, `useCORS: true`)
 * y `jsPDF` en formato A4 horizontal (`landscape`, `mm`, `a4` = 297 x 210 mm),
 * ajustando cada hoja exactamente a una página sin deformar proporciones ni recortar textos.
 */
export async function exportActaPagesToPdf(
  container: HTMLElement,
  numeroRegistro?: string,
  attachedPdfs: ActaPdf[] = []
): Promise<ExportActaPdfResult> {
  const ownerDoc = container.ownerDocument || document;
  await waitForFontsReady(ownerDoc, 2500);
  await waitForNextPaint(2);
  const imageStats = await waitForImagesInContainer(container, 12000);
  await waitForNextPaint(1);

  const pageEls = Array.from(container.querySelectorAll<HTMLElement>('.print-page'));
  if (pageEls.length === 0) {
    throw new Error('No se encontraron páginas del acta para exportar.');
  }

  const fullCssText = await collectDocumentCssText(ownerDoc);
  const baseUri = ownerDoc.baseURI || window.location.href;
  const cleanReg =
    (numeroRegistro || 'SIN_REGISTRO').trim().replace(/[^a-zA-Z0-9_-]/g, '_') ||
    'SIN_REGISTRO';

  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageW = pdf.internal.pageSize.getWidth(); // 297 mm
  const pageH = pdf.internal.pageSize.getHeight(); // 210 mm
  const marginX = 6;
  const marginY = 6;
  const maxW = pageW - marginX * 2; // 285 mm
  const maxH = pageH - marginY * 2; // 198 mm

  for (let i = 0; i < pageEls.length; i++) {
    const pageEl = pageEls[i];
    const captureWidth = 1120;
    const captureHeight = Math.max(pageEl.scrollHeight + 120, 900);

    const canvas = await html2canvas(pageEl, {
      scale: 3,
      useCORS: true,
      allowTaint: false,
      backgroundColor: '#ffffff',
      imageTimeout: 15000,
      scrollX: 0,
      scrollY: 0,
      windowWidth: 1280,
      windowHeight: captureHeight,
      imageSmoothing: true,
      imageSmoothingQuality: 'high',
      logging: false,
      onclone: (clonedDoc: Document, clonedPage: HTMLElement) => {
        // 1. Limpiar scroll, overflow o posicionamiento fijo de ancestros en el clon
        let ancestor: HTMLElement | null = clonedPage.parentElement;
        while (ancestor && ancestor !== clonedDoc.body) {
          ancestor.style.overflow = 'visible';
          ancestor.style.transform = 'none';
          ancestor.style.position = 'static';
          ancestor.style.left = '0';
          ancestor.style.top = '0';
          ancestor.style.width = 'auto';
          ancestor.style.height = 'auto';
          ancestor.style.maxWidth = 'none';
          ancestor.style.maxHeight = 'none';
          ancestor.style.margin = '0';
          ancestor.style.padding = '0';
          ancestor.scrollTop = 0;
          ancestor.scrollLeft = 0;
          ancestor = ancestor.parentElement;
        }

        if (clonedDoc.documentElement) {
          clonedDoc.documentElement.style.backgroundColor = '#ffffff';
          clonedDoc.documentElement.style.overflow = 'visible';
        }
        if (clonedDoc.body) {
          clonedDoc.body.style.margin = '0';
          clonedDoc.body.style.padding = '0';
          clonedDoc.body.style.backgroundColor = '#ffffff';
          clonedDoc.body.style.overflow = 'visible';
          clonedDoc.body.style.width = `${captureWidth}px`;
        }

        // 2. Normalizar dimensiones exactas de hoja A4 horizontal sin sombras ni bordes de pantalla
        clonedPage.style.width = `${captureWidth}px`;
        clonedPage.style.minWidth = `${captureWidth}px`;
        clonedPage.style.maxWidth = `${captureWidth}px`;
        clonedPage.style.minHeight = '750px';
        clonedPage.style.height = 'auto';
        clonedPage.style.margin = '0';
        clonedPage.style.padding = '16px';
        clonedPage.style.border = 'none';
        clonedPage.style.borderRadius = '0';
        clonedPage.style.boxShadow = 'none';
        clonedPage.style.backgroundColor = '#ffffff';
        clonedPage.style.overflow = 'visible';

        // 3. Si el clon perdió hojas de estilo CSS, inyectar CSS recopilado o estilos computados
        const computed = clonedDoc.defaultView?.getComputedStyle(clonedPage);
        if (!computed || computed.display !== 'flex') {
          const head = clonedDoc.head;
          if (head && fullCssText.trim().length > 0) {
            const existingLinks = Array.from(
              head.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet"]')
            );
            for (const link of existingLinks) {
              const href = link.getAttribute('href') || '';
              if (href && isSameOriginUrl(href, baseUri)) {
                link.remove();
              }
            }
            const inlineStyle = clonedDoc.createElement('style');
            inlineStyle.setAttribute('data-html2canvas-css', 'true');
            inlineStyle.textContent = fullCssText;
            head.appendChild(inlineStyle);
          }

          const recomputed = clonedDoc.defaultView?.getComputedStyle(clonedPage);
          if (!recomputed || recomputed.display !== 'flex') {
            copyComputedStylesFallback(pageEl, clonedPage);
            clonedPage.style.width = `${captureWidth}px`;
            clonedPage.style.minWidth = `${captureWidth}px`;
            clonedPage.style.maxWidth = `${captureWidth}px`;
            clonedPage.style.height = 'auto';
            clonedPage.style.margin = '0';
            clonedPage.style.border = 'none';
            clonedPage.style.borderRadius = '0';
            clonedPage.style.boxShadow = 'none';
            clonedPage.style.overflow = 'visible';
          }
        }

        // 4. Asegurar que celdas de tabla e imágenes fotográficas mantengan proporciones y visibilidad
        clonedPage.querySelectorAll<HTMLElement>('td, th').forEach((cell) => {
          cell.style.overflow = 'visible';
        });
        clonedPage.querySelectorAll<HTMLImageElement>('.print-photo-card img').forEach((img) => {
          img.style.width = 'auto';
          img.style.height = 'auto';
          img.style.maxWidth = '100%';
          img.style.objectFit = 'contain';
        });

        sanitizeComputedColorsInSubtree(clonedDoc, clonedPage);
      },
    });

    const ratio = Math.min(maxW / canvas.width, maxH / canvas.height);
    const renderW = canvas.width * ratio;
    const renderH = canvas.height * ratio;
    const offsetX = (pageW - renderW) / 2;
    const offsetY = (pageH - renderH) / 2;

    if (i > 0) {
      pdf.addPage('a4', 'landscape');
    }

    const imgData = canvas.toDataURL('image/png');
    pdf.addImage(imgData, 'PNG', offsetX, offsetY, renderW, renderH, undefined, 'NONE');
  }

  let mergedPdfs = 0;
  let mergedPages = 0;
  const skippedPdfs: string[] = [];
  let finalBytes: Uint8Array;

  if (attachedPdfs.length > 0) {
    const basePdfBuffer = pdf.output('arraybuffer');
    const mergedPdf = await PDFDocument.load(basePdfBuffer);

    for (const pdfItem of attachedPdfs) {
      if (!pdfItem.url) {
        skippedPdfs.push(pdfItem.name);
        continue;
      }

      try {
        let pdfBytes: Uint8Array;
        if (pdfItem.url.startsWith('data:')) {
          pdfBytes = dataUrlToBytes(pdfItem.url);
        } else {
          const res = await fetch(pdfItem.url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          pdfBytes = new Uint8Array(await res.arrayBuffer());
        }

        const attachedDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
        const copiedPages = await mergedPdf.copyPages(attachedDoc, attachedDoc.getPageIndices());
        for (const page of copiedPages) {
          mergedPdf.addPage(page);
        }
        mergedPdfs += 1;
        mergedPages += copiedPages.length;
      } catch {
        skippedPdfs.push(pdfItem.name);
      }
    }

    finalBytes = await mergedPdf.save();
  } else {
    finalBytes = new Uint8Array(pdf.output('arraybuffer'));
  }

  const fileName =
    mergedPdfs > 0 ? `Acta_${cleanReg}_Completo.pdf` : `Acta_${cleanReg}.pdf`;

  downloadPdfBytes(finalBytes, fileName);

  return {
    fileName,
    mergedPdfs,
    mergedPages,
    skippedPdfs,
    imageStats,
  };
}
