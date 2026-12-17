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

export interface ExportActaPdfResult {
  fileName: string;
  pagesCount: number;
  mergedPdfs: number;
  mergedPages: number;
  skippedPdfs: string[];
  imageStats: ImageLoadStats;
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

async function waitForFontsReady(doc: Document, timeoutMs = 2500): Promise<void> {
  const fonts = (doc as Document & { fonts?: FontFaceSet }).fonts;
  if (!fonts || !fonts.ready) return;
  await Promise.race([
    fonts.ready.catch(() => {}),
    new Promise<void>((resolve) => window.setTimeout(resolve, timeoutMs)),
  ]);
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
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);
}

/**
 * Aplica dimensiones proporcionales exactas a las imágenes clonadas para que html2canvas
 * jamás estire o aplaste fotografías, firmas ni logos.
 */
function lockProportionalImageSizes(sourcePage: HTMLElement, clonedPage: HTMLElement): void {
  const srcImgs = Array.from(sourcePage.querySelectorAll('img'));
  const dstImgs = Array.from(clonedPage.querySelectorAll('img'));
  const count = Math.min(srcImgs.length, dstImgs.length);

  for (let idx = 0; idx < count; idx++) {
    const srcImg = srcImgs[idx];
    const dstImg = dstImgs[idx];
    const natW = srcImg.naturalWidth || dstImg.naturalWidth;
    const natH = srcImg.naturalHeight || dstImg.naturalHeight;
    if (!natW || !natH) continue;

    const isPhoto = Boolean(dstImg.closest('.print-photo-card'));
    const isSig = Boolean(dstImg.closest('.print-signatures-block'));

    const rect = srcImg.getBoundingClientRect();
    let targetW = rect.width;
    let targetH = rect.height;

    if (isPhoto) {
      const computedMaxH = parseFloat(window.getComputedStyle(srcImg).maxHeight);
      const maxH = Number.isFinite(computedMaxH) && computedMaxH > 0 ? computedMaxH : 135;
      const parentRectW = srcImg.parentElement?.getBoundingClientRect().width || 260;
      const maxW = Math.max(120, Math.floor(parentRectW));
      const ratio = Math.min(maxW / natW, maxH / natH, 1);
      targetW = Math.max(1, Math.round(natW * ratio));
      targetH = Math.max(1, Math.round(natH * ratio));
    } else if (isSig) {
      const maxW = 220;
      const maxH = 38;
      const ratio = Math.min(maxW / natW, maxH / natH, 1);
      targetW = Math.max(1, Math.round(natW * ratio));
      targetH = Math.max(1, Math.round(natH * ratio));
    } else if (targetW > 0 && targetH > 0) {
      const ratio = Math.min(targetW / natW, targetH / natH);
      targetW = Math.max(1, Math.round(natW * ratio));
      targetH = Math.max(1, Math.round(natH * ratio));
    }

    if (targetW > 0 && targetH > 0) {
      dstImg.style.width = `${targetW}px`;
      dstImg.style.height = `${targetH}px`;
      dstImg.style.maxWidth = 'none';
      dstImg.style.maxHeight = 'none';
      dstImg.style.objectFit = 'contain';
      dstImg.style.display = 'block';
      if (isSig || isPhoto) {
        dstImg.style.marginLeft = 'auto';
        dstImg.style.marginRight = 'auto';
      }
    }
  }
}

export interface PdfPagePlacement {
  x: number;
  y: number;
  width: number;
  height: number;
}

const DEFAULT_A4_LANDSCAPE_PLACEMENT: PdfPagePlacement = {
  x: 5,
  y: 5,
  width: 287,
  height: 200,
};

/**
 * Genera y descarga el PDF del Acta directamente usando `html2canvas-pro` (`scale: 2`, `useCORS: true`)
 * y `jsPDF` en formato A4 horizontal (`297 x 210 mm`), ocupando casi todo el ancho de la hoja
 * (`x = 5mm, y = 5mm, width = 287mm, height = 200mm`) y respetando cada `.print-page` sin hojas en blanco extra.
 */
export async function exportActaPagesToPdf(
  container: HTMLElement,
  numeroRegistro?: string,
  attachedPdfs: ActaPdf[] = [],
  onProgress?: (stage: string) => void,
  pagePlacement: PdfPagePlacement = DEFAULT_A4_LANDSCAPE_PLACEMENT
): Promise<ExportActaPdfResult> {
  const ownerDoc = container.ownerDocument || document;
  onProgress?.('Preparando fuentes e imágenes...');
  await waitForFontsReady(ownerDoc, 2500);
  await waitForNextPaint(2);
  const imageStats = await waitForImagesInContainer(container, 12000);
  await waitForNextPaint(1);

  const pageEls = Array.from(container.querySelectorAll<HTMLElement>('.print-page'));
  if (pageEls.length === 0) {
    throw new Error('No se encontraron páginas del acta para generar el PDF.');
  }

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
  const boxX = pagePlacement.x; // 5 mm
  const boxY = pagePlacement.y; // 5 mm
  const boxW = pagePlacement.width; // 287 mm
  const boxH = pagePlacement.height; // 200 mm

  for (let i = 0; i < pageEls.length; i++) {
    onProgress?.(`Generando hoja ${i + 1} de ${pageEls.length}...`);
    const pageEl = pageEls[i];
    const captureWidth = 1122;

    const canvas = await html2canvas(pageEl, {
      scale: 2,
      useCORS: true,
      allowTaint: false,
      backgroundColor: '#ffffff',
      imageTimeout: 15000,
      scrollX: 0,
      scrollY: 0,
      windowWidth: 1280,
      logging: false,
      onclone: (clonedDoc: Document, clonedPage: HTMLElement) => {
        // 1. Limpiar contenedores padre para evitar recortes de scroll/overflow
        let ancestor: HTMLElement | null = clonedPage.parentElement;
        while (ancestor && ancestor !== clonedDoc.body) {
          ancestor.style.overflow = 'visible';
          ancestor.style.transform = 'none';
          ancestor.style.position = 'static';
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

        // 2. Normalizar la hoja capturada a proporción A4 horizontal exacta (1122px × 793px)
        clonedPage.style.width = `${captureWidth}px`;
        clonedPage.style.minWidth = `${captureWidth}px`;
        clonedPage.style.maxWidth = `${captureWidth}px`;
        clonedPage.style.minHeight = '740px';
        clonedPage.style.height = 'auto';
        clonedPage.style.margin = '0';
        clonedPage.style.padding = '6px';
        clonedPage.style.border = 'none';
        clonedPage.style.borderRadius = '0';
        clonedPage.style.boxShadow = 'none';
        clonedPage.style.backgroundColor = '#ffffff';
        clonedPage.style.overflow = 'visible';

        // 3. Evitar recortes verticales en barra CC/AREA, celdas de tabla y firmas
        clonedPage
          .querySelectorAll<HTMLElement>(
            '.print-cc-bar, .print-cc-bar *, td, th, tr, .print-signatures-block, .print-signatures-block *'
          )
          .forEach((el) => {
            el.style.overflow = 'visible';
            if (el.tagName !== 'IMG') {
              el.style.height = 'auto';
            }
          });

        // 4. Asegurar proporciones reales de fotos, firmas y logos
        lockProportionalImageSizes(pageEl, clonedPage);
      },
    });

    const canvasRatio = canvas.width / canvas.height;
    const boxRatio = boxW / boxH;

    let renderW = boxW;
    let renderH = boxH;
    let offsetX = boxX;
    const offsetY = boxY;

    // Si el contenido creció verticalmente por textos muy largos, ajustar proporcionalmente dentro de 287×200mm
    if (canvasRatio < boxRatio * 0.96) {
      const ratio = Math.min(boxW / canvas.width, boxH / canvas.height);
      renderW = canvas.width * ratio;
      renderH = canvas.height * ratio;
      offsetX = (pageW - renderW) / 2;
    }

    if (i > 0) {
      pdf.addPage('a4', 'landscape');
    }

    const imgData = canvas.toDataURL('image/png');
    pdf.addImage(imgData, 'PNG', offsetX, offsetY, renderW, renderH, undefined, 'FAST');
  }

  let mergedPdfs = 0;
  let mergedPages = 0;
  const skippedPdfs: string[] = [];
  let finalBytes: Uint8Array;

  if (attachedPdfs.length > 0) {
    onProgress?.('Adjuntando respaldos PDF...');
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
    pagesCount: pageEls.length,
    mergedPdfs,
    mergedPages,
    skippedPdfs,
    imageStats,
  };
}
