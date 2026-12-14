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

/**
 * Recopila todas las reglas CSS activas del documento actual (etiquetas <style>,
 * <link rel="stylesheet"> del mismo origen y adoptedStyleSheets) para
 * garantizar que el iframe clonado de html2canvas aplique el 100% de Tailwind CSS.
 */
async function collectDocumentCssText(doc: Document): Promise<string> {
  const chunks: string[] = [];
  const baseUri = doc.baseURI || window.location.href;

  for (const sheet of Array.from(doc.styleSheets)) {
    try {
      const rules = sheet.cssRules;
      if (rules && rules.length > 0) {
        let sheetCss = '';
        for (let i = 0; i < rules.length; i++) {
          sheetCss += rules[i].cssText + '\n';
        }
        if (sheetCss.trim()) {
          chunks.push(sheetCss);
          continue;
        }
      }
    } catch {
      // SecurityError en hojas externas o bloqueadas: intentamos fetch si es mismo origen
    }

    if (sheet.href && isSameOriginUrl(sheet.href, baseUri)) {
      try {
        const res = await fetch(sheet.href, { credentials: 'same-origin' });
        if (res.ok) {
          const text = await res.text();
          if (text.trim()) chunks.push(text);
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
          if (sheetCss.trim()) chunks.push(sheetCss);
        }
      } catch {
        // Ignorar hojas inaccesibles
      }
    }
  }

  chunks.push(`
    @page {
      size: A4 landscape;
      margin: 7mm 8mm;
    }
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      background: #ffffff !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
  `);

  return chunks.join('\n');
}

/**
 * Respaldo de seguridad: si en algún navegador las hojas clonadas no resolvieran
 * `display: flex` en `.print-page`, copia los estilos computados del árbol vivo.
 */
function copyComputedStyleFallback(sourceRoot: HTMLElement, targetRoot: HTMLElement): void {
  const view = sourceRoot.ownerDocument?.defaultView || window;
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
      const val = computed.getPropertyValue(prop);
      if (val) parts.push(`${prop}:${val}`);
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
 * Captura visualmente las páginas `.print-page` del contenedor de vista previa
 * en formato A4 horizontal (`landscape`, `scale: 2`) con estilos CSS completos,
 * fusiona al final los PDFs de respaldo adjuntos si existen y descarga el PDF.
 */
export async function exportActaPagesToPdf(
  container: HTMLElement,
  numeroRegistro?: string,
  attachedPdfs: ActaPdf[] = []
): Promise<ExportActaPdfResult> {
  const ownerDoc = container.ownerDocument || document;
  await waitForFontsReady(ownerDoc, 2500);
  await waitForNextPaint(2);
  const imageStats = await waitForImagesInContainer(container, 10000);
  await waitForNextPaint(1);

  const pageEls = Array.from(container.querySelectorAll<HTMLElement>('.print-page'));
  if (pageEls.length === 0) {
    throw new Error('No se encontraron páginas del acta para exportar.');
  }

  const fullCssText = await collectDocumentCssText(ownerDoc);
  const baseUri = ownerDoc.baseURI || window.location.href;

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
    const measuredWidth = Math.round(pageEl.getBoundingClientRect().width) || pageEl.scrollWidth;
    const captureWidth = Math.max(1120, measuredWidth || 1120);
    const captureWindowHeight = Math.max(900, Math.ceil(pageEl.scrollHeight) + 120);

    const canvas = await html2canvas(pageEl, {
      scale: 2,
      useCORS: true,
      allowTaint: false,
      imageTimeout: 10000,
      backgroundColor: '#ffffff',
      scrollX: 0,
      scrollY: 0,
      windowWidth: captureWidth,
      windowHeight: captureWindowHeight,
      logging: false,
      onclone: (clonedDoc, clonedElement) => {
        const head = clonedDoc.head;
        if (head && fullCssText.trim().length > 0) {
          // Reemplazar hojas del mismo origen por CSS inline para evitar fallos de carga en about:blank
          const existingLinks = Array.from(
            head.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet"]')
          );
          for (const link of existingLinks) {
            const href = link.getAttribute('href') || '';
            if (href && isSameOriginUrl(href, baseUri)) {
              link.remove();
            }
          }
          const existingStyles = Array.from(head.querySelectorAll('style'));
          for (const st of existingStyles) {
            st.remove();
          }

          const inlineStyle = clonedDoc.createElement('style');
          inlineStyle.setAttribute('data-pdf-export-css', 'true');
          inlineStyle.textContent = fullCssText;
          head.appendChild(inlineStyle);
        }

        // Aislar la página clonada en un escenario limpio en (0, 0) con ancho horizontal fijo
        const docEl = clonedDoc.documentElement;
        const body = clonedDoc.body;
        if (docEl) {
          docEl.style.margin = '0';
          docEl.style.padding = '0';
          docEl.style.width = `${captureWidth}px`;
          docEl.style.minWidth = `${captureWidth}px`;
          docEl.style.height = 'auto';
          docEl.style.minHeight = '0';
          docEl.style.background = '#ffffff';
          docEl.style.overflow = 'visible';
        }

        if (body) {
          body.style.margin = '0';
          body.style.padding = '0';
          body.style.width = `${captureWidth}px`;
          body.style.minWidth = `${captureWidth}px`;
          body.style.height = 'auto';
          body.style.minHeight = '0';
          body.style.background = '#ffffff';
          body.style.overflow = 'visible';

          for (const child of Array.from(body.children)) {
            if (child instanceof HTMLElement) {
              child.style.display = 'none';
            }
          }

          const stage = clonedDoc.createElement('div');
          stage.id = 'pdf-capture-stage';
          stage.style.position = 'relative';
          stage.style.left = '0';
          stage.style.top = '0';
          stage.style.width = `${captureWidth}px`;
          stage.style.minWidth = `${captureWidth}px`;
          stage.style.margin = '0';
          stage.style.padding = '0';
          stage.style.background = '#ffffff';
          stage.style.opacity = '1';
          stage.style.visibility = 'visible';
          stage.style.overflow = 'visible';

          stage.appendChild(clonedElement);
          body.appendChild(stage);
        }

        clonedElement.style.position = 'relative';
        clonedElement.style.left = 'auto';
        clonedElement.style.top = 'auto';
        clonedElement.style.width = `${captureWidth}px`;
        clonedElement.style.minWidth = `${captureWidth}px`;
        clonedElement.style.maxWidth = `${captureWidth}px`;
        clonedElement.style.minHeight = '760px';
        clonedElement.style.margin = '0';
        clonedElement.style.boxShadow = 'none';
        clonedElement.style.borderRadius = '0';
        clonedElement.style.transform = 'none';
        clonedElement.style.opacity = '1';
        clonedElement.style.visibility = 'visible';
        clonedElement.style.backgroundColor = '#ffffff';

        const computed = clonedDoc.defaultView?.getComputedStyle(clonedElement);
        if (!computed || computed.display !== 'flex') {
          copyComputedStyleFallback(pageEl, clonedElement);
          clonedElement.style.width = `${captureWidth}px`;
          clonedElement.style.minWidth = `${captureWidth}px`;
          clonedElement.style.maxWidth = `${captureWidth}px`;
          clonedElement.style.margin = '0';
          clonedElement.style.boxShadow = 'none';
          clonedElement.style.borderRadius = '0';
        }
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
    pdf.addImage(imgData, 'PNG', offsetX, offsetY, renderW, renderH, undefined, 'FAST');
  }

  const cleanReg =
    (numeroRegistro || 'SIN_REGISTRO').trim().replace(/[^a-zA-Z0-9_-]/g, '_') ||
    'SIN_REGISTRO';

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
