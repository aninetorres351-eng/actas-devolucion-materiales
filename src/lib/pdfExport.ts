import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import { PDFDocument } from 'pdf-lib';
import type { ActaPdf } from '../types/acta';

async function waitForImages(container: HTMLElement): Promise<void> {
  const imgs = Array.from(container.querySelectorAll('img'));
  await Promise.all(
    imgs.map((img) => {
      if (img.complete && img.naturalWidth > 0) {
        return typeof img.decode === 'function' ? img.decode().catch(() => {}) : Promise.resolve();
      }
      return new Promise<void>((resolve) => {
        const done = () => resolve();
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
        setTimeout(done, 4000);
      });
    })
  );
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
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
  await waitForImages(container);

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
      allowTaint: true,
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
        pdfBytes = dataUrlToUint8Array(pdfItem.url);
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
  };
}
