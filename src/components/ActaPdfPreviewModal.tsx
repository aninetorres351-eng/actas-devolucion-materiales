import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Printer,
  X,
} from 'lucide-react';
import type { ActaDevolucion, ActaPdf } from '../types/acta';
import {
  dataUrlToBlobUrl,
  fetchSingleAdjuntoDataUrl,
  hydrateActaAttachments,
  triggerAttachmentDownload,
} from '../lib/attachmentHelpers';
import {
  exportActaPagesToPdf,
  waitForImagesInContainer,
  waitForNextPaint,
} from '../lib/pdfExport';
import { ActaPrintPages, buildPaginatedPages } from './ActaPrintPages';
import {
  AttachedPdfPreviewSection,
  type RenderedPdfState,
} from './AttachedPdfPreviewSection';

interface ActaPdfPreviewModalProps {
  acta: ActaDevolucion;
  customLogoUrl?: string | null;
  customPluspetrolLogoUrl?: string | null;
  onClose: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
  onActaHydrated?: (hydrated: ActaDevolucion) => void;
}

/**
 * Fusiona un nuevo objeto `acta` entrante preservando cualquier URL de foto/PDF
 * que ya haya sido hidratada previamente en memoria para el mismo acta.
 */
function mergePreservingHydratedUrls(
  incoming: ActaDevolucion,
  previous: ActaDevolucion
): ActaDevolucion {
  if (!previous || (incoming.id && previous.id && incoming.id !== previous.id)) {
    return incoming;
  }

  const prevFotoUrls = new Map<string, string>();
  for (const f of previous.fotos || []) {
    if (f.url) prevFotoUrls.set(f.id, f.url);
  }
  const prevPdfUrls = new Map<string, string>();
  for (const p of previous.pdfs || []) {
    if (p.url) prevPdfUrls.set(p.id, p.url);
  }

  return {
    ...incoming,
    fotos: (incoming.fotos || []).map((f) => ({
      ...f,
      url: f.url || prevFotoUrls.get(f.id) || '',
    })),
    pdfs: (incoming.pdfs || []).map((p) => ({
      ...p,
      url: p.url || prevPdfUrls.get(p.id) || '',
    })),
  };
}

function hasMissingAttachmentUrls(target: ActaDevolucion): boolean {
  return (
    Boolean(target.id) &&
    ((target.fotos || []).some((f) => !f.url) ||
      (target.pdfs || []).some((p) => !p.url))
  );
}

export function ActaPdfPreviewModal({
  acta,
  customLogoUrl,
  customPluspetrolLogoUrl,
  onClose,
  onNotify,
  onActaHydrated,
}: ActaPdfPreviewModalProps) {
  const [displayActa, setDisplayActa] = useState<ActaDevolucion>(acta);
  const [hydrating, setHydrating] = useState<boolean>(() => hasMissingAttachmentUrls(acta));
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportStage, setExportStage] = useState<string>('Generando PDF...');
  const [preparingPrint, setPreparingPrint] = useState(false);
  const [printBlockedNotice, setPrintBlockedNotice] = useState<string | null>(null);
  const [busyPdfId, setBusyPdfId] = useState<string | null>(null);
  const [imageTick, setImageTick] = useState(0);
  const [pdfRenderStates, setPdfRenderStates] = useState<Record<string, RenderedPdfState>>({});
  const [expandedPdf, setExpandedPdf] = useState<{
    id: string;
    name: string;
    blobUrl: string;
  } | null>(null);

  const previewScrollRef = useRef<HTMLDivElement | null>(null);
  const previewPagesRef = useRef<HTMLDivElement | null>(null);
  const printRootRef = useRef<HTMLDivElement | null>(null);

  // Refs estables para evitar re-ejecutar efectos por funciones inline del padre
  const onActaHydratedRef = useRef(onActaHydrated);
  onActaHydratedRef.current = onActaHydrated;

  const displayActaRef = useRef<ActaDevolucion>(displayActa);
  displayActaRef.current = displayActa;

  const pdfRenderStatesRef = useRef<Record<string, RenderedPdfState>>(pdfRenderStates);
  pdfRenderStatesRef.current = pdfRenderStates;

  const hydrationPromiseRef = useRef<Promise<ActaDevolucion> | null>(null);
  const mountedRef = useRef(true);

  // Caché de Blob URLs creados con URL.createObjectURL:
  // se mantienen vivos durante toda la sesión del modal y se revocan ÚNICAMENTE al cerrarlo.
  const blobUrlCacheRef = useRef<Map<string, string>>(new Map());

  const getOrCreatePdfBlobUrl = useCallback((pdf: ActaPdf): string => {
    const rawUrl = (pdf.url || '').trim();
    if (!rawUrl) return '';
    if (!rawUrl.startsWith('data:')) {
      // URL externa (https:// o blob: ya administrado fuera del modal): no duplicar ni revocar
      return rawUrl;
    }

    const cacheKey = `${pdf.id}::${rawUrl.length}::${rawUrl.slice(0, 64)}`;
    const existing = blobUrlCacheRef.current.get(cacheKey);
    if (existing) return existing;

    try {
      const created = dataUrlToBlobUrl(rawUrl, 'application/pdf');
      blobUrlCacheRef.current.set(cacheKey, created);
      return created;
    } catch {
      return '';
    }
  }, []);

  // Limpieza exclusiva al desmontar (cerrar) el modal
  useEffect(() => {
    mountedRef.current = true;
    const cache = blobUrlCacheRef.current;

    return () => {
      mountedRef.current = false;
      cache.forEach((blobUrl) => {
        try {
          URL.revokeObjectURL(blobUrl);
        } catch {
          // Ignorar errores de revocación
        }
      });
      cache.clear();
      document.body.classList.remove('printing-preview-modal');
    };
  }, []);

  // Cerrar con tecla Escape (primero el visor ampliado si está abierto)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (expandedPdf) {
        setExpandedPdf(null);
      } else {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [expandedPdf, onClose]);

  // Hidratación completa (con respaldo individual si algún adjunto quedó vacío)
  const runHydration = useCallback(async (source: ActaDevolucion): Promise<ActaDevolucion> => {
    if (!hasMissingAttachmentUrls(source)) {
      return source;
    }

    let hydrated = source;
    try {
      hydrated = await hydrateActaAttachments(source);
    } catch {
      // Fallback: intentar recuperar adjuntos uno por uno si falló el listado masivo
      hydrated = source;
    }

    if (hydrated.id) {
      const stillMissingFotos = (hydrated.fotos || []).filter((f) => !f.url);
      const stillMissingPdfs = (hydrated.pdfs || []).filter((p) => !p.url);

      if (stillMissingFotos.length > 0 || stillMissingPdfs.length > 0) {
        const fetchedFotos = await Promise.all(
          stillMissingFotos.map(async (f) => {
            try {
              const url = await fetchSingleAdjuntoDataUrl(hydrated.id!, f.id);
              return [f.id, url || ''] as const;
            } catch {
              return [f.id, ''] as const;
            }
          })
        );
        const fetchedPdfs = await Promise.all(
          stillMissingPdfs.map(async (p) => {
            try {
              const url = await fetchSingleAdjuntoDataUrl(hydrated.id!, p.id);
              return [p.id, url || ''] as const;
            } catch {
              return [p.id, ''] as const;
            }
          })
        );

        const fotoMap = new Map(fetchedFotos);
        const pdfMap = new Map(fetchedPdfs);

        hydrated = {
          ...hydrated,
          fotos: (hydrated.fotos || []).map((f) => ({
            ...f,
            url: f.url || fotoMap.get(f.id) || '',
          })),
          pdfs: (hydrated.pdfs || []).map((p) => ({
            ...p,
            url: p.url || pdfMap.get(p.id) || '',
          })),
        };
      }
    }

    return hydrated;
  }, []);

  // Hidratar automáticamente al abrir o cambiar de acta
  useEffect(() => {
    let cancelled = false;

    const merged = mergePreservingHydratedUrls(acta, displayActaRef.current);
    setDisplayActa(merged);
    displayActaRef.current = merged;

    if (!hasMissingAttachmentUrls(merged)) {
      setHydrating(false);
      return;
    }

    setHydrating(true);
    const promise = runHydration(merged);
    hydrationPromiseRef.current = promise;

    promise
      .then((hydrated) => {
        if (cancelled || !mountedRef.current) return;
        const finalActa = mergePreservingHydratedUrls(hydrated, displayActaRef.current);
        setDisplayActa(finalActa);
        displayActaRef.current = finalActa;
        if (finalActa !== acta) {
          const gainedAnyUrl =
            (finalActa.fotos || []).some(
              (f, idx) => Boolean(f.url) && !acta.fotos?.[idx]?.url
            ) ||
            (finalActa.pdfs || []).some(
              (p, idx) => Boolean(p.url) && !acta.pdfs?.[idx]?.url
            );
          if (gainedAnyUrl) {
            onActaHydratedRef.current?.(finalActa);
          }
        }
      })
      .finally(() => {
        if (hydrationPromiseRef.current === promise) {
          hydrationPromiseRef.current = null;
        }
        if (!cancelled && mountedRef.current) {
          setHydrating(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [acta, runHydration]);

  const ensureFullyHydrated = useCallback(async (): Promise<ActaDevolucion> => {
    if (hydrationPromiseRef.current) {
      await hydrationPromiseRef.current.catch(() => {});
    }
    const current = displayActaRef.current;
    if (!hasMissingAttachmentUrls(current)) {
      return current;
    }
    setHydrating(true);
    try {
      const hydrated = await runHydration(current);
      if (mountedRef.current) {
        const finalActa = mergePreservingHydratedUrls(hydrated, displayActaRef.current);
        setDisplayActa(finalActa);
        displayActaRef.current = finalActa;
        return finalActa;
      }
      return hydrated;
    } finally {
      if (mountedRef.current) {
        setHydrating(false);
      }
    }
  }, [runHydration]);

  const handlePdfStateChange = useCallback((pdfId: string, state: RenderedPdfState) => {
    setPdfRenderStates((prev) => ({
      ...prev,
      [pdfId]: state,
    }));
  }, []);

  const waitForBackupPdfsSettled = useCallback(
    async (pdfs: ActaPdf[], timeoutMs = 15000): Promise<void> => {
      if (pdfs.length === 0) return;

      const isAllSettled = () =>
        pdfs.every((p) => {
          const st = pdfRenderStatesRef.current[p.id];
          return st && (st.status === 'ready' || st.status === 'error');
        });

      if (isAllSettled()) return;

      const start = Date.now();
      await new Promise<void>((resolve) => {
        const interval = window.setInterval(() => {
          if (isAllSettled() || Date.now() - start >= timeoutMs || !mountedRef.current) {
            window.clearInterval(interval);
            resolve();
          }
        }, 120);
      });
    },
    []
  );

  const handleImageSettled = useCallback(() => {
    setImageTick((t) => t + 1);
  }, []);

  const totalPrintPages = useMemo(
    () => buildPaginatedPages(displayActa.items || []).length,
    [displayActa.items]
  );
  const fotosCount = displayActa.fotos?.length || 0;
  const pdfsList = displayActa.pdfs || [];
  const pdfsCount = pdfsList.length;

  const totalBackupPages = useMemo(
    () =>
      pdfsList.reduce((acc, p) => acc + (pdfRenderStates[p.id]?.pageCount || 0), 0),
    [pdfsList, pdfRenderStates]
  );

  const pendingPdfCount = useMemo(
    () =>
      pdfsList.filter((p) => {
        const st = pdfRenderStates[p.id];
        return !st || st.status === 'loading';
      }).length,
    [pdfsList, pdfRenderStates]
  );

  const pendingPreviewImages = useMemo(() => {
    // Dependencia intencional en imageTick para recalcular cuando cada <img> termina
    void imageTick;
    const container = previewPagesRef.current;
    if (!container) return 0;
    const imgs = Array.from(container.querySelectorAll('img')).filter((img) =>
      Boolean(img.getAttribute('src')?.trim())
    );
    return imgs.filter((img) => !img.complete).length;
  }, [imageTick, displayActa]);

  const isLoadingMedia = hydrating || pendingPdfCount > 0 || pendingPreviewImages > 0;

  const resolvePdfUrl = async (pdf: ActaPdf): Promise<string | null> => {
    if (pdf.url) return pdf.url;
    if (!displayActaRef.current.id) return null;
    setBusyPdfId(pdf.id);
    try {
      const loaded = await fetchSingleAdjuntoDataUrl(displayActaRef.current.id, pdf.id);
      if (loaded && mountedRef.current) {
        const updated: ActaDevolucion = {
          ...displayActaRef.current,
          pdfs: (displayActaRef.current.pdfs || []).map((p) =>
            p.id === pdf.id ? { ...p, url: loaded } : p
          ),
        };
        setDisplayActa(updated);
        displayActaRef.current = updated;
        onActaHydratedRef.current?.(updated);
      }
      return loaded;
    } finally {
      if (mountedRef.current) {
        setBusyPdfId(null);
      }
    }
  };

  const handleRetryHydratePdf = async (pdf: ActaPdf) => {
    try {
      const loaded = await resolvePdfUrl(pdf);
      if (!loaded) {
        onNotify('error', `No se encontró el contenido de "${pdf.name}" en Firestore.`);
      }
    } catch (err: unknown) {
      onNotify(
        'error',
        err instanceof Error ? err.message : `Error al recargar "${pdf.name}".`
      );
    }
  };

  const handleOpenExpandedPdf = async (pdf: ActaPdf) => {
    try {
      const resolved = await resolvePdfUrl(pdf);
      if (!resolved) {
        onNotify('error', 'No se encontró el contenido del PDF en Firestore.');
        return;
      }
      const blobUrl = getOrCreatePdfBlobUrl({ ...pdf, url: resolved });
      if (!blobUrl) {
        onNotify('error', 'No se pudo generar la vista del archivo PDF.');
        return;
      }
      // Reutilizamos el Blob URL del caché: no se revoca al cerrar la ventana ampliada,
      // solo cuando se cierre todo el modal de Vista Previa.
      setExpandedPdf({ id: pdf.id, name: pdf.name, blobUrl });
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'No se pudo abrir el PDF.');
    }
  };

  const handleDownloadPdf = async (pdf: ActaPdf) => {
    try {
      const resolved = await resolvePdfUrl(pdf);
      if (!resolved) {
        onNotify('error', 'No se encontró el contenido del PDF en Firestore.');
        return;
      }
      triggerAttachmentDownload(resolved, pdf.name);
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'No se pudo descargar el PDF.');
    }
  };

  const scrollToPdfCard = (pdfId: string) => {
    const target = document.getElementById(`preview-pdf-card-${pdfId}`);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const PRINT_BLOCKED_MSG =
    'Para descargar o imprimir, abre la app en una pestaña nueva o usa Imprimir (Navegador)';

  const executeWindowPrint = (numeroRegistro?: string) => {
    const previousTitle = document.title;
    const numeroActa =
      (numeroRegistro || 'SIN_REGISTRO').trim().replace(/[^a-zA-Z0-9_-]/g, '_') ||
      'SIN_REGISTRO';

    setPrintBlockedNotice(null);
    document.title = 'Acta_' + numeroActa;
    document.body.classList.add('printing-preview-modal');

    let beforePrintFired = false;
    let afterPrintFired = false;

    const onBeforePrint = () => {
      beforePrintFired = true;
    };
    const cleanupPrint = () => {
      afterPrintFired = true;
      document.body.classList.remove('printing-preview-modal');
      document.title = previousTitle;
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', cleanupPrint);
    };

    window.addEventListener('beforeprint', onBeforePrint, { once: true });
    window.addEventListener('afterprint', cleanupPrint, { once: true });

    const inIframe = (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

    const startedAt = Date.now();
    try {
      window.print();
    } catch {
      cleanupPrint();
      setPrintBlockedNotice(PRINT_BLOCKED_MSG);
      onNotify('info', PRINT_BLOCKED_MSG);
      return;
    }

    const elapsed = Date.now() - startedAt;
    if (inIframe && !beforePrintFired && !afterPrintFired && elapsed < 100) {
      window.setTimeout(() => {
        if (!beforePrintFired && !afterPrintFired && mountedRef.current) {
          cleanupPrint();
          setPrintBlockedNotice(PRINT_BLOCKED_MSG);
          onNotify('info', PRINT_BLOCKED_MSG);
        }
      }, 250);
    }
  };

  const triggerNativePrint = async () => {
    if (preparingPrint || exportingPdf) return;

    // Si todo el contenido y multimedia ya están listos, ejecutar window.print() de forma síncrona
    // para conservar la activación directa del clic del usuario sin perder permisos en navegadores/iframes.
    const current = displayActaRef.current;
    const readyNow =
      !hasMissingAttachmentUrls(current) &&
      pendingPdfCount === 0 &&
      pendingPreviewImages === 0 &&
      !hydrating;

    if (readyNow) {
      executeWindowPrint(current.numero_registro);
      return;
    }

    setPreparingPrint(true);
    setExportingPdf(true);
    setExportStage('Preparando impresión PDF...');

    try {
      const hydrated = await ensureFullyHydrated();

      if ((hydrated.pdfs || []).length > 0) {
        setExportStage('Cargando respaldos PDF...');
        await waitForBackupPdfsSettled(hydrated.pdfs || [], 15000);
      }

      setExportStage('Cargando imágenes...');
      await waitForNextPaint(3);
      if (previewPagesRef.current) {
        await waitForImagesInContainer(previewPagesRef.current, 10000);
      }
      if (printRootRef.current) {
        await waitForImagesInContainer(printRootRef.current, 10000);
      }
      await waitForNextPaint(1);

      if (!mountedRef.current) return;

      executeWindowPrint(hydrated.numero_registro);
    } catch (err: unknown) {
      document.body.classList.remove('printing-preview-modal');
      onNotify('error', err instanceof Error ? err.message : 'No se pudo preparar la impresión.');
    } finally {
      if (mountedRef.current) {
        setPreparingPrint(false);
        setExportingPdf(false);
        setExportStage('Preparando PDF...');
      }
    }
  };

  const handleDownloadMergedPdf = async () => {
    if (exportingPdf || preparingPrint) return;
    setExportingPdf(true);
    setPrintBlockedNotice(null);
    setExportStage('Preparando PDF...');

    try {
      const hydrated = await ensureFullyHydrated();
      await waitForNextPaint(2);

      const container = previewPagesRef.current;
      if (!container) {
        throw new Error('No se encontró el contenedor de páginas del acta.');
      }

      const result = await exportActaPagesToPdf(
        container,
        hydrated.numero_registro,
        hydrated.pdfs || [],
        (stage) => {
          if (mountedRef.current) setExportStage(stage);
        },
        { x: 5, y: 5, width: 287, height: 200 }
      );

      if (result.skippedPdfs.length > 0) {
        onNotify(
          'info',
          `PDF generado (${result.fileName}). No se pudieron fusionar: ${result.skippedPdfs.join(', ')}`
        );
      } else {
        onNotify(
          'success',
          `PDF descargado: ${result.fileName} (${result.pagesCount} hoja${
            result.pagesCount > 1 ? 's' : ''
          } A4 horizontal${
            result.mergedPages > 0 ? ` + ${result.mergedPages} pág. de respaldo` : ''
          }).`
        );
      }
    } catch (err: unknown) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'No se pudo generar el archivo PDF.'
      );
    } finally {
      if (mountedRef.current) {
        setExportingPdf(false);
        setExportStage('Generando PDF...');
      }
    }
  };

  const handleBrowserPrint = () => {
    void triggerNativePrint();
  };

  // Páginas renderizadas de PDFs de respaldo para incluirlas al imprimir con window.print()
  const printablePdfPages = useMemo(() => {
    const list: Array<{ key: string; pdfName: string; pageNum: number; total: number; src: string }> = [];
    for (const pdf of pdfsList) {
      const state = pdfRenderStates[pdf.id];
      if (!state || state.pageImages.length === 0) continue;
      state.pageImages.forEach((src, idx) => {
        if (!src) return;
        list.push({
          key: `${pdf.id}-${idx + 1}`,
          pdfName: pdf.name,
          pageNum: idx + 1,
          total: state.pageCount || state.pageImages.length,
          src,
        });
      });
    }
    return list;
  }, [pdfsList, pdfRenderStates]);

  const portalPrintContainer =
    typeof document !== 'undefined'
      ? createPortal(
          <div ref={printRootRef} className="modal-print-root hidden" aria-hidden="true">
            <ActaPrintPages
              acta={displayActa}
              customLogoUrl={customLogoUrl}
              customPluspetrolLogoUrl={customPluspetrolLogoUrl}
              showOnScreen={false}
              hydratingAttachments={hydrating}
            />
            {printablePdfPages.map((page) => (
              <section
                key={page.key}
                className="print-pdf-page bg-white w-full flex flex-col items-center justify-start p-2"
              >
                <div className="w-full flex items-center justify-between text-[9px] font-bold text-[#003366] border-b border-[#003366]/25 pb-1 mb-2">
                  <span className="truncate">
                    ANEXO PDF — {page.pdfName} (Acta {displayActa.numero_registro || 'S/N'})
                  </span>
                  <span className="tabular-nums shrink-0 ml-2">
                    Página {page.pageNum} de {page.total}
                  </span>
                </div>
                <img
                  src={page.src}
                  alt={`${page.pdfName} — Página ${page.pageNum}`}
                  crossOrigin="anonymous"
                  className="max-w-full max-h-[188mm] w-auto h-auto object-contain"
                />
              </section>
            ))}
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <div
        className="no-print fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-[2px] flex items-center justify-center p-2 sm:p-5"
        onClick={onClose}
      >
        <div
          className="bg-white rounded-lg shadow-2xl border border-[#003366]/25 w-full max-w-[1260px] h-[92vh] flex flex-col overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Barra superior */}
          <div className="bg-[#003366] text-white px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="min-w-0">
              <h3 className="text-sm font-bold uppercase tracking-wide truncate">
                Vista Previa PDF — Acta {displayActa.numero_registro || 'S/N'}
              </h3>
              <p className="text-[11px] text-[#EBF3FA]/85 tabular-nums flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-0.5">
                <span>
                  A4 horizontal ({totalPrintPages} hoja{totalPrintPages > 1 ? 's' : ''})
                </span>
                {fotosCount > 0 && (
                  <span className="inline-flex items-center gap-1">
                    <Camera className="w-3 h-3 text-sky-300" />
                    {fotosCount} foto{fotosCount > 1 ? 's' : ''}
                  </span>
                )}
                {pdfsCount > 0 && (
                  <span className="inline-flex items-center gap-1">
                    <FileText className="w-3 h-3 text-sky-300" />
                    {pdfsCount} PDF{pdfsCount > 1 ? 's' : ''}
                    {totalBackupPages > 0 ? ` (${totalBackupPages} pág.)` : ''}
                  </span>
                )}
                {isLoadingMedia ? (
                  <span className="inline-flex items-center gap-1 text-sky-200 font-medium">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    {hydrating
                      ? 'Cargando adjuntos...'
                      : pendingPdfCount > 0
                        ? `Renderizando PDF (${pdfsCount - pendingPdfCount}/${pdfsCount})...`
                        : 'Cargando imágenes...'}
                  </span>
                ) : fotosCount > 0 || pdfsCount > 0 ? (
                  <span className="inline-flex items-center gap-1 text-emerald-300 font-medium">
                    <CheckCircle2 className="w-3 h-3" />
                    Todo listo para descargar o imprimir
                  </span>
                ) : null}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleDownloadMergedPdf}
                disabled={exportingPdf || preparingPrint}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-[#0066B3] hover:bg-[#0077CC] disabled:opacity-60 rounded transition-colors cursor-pointer whitespace-nowrap"
              >
                {exportingPdf ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                {exportingPdf ? exportStage : 'Descargar PDF Ahora'}
              </button>

              <button
                type="button"
                onClick={handleBrowserPrint}
                disabled={preparingPrint || exportingPdf}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-white/15 hover:bg-white/25 disabled:opacity-60 border border-white/25 rounded transition-colors cursor-pointer whitespace-nowrap"
              >
                {preparingPrint ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Printer className="w-3.5 h-3.5" />
                )}
                {preparingPrint ? 'Preparando...' : 'Imprimir (Navegador)'}
              </button>

              <button
                type="button"
                onClick={onClose}
                className="p-1.5 text-white/80 hover:text-white cursor-pointer"
                aria-label="Cerrar vista previa"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {printBlockedNotice && (
            <div className="bg-amber-50 border-b border-amber-300 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-950">
              <div className="flex items-center gap-2 font-semibold">
                <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>{printBlockedNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setPrintBlockedNotice(null)}
                className="p-1 text-amber-700 hover:text-amber-950 cursor-pointer shrink-0"
                aria-label="Cerrar aviso"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Acceso rápido a PDFs adjuntos */}
          {pdfsList.length > 0 && (
            <div className="bg-[#EBF3FA] border-b border-[#0066B3]/25 px-4 py-2 flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold text-[#003366] flex items-center gap-1.5 shrink-0">
                <FileText className="w-3.5 h-3.5 text-[#B91C1C]" />
                Respaldos PDF ({pdfsList.length}):
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {pdfsList.map((pdf, idx) => {
                  const isBusy = busyPdfId === pdf.id;
                  const rState = pdfRenderStates[pdf.id];
                  return (
                    <div
                      key={pdf.id}
                      className="inline-flex items-center gap-1 bg-white border border-[#0066B3]/30 rounded px-2 py-1 text-[11px]"
                    >
                      <button
                        type="button"
                        onClick={() => scrollToPdfCard(pdf.id)}
                        className="font-semibold text-[#002244] hover:text-[#0066B3] max-w-[190px] truncate cursor-pointer text-left"
                        title={`Ir al anexo ${idx + 1}: ${pdf.name}`}
                      >
                        {idx + 1}. {pdf.name}
                      </button>
                      {rState?.status === 'loading' && (
                        <Loader2 className="w-3 h-3 animate-spin text-[#0066B3] shrink-0" />
                      )}
                      {rState?.status === 'ready' && rState.pageCount > 0 && (
                        <span className="text-[10px] text-slate-500 font-mono tabular-nums shrink-0">
                          ({rState.pageCount}p)
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleOpenExpandedPdf(pdf)}
                        className="p-0.5 text-[#0066B3] hover:bg-[#EBF3FA] rounded cursor-pointer disabled:opacity-50"
                        title="Ampliar PDF"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDownloadPdf(pdf)}
                        className="p-0.5 text-[#003366] hover:bg-[#EBF3FA] rounded cursor-pointer disabled:opacity-50"
                        title="Descargar PDF individual"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
              <span className="text-[10px] text-[#003366]/70 ml-auto hidden lg:inline">
                Desplázate hacia abajo para revisar los anexos PDF
              </span>
            </div>
          )}

          {/* Área de desplazamiento continuo: Hoja(s) del Acta + PDFs adjuntos */}
          <div
            ref={previewScrollRef}
            className="flex-1 overflow-auto bg-slate-200/85 p-3 sm:p-6"
          >
            <div ref={previewPagesRef}>
              <ActaPrintPages
                acta={displayActa}
                customLogoUrl={customLogoUrl}
                customPluspetrolLogoUrl={customPluspetrolLogoUrl}
                showOnScreen
                hydratingAttachments={hydrating}
                onImageSettled={handleImageSettled}
              />
            </div>

            {pdfsList.length > 0 && (
              <AttachedPdfPreviewSection
                pdfs={pdfsList}
                getBlobUrl={getOrCreatePdfBlobUrl}
                hydrating={hydrating}
                onRetryHydrate={handleRetryHydratePdf}
                onOpenExpanded={handleOpenExpandedPdf}
                onDownload={handleDownloadPdf}
                onStateChange={handlePdfStateChange}
              />
            )}
          </div>
        </div>
      </div>

      {/* Portal oculto dedicado para window.print() (Acta + Fotos + Páginas de PDF adjuntos) */}
      {portalPrintContainer}

      {/* Visor ampliado de PDF adjunto individual (reutiliza Blob URL del caché) */}
      {expandedPdf && expandedPdf.blobUrl && (
        <div
          className="no-print fixed inset-0 z-[60] bg-slate-950/80 flex items-center justify-center p-3 sm:p-5"
          onClick={() => setExpandedPdf(null)}
        >
          <div
            className="bg-white rounded-lg shadow-2xl border border-[#003366]/25 w-full max-w-5xl h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#003366] text-white px-4 py-3 flex items-center justify-between gap-3">
              <span className="text-xs font-bold truncate">{expandedPdf.name}</span>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={expandedPdf.blobUrl}
                  download={expandedPdf.name}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#0066B3] hover:bg-[#0077CC] text-white rounded"
                >
                  <Download className="w-3.5 h-3.5" />
                  Descargar PDF
                </a>
                <button
                  type="button"
                  onClick={() => setExpandedPdf(null)}
                  className="p-1.5 text-white/80 hover:text-white cursor-pointer"
                  aria-label="Cerrar visor PDF"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <iframe
              src={`${expandedPdf.blobUrl}#toolbar=1&navpanes=0&view=FitH`}
              title={expandedPdf.name}
              className="w-full flex-1 bg-slate-100 border-0"
            />
          </div>
        </div>
      )}
    </>
  );
}
