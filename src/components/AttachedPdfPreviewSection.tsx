import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Layers,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { ActaPdf } from '../types/acta';
import { dataUrlToBytes, formatBytes } from '../lib/attachmentHelpers';

// Configurar worker local empaquetado por Vite (sin depender de CDN externo)
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type PdfRenderStatus = 'loading' | 'ready' | 'error';

export interface RenderedPdfState {
  status: PdfRenderStatus;
  pageCount: number;
  pageImages: string[];
  mode: 'pages' | 'native';
  errorMessage?: string;
}

interface SingleAttachedPdfViewerProps {
  pdf: ActaPdf;
  index: number;
  total: number;
  blobUrl: string;
  hydrating: boolean;
  onRetryHydrate: (pdf: ActaPdf) => Promise<void>;
  onOpenExpanded: (pdf: ActaPdf) => void;
  onDownload: (pdf: ActaPdf) => void;
  onStateChange: (pdfId: string, state: RenderedPdfState) => void;
}

const MAX_RENDERED_PAGES = 30;
const MAX_PAGE_WIDTH_PX = 1280;

function SingleAttachedPdfViewer({
  pdf,
  index,
  total,
  blobUrl,
  hydrating,
  onRetryHydrate,
  onOpenExpanded,
  onDownload,
  onStateChange,
}: SingleAttachedPdfViewerProps) {
  const [viewMode, setViewMode] = useState<'pages' | 'native'>('pages');
  const [status, setStatus] = useState<PdfRenderStatus>('loading');
  const [pageCount, setPageCount] = useState<number>(0);
  const [renderedCount, setRenderedCount] = useState<number>(0);
  const [pageImages, setPageImages] = useState<string[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);

  const onStateChangeRef = useRef(onStateChange);
  onStateChangeRef.current = onStateChange;

  const pdfUrl = (pdf.url || '').trim();

  useEffect(() => {
    let cancelled = false;
    let activeTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
    let activeDoc: pdfjsLib.PDFDocumentProxy | null = null;

    if (!pdfUrl) {
      if (hydrating) {
        setStatus('loading');
        setErrorMessage(null);
        onStateChangeRef.current(pdf.id, {
          status: 'loading',
          pageCount: 0,
          pageImages: [],
          mode: viewMode,
        });
      } else {
        setStatus('error');
        setErrorMessage('No se encontró el contenido de este PDF en la base de datos.');
        onStateChangeRef.current(pdf.id, {
          status: 'error',
          pageCount: 0,
          pageImages: [],
          mode: viewMode,
          errorMessage: 'Contenido no disponible',
        });
      }
      return;
    }

    if (viewMode === 'native') {
      // El iframe/embed reportará onLoad para pasar a 'ready'
      if (!blobUrl) {
        setStatus('error');
        setErrorMessage('No se pudo preparar la vista nativa del PDF.');
        onStateChangeRef.current(pdf.id, {
          status: 'error',
          pageCount,
          pageImages,
          mode: 'native',
        });
        return;
      }
      setStatus('loading');
      setErrorMessage(null);
      onStateChangeRef.current(pdf.id, {
        status: 'loading',
        pageCount,
        pageImages,
        mode: 'native',
      });
      // Fallback de seguridad en caso de que el navegador no dispare onLoad en blob PDF
      const timer = window.setTimeout(() => {
        if (cancelled) return;
        setStatus('ready');
        onStateChangeRef.current(pdf.id, {
          status: 'ready',
          pageCount,
          pageImages,
          mode: 'native',
        });
      }, 2500);
      return () => {
        cancelled = true;
        window.clearTimeout(timer);
      };
    }

    // Modo visual ('pages'): renderizar páginas con pdfjs-dist para garantizar
    // compatibilidad en escritorio, móviles, iframes e impresión nativa.
    const renderPages = async () => {
      setStatus('loading');
      setErrorMessage(null);
      setPageImages([]);
      setRenderedCount(0);
      onStateChangeRef.current(pdf.id, {
        status: 'loading',
        pageCount: 0,
        pageImages: [],
        mode: 'pages',
      });

      try {
        let rawBytes: Uint8Array;
        if (pdfUrl.startsWith('data:')) {
          rawBytes = dataUrlToBytes(pdfUrl);
        } else {
          const response = await fetch(pdfUrl);
          if (!response.ok) {
            throw new Error(`No se pudo descargar el PDF (HTTP ${response.status}).`);
          }
          rawBytes = new Uint8Array(await response.arrayBuffer());
        }

        if (cancelled) return;

        // Copiar buffer porque pdf.js transfiere el ArrayBuffer al worker
        const workerBytes = new Uint8Array(rawBytes.byteLength);
        workerBytes.set(rawBytes);

        activeTask = pdfjsLib.getDocument({
          data: workerBytes,
          useSystemFonts: true,
        });
        activeDoc = await activeTask.promise;

        if (cancelled) return;

        const totalPages = activeDoc.numPages;
        const limit = Math.min(totalPages, MAX_RENDERED_PAGES);
        setPageCount(totalPages);

        const images: string[] = [];
        for (let pageNum = 1; pageNum <= limit; pageNum++) {
          if (cancelled) return;
          const page = await activeDoc.getPage(pageNum);
          const baseViewport = page.getViewport({ scale: 1 });
          const desiredScale = Math.min(1.6, MAX_PAGE_WIDTH_PX / Math.max(1, baseViewport.width));
          const viewport = page.getViewport({ scale: Math.max(0.75, desiredScale) });

          const canvas = document.createElement('canvas');
          canvas.width = Math.round(viewport.width);
          canvas.height = Math.round(viewport.height);
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            throw new Error('No se pudo inicializar Canvas para renderizar el PDF.');
          }
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          await page.render({
            canvasContext: ctx,
            canvas,
            viewport,
          }).promise;

          if (cancelled) {
            page.cleanup();
            return;
          }

          images.push(canvas.toDataURL('image/jpeg', 0.9));
          page.cleanup();
          // Liberar memoria del canvas temporal
          canvas.width = 0;
          canvas.height = 0;

          setRenderedCount(pageNum);
          setPageImages([...images]);
        }

        if (cancelled) return;
        setStatus('ready');
        onStateChangeRef.current(pdf.id, {
          status: 'ready',
          pageCount: totalPages,
          pageImages: images,
          mode: 'pages',
        });
      } catch (err: unknown) {
        if (cancelled) return;
        const msg =
          err instanceof Error
            ? err.message
            : 'No se pudo renderizar la vista previa visual del PDF.';
        // Si existe blobUrl válido, cambiar automáticamente al visor nativo <iframe>
        if (blobUrl) {
          setErrorMessage(null);
          setViewMode('native');
          return;
        }
        setStatus('error');
        setErrorMessage(msg);
        onStateChangeRef.current(pdf.id, {
          status: 'error',
          pageCount: 0,
          pageImages: [],
          mode: 'pages',
          errorMessage: msg,
        });
      } finally {
        if (activeDoc) {
          activeDoc.cleanup().catch(() => {});
          activeDoc = null;
        }
        if (activeTask) {
          activeTask.destroy().catch(() => {});
          activeTask = null;
        }
      }
    };

    void renderPages();

    return () => {
      cancelled = true;
      if (activeDoc) {
        activeDoc.cleanup().catch(() => {});
        activeDoc = null;
      }
      if (activeTask) {
        activeTask.destroy().catch(() => {});
        activeTask = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdf.id, pdfUrl, hydrating, viewMode, blobUrl]);

  const handleRetryClick = async () => {
    setRetrying(true);
    try {
      await onRetryHydrate(pdf);
    } finally {
      setRetrying(false);
    }
  };

  return (
    <article
      id={`preview-pdf-card-${pdf.id}`}
      className="bg-white border border-[#003366]/25 shadow-sm rounded-md overflow-hidden min-w-[1060px] max-w-[1340px] mx-auto w-full"
    >
      {/* Cabecera del documento adjunto */}
      <div className="bg-[#003366] text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <FileText className="w-4 h-4 text-sky-300 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-bold uppercase tracking-wide truncate" title={pdf.name}>
              Anexo PDF {index + 1} de {total}: {pdf.name}
            </div>
            <div className="text-[10px] text-[#EBF3FA]/80 tabular-nums flex items-center gap-2">
              {pageCount > 0 && (
                <span>
                  {pageCount} página{pageCount > 1 ? 's' : ''}
                </span>
              )}
              {pdf.size ? <span>{formatBytes(pdf.size)}</span> : null}
              <span>Se fusiona automáticamente al descargar el PDF completo</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {blobUrl && (
            <button
              type="button"
              onClick={() => setViewMode((prev) => (prev === 'pages' ? 'native' : 'pages'))}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-white/15 hover:bg-white/25 border border-white/25 rounded transition-colors cursor-pointer"
              title={
                viewMode === 'pages'
                  ? 'Cambiar al visor PDF nativo del navegador'
                  : 'Ver todas las páginas como vista previa continua'
              }
            >
              {viewMode === 'pages' ? (
                <>
                  <Eye className="w-3 h-3" />
                  Visor nativo
                </>
              ) : (
                <>
                  <Layers className="w-3 h-3" />
                  Ver páginas
                </>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenExpanded(pdf)}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-white/15 hover:bg-white/25 border border-white/25 rounded transition-colors cursor-pointer"
            title="Abrir en ventana ampliada"
          >
            <ExternalLink className="w-3 h-3" />
            Ampliar
          </button>
          <button
            type="button"
            onClick={() => onDownload(pdf)}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-[#0066B3] hover:bg-[#0077CC] rounded transition-colors cursor-pointer"
            title="Descargar PDF individual"
          >
            <Download className="w-3 h-3" />
            Descargar
          </button>
        </div>
      </div>

      {/* Cuerpo del visor */}
      <div className="bg-slate-100 p-4">
        {status === 'loading' && viewMode === 'pages' && pageImages.length === 0 && (
          <div className="h-[220px] flex flex-col items-center justify-center gap-2 text-[#003366]">
            <Loader2 className="w-6 h-6 animate-spin text-[#0066B3]" />
            <p className="text-xs font-semibold">
              {hydrating && !pdfUrl
                ? 'Descargando documento PDF desde Cloud Firestore...'
                : pageCount > 0
                  ? `Renderizando página ${renderedCount + 1} de ${Math.min(pageCount, MAX_RENDERED_PAGES)}...`
                  : 'Preparando vista previa del documento PDF...'}
            </p>
          </div>
        )}

        {viewMode === 'pages' && pageImages.length > 0 && (
          <div className="flex flex-col items-center gap-4">
            {pageImages.map((imgSrc, pageIdx) => (
              <div
                key={`${pdf.id}-p-${pageIdx + 1}`}
                className="w-full max-w-[1040px] bg-white border border-slate-300 shadow-xs rounded-xs overflow-hidden"
              >
                <div className="bg-[#F8FBFE] border-b border-slate-200 px-3 py-1 flex items-center justify-between text-[10px] text-[#003366] font-semibold tabular-nums">
                  <span className="truncate">{pdf.name}</span>
                  <span>
                    Página {pageIdx + 1} de {pageCount || pageImages.length}
                  </span>
                </div>
                <img
                  src={imgSrc}
                  alt={`${pdf.name} — Página ${pageIdx + 1}`}
                  crossOrigin="anonymous"
                  className="w-full h-auto block bg-white"
                />
              </div>
            ))}
            {status === 'loading' && (
              <div className="flex items-center gap-2 py-2 text-xs font-semibold text-[#003366]">
                <Loader2 className="w-4 h-4 animate-spin text-[#0066B3]" />
                Renderizando página {renderedCount + 1} de {Math.min(pageCount, MAX_RENDERED_PAGES)}...
              </div>
            )}
            {pageCount > MAX_RENDERED_PAGES && (
              <div className="text-xs text-slate-600 bg-white border border-slate-300 rounded px-3 py-2">
                Se muestran las primeras {MAX_RENDERED_PAGES} páginas en la vista previa. Al descargar el PDF completo se incluirán las {pageCount} páginas originales.
              </div>
            )}
          </div>
        )}

        {viewMode === 'native' && blobUrl && (
          <div className="relative bg-white border border-slate-300 rounded-xs overflow-hidden">
            {status === 'loading' && (
              <div className="absolute inset-0 z-10 bg-white/80 flex items-center justify-center gap-2 text-xs font-semibold text-[#003366]">
                <Loader2 className="w-4 h-4 animate-spin text-[#0066B3]" />
                Cargando visor PDF nativo...
              </div>
            )}
            <iframe
              src={`${blobUrl}#toolbar=1&navpanes=0&view=FitH`}
              title={`Respaldo PDF: ${pdf.name}`}
              className="w-full h-[680px] border-0 bg-white block"
              onLoad={() => {
                setStatus('ready');
                onStateChangeRef.current(pdf.id, {
                  status: 'ready',
                  pageCount,
                  pageImages,
                  mode: 'native',
                });
              }}
              onError={() => {
                setStatus('error');
                setErrorMessage('El navegador no pudo mostrar este PDF incrustado.');
                onStateChangeRef.current(pdf.id, {
                  status: 'error',
                  pageCount,
                  pageImages,
                  mode: 'native',
                  errorMessage: 'Error en iframe PDF',
                });
              }}
            />
          </div>
        )}

        {status === 'error' && (
          <div className="py-10 px-4 flex flex-col items-center justify-center gap-2.5 text-center bg-white border border-red-200 rounded">
            <AlertCircle className="w-6 h-6 text-[#B91C1C]" />
            <p className="text-xs font-bold text-[#002244]">
              No se pudo previsualizar {pdf.name}
            </p>
            {errorMessage && (
              <p className="text-[11px] text-slate-600 max-w-md">{errorMessage}</p>
            )}
            <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
              <button
                type="button"
                disabled={retrying}
                onClick={handleRetryClick}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#003366] bg-[#EBF3FA] hover:bg-[#dce9f5] border border-[#0066B3]/30 rounded cursor-pointer disabled:opacity-60"
              >
                {retrying ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                Reintentar carga
              </button>
              {blobUrl && (
                <button
                  type="button"
                  onClick={() => onDownload(pdf)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0066B3] hover:bg-[#0077CC] rounded cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Descargar PDF
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </article>
  );
}

interface AttachedPdfPreviewSectionProps {
  pdfs: ActaPdf[];
  getBlobUrl: (pdf: ActaPdf) => string;
  hydrating: boolean;
  onRetryHydrate: (pdf: ActaPdf) => Promise<void>;
  onOpenExpanded: (pdf: ActaPdf) => void;
  onDownload: (pdf: ActaPdf) => void;
  onStateChange: (pdfId: string, state: RenderedPdfState) => void;
}

export function AttachedPdfPreviewSection({
  pdfs,
  getBlobUrl,
  hydrating,
  onRetryHydrate,
  onOpenExpanded,
  onDownload,
  onStateChange,
}: AttachedPdfPreviewSectionProps) {
  if (!pdfs || pdfs.length === 0) return null;

  return (
    <section className="mt-6 flex flex-col gap-5">
      <div className="min-w-[1060px] max-w-[1340px] mx-auto w-full flex items-center gap-3 px-1">
        <div className="h-px flex-1 bg-[#003366]/25" />
        <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#003366] bg-[#EBF3FA] border border-[#0066B3]/30 px-3 py-1 rounded">
          <FileText className="w-3.5 h-3.5 text-[#B91C1C]" />
          Documentos PDF de Respaldo Adjuntos ({pdfs.length})
        </span>
        <div className="h-px flex-1 bg-[#003366]/25" />
      </div>

      {pdfs.map((pdf, idx) => (
        <SingleAttachedPdfViewer
          key={pdf.id}
          pdf={pdf}
          index={idx}
          total={pdfs.length}
          blobUrl={getBlobUrl(pdf)}
          hydrating={hydrating}
          onRetryHydrate={onRetryHydrate}
          onOpenExpanded={onOpenExpanded}
          onDownload={onDownload}
          onStateChange={onStateChange}
        />
      ))}
    </section>
  );
}
