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

export interface ExportActaPdfResult {
  fileName: string;
  mergedPdfs: number;
  mergedPages: number;
  skippedPdfs: string[];
  imageStats: ImageLoadStats;
}

/**
 * Captura todas las páginas `.print-page` del Acta (encabezado, ítems, fotos y firmas),
 * fusiona al final todas las páginas de los PDFs de respaldo adjuntos usando `pdf-lib`
 * y descarga el PDF unificado (ej. Acta_AD0001_Completo.pdf).
 */
export async function exportActaPagesToPdf(
  container: HTMLElement,
  numeroRegistro?: string,
  attachedPdfs: ActaPdf[] = []
): Promise<ExportActaPdfResult> {
  await waitForNextPaint(2);
  const imageStats = await waitForImagesInContainer(container, 10000);
  await waitForNextPaint(1);

  const pageEls = Array.from(container.querySelectorAll<HTMLElement>('.print-page'));
  if (pageEls.length === 0) {
    throw new Error('No se encontraron páginas del acta para exportar.');
  }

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
    const canvas = await html2canvas(pageEl, {
      scale: 2,
      useCORS: true,
      allowTaint: false,
      imageTimeout: 10000,
      backgroundColor: '#ffffff',
      width: pageEl.scrollWidth || 1120,
      windowWidth: pageEl.scrollWidth || 1120,
      logging: false,
    });

    const ratio = Math.min(maxW / canvas.width, maxH / canvas.height);
    const renderW = canvas.width * ratio;
    const renderH = canvas.height * ratio;
    const offsetX = (pageW - renderW) / 2;
    const offsetY = marginY;

    if (i > 0) {
      pdf.addPage('a4', 'landscape');
    }

    const imgData = canvas.toDataURL('image/jpeg', 0.96);
    pdf.addImage(imgData, 'JPEG', offsetX, offsetY, renderW, renderH, undefined, 'FAST');
  }

  const basePdfBuffer = pdf.output('arraybuffer');
  const mergedPdf = await PDFDocument.load(basePdfBuffer);

  let mergedPdfs = 0;
  let mergedPages = 0;
  const skippedPdfs: string[] = [];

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

  const finalBytes = await mergedPdf.save();
  const cleanReg = (numeroRegistro || 'SIN_REGISTRO')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_') || 'SIN_REGISTRO';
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
