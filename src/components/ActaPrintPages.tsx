import { useEffect, useState } from 'react';
import { Camera, ImageOff, Loader2 } from 'lucide-react';
import type { ActaDevolucion, ActaItem, SignatureData } from '../types/acta';
import { PluspetrolLogo, SepconLogo } from './CorporateLogos';

interface ActaPrintPagesProps {
  acta: ActaDevolucion;
  customLogoUrl?: string | null;
  showOnScreen?: boolean;
  forPdfCapture?: boolean;
  hydratingAttachments?: boolean;
  onImageSettled?: () => void;
}

const ITEMS_PER_PAGE = 10;

interface PrintPageChunk {
  pageNumber: number;
  totalPages: number;
  rows: Array<{ itemNumber: number; data: ActaItem | null }>;
}

export function buildPaginatedPages(items: ActaItem[]): PrintPageChunk[] {
  const totalPages = Math.max(1, Math.ceil(items.length / ITEMS_PER_PAGE));
  const pages: PrintPageChunk[] = [];

  for (let p = 0; p < totalPages; p++) {
    const startIdx = p * ITEMS_PER_PAGE;
    const slice = items.slice(startIdx, startIdx + ITEMS_PER_PAGE);
    const rows: Array<{ itemNumber: number; data: ActaItem | null }> = [];

    for (let slot = 0; slot < ITEMS_PER_PAGE; slot++) {
      const itemData = slice[slot] || null;
      rows.push({
        itemNumber: startIdx + slot + 1,
        data: itemData,
      });
    }

    pages.push({
      pageNumber: p + 1,
      totalPages,
      rows,
    });
  }

  return pages;
}

interface SafePrintImageProps {
  src: string;
  alt: string;
  className: string;
  forPdfCapture?: boolean;
  fallbackLabel?: string;
  compactFallback?: boolean;
  onSettled?: () => void;
}

function SafePrintImage({
  src,
  alt,
  className,
  forPdfCapture = false,
  fallbackLabel,
  compactFallback = false,
  onSettled,
}: SafePrintImageProps) {
  const cleanSrc = (src || '').trim();
  const isRemoteHttp = /^https?:\/\//i.test(cleanSrc);
  const [useCors, setUseCors] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setUseCors(true);
    setFailed(false);
  }, [cleanSrc]);

  if (!cleanSrc || failed) {
    if (compactFallback) {
      return (
        <span
          className="inline-flex items-center gap-1 text-[8px] text-slate-400 italic"
          title={alt}
        >
          <ImageOff className="w-3 h-3 shrink-0" />
          {fallbackLabel || 'Sin imagen'}
        </span>
      );
    }
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-1 bg-slate-100 text-slate-500 p-1.5 text-center">
        <ImageOff className="w-4 h-4 text-slate-400 shrink-0" />
        <span className="text-[8px] font-semibold leading-tight">
          {fallbackLabel || 'No se pudo cargar'}
        </span>
        {alt && (
          <span className="text-[7px] text-slate-400 max-w-full truncate" title={alt}>
            {alt}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={cleanSrc}
      alt={alt}
      crossOrigin={useCors ? 'anonymous' : undefined}
      referrerPolicy="no-referrer"
      className={className}
      onLoad={() => {
        onSettled?.();
      }}
      onError={() => {
        // Si una URL externa no envía cabeceras CORS en pantalla, reintentar sin crossOrigin
        if (isRemoteHttp && useCors && !forPdfCapture) {
          setUseCors(false);
          return;
        }
        setFailed(true);
        onSettled?.();
      }}
    />
  );
}

function PrintSignatureColumn({
  title,
  sig,
  forPdfCapture,
  onImageSettled,
}: {
  title: string;
  sig: SignatureData;
  forPdfCapture?: boolean;
  onImageSettled?: () => void;
}) {
  return (
    <div className="flex flex-col border-r border-[#003366]/35 last:border-r-0">
      <div className="bg-[#003366] text-white text-center font-bold text-[10px] tracking-wide py-1 px-2 uppercase">
        {title}
      </div>
      <div className="p-2 flex flex-col gap-1 text-[9.5px] text-[#002244] bg-white flex-1">
        <div className="flex items-center gap-2">
          <span className="font-bold uppercase w-13 shrink-0">FECHA :</span>
          <span className="flex-1 font-mono tabular-nums text-[8.5px] whitespace-nowrap truncate">
            {sig.fecha || ''}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-bold uppercase w-13 shrink-0">FIRMA:</span>
          <div className="flex-1 h-11 flex items-center justify-center overflow-hidden">
            {sig.firmaTipo === 'draw' && sig.firmaImagen ? (
              <SafePrintImage
                src={sig.firmaImagen}
                alt={`Firma ${title}`}
                className="max-h-10 max-w-full object-contain"
                forPdfCapture={forPdfCapture}
                compactFallback
                fallbackLabel="Firma no disponible"
                onSettled={onImageSettled}
              />
            ) : sig.firmaTipo === 'text' && sig.firmaTexto.trim() ? (
              <span className="font-serif italic text-sm font-semibold text-[#003366]">
                {sig.firmaTexto}
              </span>
            ) : (
              <span className="text-transparent select-none">.</span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-bold uppercase w-13 shrink-0">NOMBRE:</span>
          <span className="flex-1 font-semibold uppercase truncate">{sig.nombre || ''}</span>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-bold uppercase w-13 shrink-0">CARGO:</span>
          <span className="flex-1 font-semibold uppercase truncate">{sig.cargo || ''}</span>
        </div>
      </div>
    </div>
  );
}

export function ActaPrintPages({
  acta,
  customLogoUrl,
  showOnScreen = false,
  forPdfCapture = false,
  hydratingAttachments = false,
  onImageSettled,
}: ActaPrintPagesProps) {
  const pages = buildPaginatedPages(acta.items || []);
  const fotos = acta.fotos || [];
  const pdfs = acta.pdfs || [];
  const photoGridCols =
    fotos.length <= 2
      ? 'grid-cols-2'
      : fotos.length === 3
        ? 'grid-cols-3'
        : 'grid-cols-4';
  const photoBoxHeight =
    fotos.length <= 4 ? 'h-[112px]' : fotos.length <= 8 ? 'h-[98px]' : 'h-[82px]';

  return (
    <div className={showOnScreen ? 'flex flex-col gap-6' : 'hidden print:block'}>
      {pages.map((page) => {
        const isLastPage = page.pageNumber === page.totalPages;
        const pageLabel = `${page.pageNumber}/${page.totalPages}`;

        return (
          <section
            key={page.pageNumber}
            className={`print-page bg-white text-[#002244] ${
              forPdfCapture
                ? 'p-4 w-[1120px]'
                : showOnScreen
                  ? 'border border-[#003366]/25 shadow-sm rounded-md p-4 min-w-[1060px] max-w-[1340px] mx-auto w-full'
                  : 'w-full'
            }`}
          >
            {/* 1. ENCABEZADO SUPERIOR */}
            <div className="grid grid-cols-12 items-start gap-2 pb-1.5">
              <div className="col-span-3 flex items-center gap-2.5 pt-0.5">
                {customLogoUrl ? (
                  <SafePrintImage
                    src={customLogoUrl}
                    alt="Logo principal"
                    className="h-8 max-w-[132px] w-auto object-contain shrink-0"
                    forPdfCapture={forPdfCapture}
                    compactFallback
                    fallbackLabel="Logo"
                    onSettled={onImageSettled}
                  />
                ) : (
                  <SepconLogo className="h-8 w-auto shrink-0" />
                )}
                <PluspetrolLogo className="h-8 w-auto shrink-0" />
              </div>

              <div className="col-span-6 flex flex-col items-center justify-center pt-1">
                <h1 className="text-[16px] font-extrabold tracking-tight text-[#003366] text-center uppercase">
                  ACTA DE DEVOLUCIÓN DE MATERIALES
                </h1>
              </div>

              <div className="col-span-3 flex flex-col items-end text-[8.5px] leading-tight text-[#002244] font-medium">
                <span className="font-semibold">{acta.codigo_formato}</span>
                <span className="tabular-nums">Fecha: {acta.fecha_formato}</span>
                <span className="font-bold tabular-nums">Página {pageLabel}</span>
              </div>
            </div>

            {/* 2. DATOS DE CABECERA */}
            <div className="grid grid-cols-12 gap-x-4 gap-y-1 py-1.5 text-[10px] items-center">
              <div className="col-span-8 flex flex-col gap-1">
                <div className="grid grid-cols-12 items-center gap-2">
                  <span className="col-span-2 font-bold text-[#003366] uppercase text-[9.5px]">
                    CLIENTE
                  </span>
                  <span className="col-span-10 font-bold text-[#002244] uppercase">
                    {acta.cliente}
                  </span>
                </div>

                <div className="grid grid-cols-12 items-center gap-2">
                  <span className="col-span-2 font-bold text-[#003366] uppercase text-[9.5px]">
                    PROYECTO
                  </span>
                  <span className="col-span-10 font-bold text-[#002244] uppercase text-center">
                    {acta.proyecto}
                  </span>
                </div>

                <div className="grid grid-cols-12 items-center gap-2">
                  <span className="col-span-2 font-bold text-[#003366] uppercase text-[9.5px]">
                    PROVEEDOR
                  </span>
                  <span className="col-span-10 font-bold text-[#002244] uppercase">
                    {acta.proveedor}
                  </span>
                </div>
              </div>

              <div className="col-span-4 flex flex-col gap-1 border border-[#0066B3]/30 bg-[#F8FBFE] rounded px-2.5 py-1.5">
                <div className="grid grid-cols-12 items-center gap-2">
                  <span className="col-span-6 font-bold text-[#003366] uppercase text-[9px] text-right">
                    FECHA
                  </span>
                  <span className="col-span-6 font-bold text-[#002244] text-center font-mono tabular-nums">
                    {acta.fecha}
                  </span>
                </div>

                <div className="grid grid-cols-12 items-center gap-2">
                  <div className="col-span-6 flex flex-col items-center text-center leading-tight">
                    <span className="text-[8px] font-bold text-[#003366] uppercase">
                      DOCUMENTO DE DEVOLUCION
                    </span>
                    <span className="font-bold text-[#B91C1C] text-[10px] tabular-nums">
                      {pageLabel}
                    </span>
                  </div>
                  <div className="col-span-6 flex flex-col items-center text-center leading-tight">
                    <span className="text-[8px] font-bold text-[#003366] uppercase">
                      REGISTRO DE DEVOLUCIÓN N°
                    </span>
                    <span className="font-extrabold text-[#B91C1C] text-[12px] tracking-wide uppercase font-mono tabular-nums">
                      {acta.numero_registro}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-12 items-center gap-2">
                  <span className="col-span-6 font-bold text-[#003366] uppercase text-[9px] text-right">
                    ALMACEN DESTINO
                  </span>
                  <span className="col-span-6 font-bold text-[#002244] text-center uppercase text-[10px]">
                    {acta.almacen_destino}
                  </span>
                </div>
              </div>
            </div>

            {/* 3. BARRA AZUL CORPORATIVA */}
            <div className="bg-[#EBF3FA] border-y-2 border-[#0066B3] text-[#002244] px-2.5 py-1.5 my-1 grid grid-cols-12 gap-2 items-center text-[9.5px]">
              <div className="col-span-4 flex items-center gap-1.5 min-w-0">
                <span className="font-extrabold text-[#003366] shrink-0">CC</span>
                <span className="font-bold font-mono tabular-nums shrink-0">{acta.cc}</span>
                <span className="font-bold text-[#0066B3] text-[8.5px] uppercase truncate">
                  {acta.cc_descripcion}
                </span>
              </div>

              <div className="col-span-2 flex items-center gap-1.5">
                <span className="font-extrabold text-[#003366] shrink-0">AREA</span>
                <span className="font-bold uppercase">{acta.area}</span>
              </div>

              <div className="col-span-3 flex items-center gap-1.5">
                <span className="font-extrabold text-[#003366] leading-tight text-[8.5px] uppercase shrink-0">
                  ORDEN DE COMPRA /<br />RESERVA
                </span>
                <span className="font-bold font-mono tabular-nums">{acta.orden_compra}</span>
              </div>

              <div className="col-span-3 flex items-center gap-1.5 min-w-0">
                <span className="font-extrabold text-[#003366] text-[8.5px] uppercase shrink-0">
                  {acta.documento_referencia}
                </span>
                <span className="text-[8.5px] font-semibold truncate">
                  Guía de Remisión: <strong className="font-mono tabular-nums">{acta.guia_remision}</strong>
                </span>
              </div>
            </div>

            {/* 4. TABLA DE EXACTAMENTE 10 FILAS POR HOJA */}
            <div className="mt-1 border border-[#003366]/35">
              <table className="w-full border-collapse text-[8.5px]">
                <thead>
                  <tr className="bg-[#003366] text-white uppercase font-bold text-[8px] tracking-wide">
                    <th className="py-1.5 px-1 border-r border-white/20 w-8 text-center">ITEM</th>
                    <th className="py-1.5 px-1 border-r border-white/20 w-20 text-center">
                      CODIGO SISTEMA
                    </th>
                    <th className="py-1.5 px-1 border-r border-white/20 w-22 text-center">
                      CODIGO PPC
                    </th>
                    <th className="py-1.5 px-1.5 border-r border-white/20 text-center">
                      DESCRIPCION
                    </th>
                    <th className="py-1.5 px-1 border-r border-white/20 w-12 text-center">
                      UND/MED
                    </th>
                    <th className="py-1.5 px-1 border-r border-white/20 w-18 text-center leading-tight">
                      CANTIDAD DEVUELTA
                    </th>
                    <th className="py-1.5 px-1 border-r border-white/20 w-18 text-center">OC</th>
                    <th className="py-1.5 px-1 border-r border-white/20 w-14 text-center">
                      PROVEEDOR
                    </th>
                    <th className="py-1.5 px-1 border-r border-white/20 w-18 text-center">TAG</th>
                    <th className="py-1.5 px-1 border-r border-white/20 w-12 text-center">
                      COLADA
                    </th>
                    <th className="py-1.5 px-1 border-r border-white/20 w-22 text-center">SERIE</th>
                    <th className="py-1.5 px-1 border-r border-white/20 w-22 text-center">
                      UBICACIÓN
                    </th>
                    <th className="py-1.5 px-1 w-24 text-center">OBSERVACIONES</th>
                  </tr>
                </thead>
                <tbody>
                  {page.rows.map(({ itemNumber, data }, idx) => (
                    <tr
                      key={itemNumber}
                      className={`h-[24px] border-t border-[#003366]/15 ${
                        idx % 2 === 1 ? 'bg-[#F8FBFE]' : 'bg-white'
                      }`}
                    >
                      <td className="px-1 text-center font-bold font-mono tabular-nums border-r border-[#003366]/15 text-[#003366]">
                        {itemNumber}
                      </td>
                      <td className="px-1 text-center font-semibold font-mono border-r border-[#003366]/15">
                        {data?.codigo_sistema || ''}
                      </td>
                      <td className="px-1 text-center font-semibold font-mono border-r border-[#003366]/15">
                        {data?.codigo_ppc || ''}
                      </td>
                      <td className="px-1.5 text-left font-semibold border-r border-[#003366]/15">
                        {data?.descripcion || ''}
                      </td>
                      <td className="px-1 text-center font-medium border-r border-[#003366]/15">
                        {data ? data.und_med : ''}
                      </td>
                      <td className="px-1 text-center font-bold font-mono tabular-nums border-r border-[#003366]/15">
                        {data?.cantidad_devuelta || ''}
                      </td>
                      <td className="px-1 text-center font-mono tabular-nums font-semibold border-r border-[#003366]/15">
                        {data?.oc || ''}
                      </td>
                      <td className="px-1 text-center font-semibold border-r border-[#003366]/15">
                        {data?.proveedor || ''}
                      </td>
                      <td className="px-1 text-center font-mono font-semibold border-r border-[#003366]/15">
                        {data?.tag || ''}
                      </td>
                      <td className="px-1 text-center font-mono font-semibold border-r border-[#003366]/15">
                        {data?.colada || ''}
                      </td>
                      <td className="px-1 text-center font-mono tabular-nums font-semibold border-r border-[#003366]/15">
                        {data?.serie || ''}
                      </td>
                      <td className="px-1 text-center font-semibold border-r border-[#003366]/15">
                        {data?.ubicacion || ''}
                      </td>
                      <td className="px-1 text-center font-bold text-[#B91C1C]">
                        {data?.observaciones || ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* 5. RECOMENDACIÓN DE ALMACENAMIENTO / COMENTARIOS */}
            <div className="mt-2">
              <div className="text-[8.5px] font-extrabold text-[#003366] uppercase tracking-wide mb-0.5">
                RECOMENDACIÓN DE ALMACENAMIENTO / COMENTARIOS :
              </div>
              <div className="min-h-[26px] text-[9px] text-[#002244] px-1.5 py-0.5 whitespace-pre-wrap">
                {acta.comentarios || ''}
              </div>
            </div>

            {/* 6. REGISTRO FOTOGRÁFICO (EN LA ÚLTIMA HOJA, JUSTO ENCIMA DE FIRMAS) */}
            {isLastPage && fotos.length > 0 && (
              <div className="mt-2.5 print-break-avoid">
                <div className="flex items-center gap-1.5 text-[8.5px] font-extrabold text-[#003366] uppercase tracking-wide mb-1">
                  <Camera className="w-3 h-3 text-[#0066B3] shrink-0" />
                  <span>REGISTRO FOTOGRÁFICO ({fotos.length})</span>
                </div>
                <div className={`grid ${photoGridCols} gap-2.5`}>
                  {fotos.map((foto, fotoIdx) => (
                    <figure
                      key={foto.id}
                      className="border border-[#003366]/60 bg-[#F8FBFE] rounded-xs overflow-hidden flex flex-col"
                    >
                      <div
                        className={`${photoBoxHeight} w-full bg-white flex items-center justify-center overflow-hidden p-0.5`}
                      >
                        {foto.url ? (
                          <SafePrintImage
                            src={foto.url}
                            alt={foto.name || `Foto ${fotoIdx + 1}`}
                            className="w-full h-full object-contain"
                            forPdfCapture={forPdfCapture}
                            fallbackLabel="Foto no disponible"
                            onSettled={onImageSettled}
                          />
                        ) : hydratingAttachments ? (
                          <div className="flex flex-col items-center justify-center gap-1 text-[#0066B3]">
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span className="text-[8px] font-semibold">Cargando foto...</span>
                          </div>
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center gap-1 bg-slate-100 text-slate-500 p-1.5 text-center">
                            <ImageOff className="w-4 h-4 text-slate-400" />
                            <span className="text-[8px] font-semibold leading-tight">
                              Imagen no encontrada
                            </span>
                          </div>
                        )}
                      </div>
                      <figcaption
                        className="px-1.5 py-0.5 bg-[#EBF3FA]/75 border-t border-[#003366]/20 text-[7.5px] font-semibold text-[#002244] truncate"
                        title={foto.name}
                      >
                        {fotoIdx + 1}. {foto.name || `Evidencia ${fotoIdx + 1}`}
                      </figcaption>
                    </figure>
                  ))}
                </div>
              </div>
            )}

            {/* 7. BLOQUE DE 3 FIRMAS EN LA PARTE INFERIOR */}
            <div className="mt-2.5 border border-[#003366]/35 print-break-avoid">
              <div className="grid grid-cols-3">
                <PrintSignatureColumn
                  title="ALMACEN SEPCON"
                  sig={acta.firmas.almacen}
                  forPdfCapture={forPdfCapture}
                  onImageSettled={onImageSettled}
                />
                <PrintSignatureColumn
                  title="QA/QC"
                  sig={acta.firmas.qaqc}
                  forPdfCapture={forPdfCapture}
                  onImageSettled={onImageSettled}
                />
                <PrintSignatureColumn
                  title="LOGISTICA PPC"
                  sig={acta.firmas.logistica}
                  forPdfCapture={forPdfCapture}
                  onImageSettled={onImageSettled}
                />
              </div>
            </div>

            {/* 8. PIE DE PÁGINA */}
            <div className="mt-1.5 flex items-center justify-between text-[8.5px] text-[#002244]/80">
              <span>
                {isLastPage && pdfs.length > 0
                  ? `Respaldos PDF adjuntos (${pdfs.length}): ${pdfs.map((p) => p.name).join(', ')}`
                  : ''}
              </span>
              <span className="ml-auto font-bold tabular-nums">{pageLabel}</span>
            </div>
          </section>
        );
      })}
    </div>
  );
}
