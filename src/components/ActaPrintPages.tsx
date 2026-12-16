import { useEffect, useState } from 'react';
import { Camera, ImageOff, Loader2 } from 'lucide-react';
import { type ActaDevolucion, type ActaFoto, type ActaItem, resolveCostCenterKey, type SignatureData } from '../types/acta';
import { PluspetrolLogo, SepconLogo } from './CorporateLogos';

interface ActaPrintPagesProps {
  acta: ActaDevolucion;
  customLogoUrl?: string | null;
  customPluspetrolLogoUrl?: string | null;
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
  filledCount: number;
  emptySlots: number;
}

export interface DistributedPhotoItem {
  foto: ActaFoto;
  globalIndex: number;
}

function isMeaningfulDashField(value?: string): boolean {
  const clean = (value || '').trim();
  return clean.length > 0 && clean !== '-' && clean !== '—';
}

export function isItemPopulated(item?: ActaItem | null): boolean {
  if (!item) return false;
  return (
    Boolean((item.descripcion || '').trim()) ||
    Boolean((item.codigo_sistema || '').trim()) ||
    Boolean((item.codigo_ppc || '').trim()) ||
    Boolean((item.observaciones || '').trim()) ||
    isMeaningfulDashField(item.tag) ||
    isMeaningfulDashField(item.colada) ||
    isMeaningfulDashField(item.serie)
  );
}

export function buildPaginatedPages(items: ActaItem[]): PrintPageChunk[] {
  const list = items || [];
  let lastPopulatedIdx = -1;
  for (let i = list.length - 1; i >= 0; i--) {
    if (isItemPopulated(list[i])) {
      lastPopulatedIdx = i;
      break;
    }
  }

  const effectiveItems = lastPopulatedIdx >= 0 ? list.slice(0, lastPopulatedIdx + 1) : [];
  const totalPages = Math.max(1, Math.ceil(effectiveItems.length / ITEMS_PER_PAGE));
  const pages: PrintPageChunk[] = [];

  for (let p = 0; p < totalPages; p++) {
    const startIdx = p * ITEMS_PER_PAGE;
    const slice = effectiveItems.slice(startIdx, startIdx + ITEMS_PER_PAGE);
    const isLast = p === totalPages - 1;
    const rows: Array<{ itemNumber: number; data: ActaItem | null }> = [];

    if (isLast) {
      for (let slot = 0; slot < slice.length; slot++) {
        rows.push({
          itemNumber: startIdx + slot + 1,
          data: slice[slot],
        });
      }
    } else {
      for (let slot = 0; slot < ITEMS_PER_PAGE; slot++) {
        rows.push({
          itemNumber: startIdx + slot + 1,
          data: slice[slot] || null,
        });
      }
    }

    const filledCount = slice.length;
    const emptySlots = Math.max(0, ITEMS_PER_PAGE - filledCount);

    pages.push({
      pageNumber: p + 1,
      totalPages,
      rows,
      filledCount,
      emptySlots,
    });
  }

  return pages;
}

/**
 * Devuelve la lista completa de fotografías / sustentos en cada una de las
 * páginas generadas del acta para que aparezcan todas juntas en cada hoja.
 */
export function distributePhotosAcrossPages(
  fotos: ActaFoto[],
  totalPages: number
): DistributedPhotoItem[][] {
  const safePages = Math.max(1, totalPages);
  if (!fotos || fotos.length === 0) {
    return Array.from({ length: safePages }, () => []);
  }
  const allPhotos: DistributedPhotoItem[] = fotos.map((foto, idx) => ({
    foto,
    globalIndex: idx + 1,
  }));
  return Array.from({ length: safePages }, () => allPhotos);
}

interface CompactPhotoGridConfig {
  colsClass: string;
  imgMaxHeightClass: string;
  gapClass: string;
  cellPaddingClass: string;
}

function getCompactPhotoGridConfig(photoCount: number): CompactPhotoGridConfig {
  if (photoCount <= 0) {
    return {
      colsClass: 'grid-cols-4',
      imgMaxHeightClass: 'max-h-[180px]',
      gapClass: 'gap-2',
      cellPaddingClass: 'py-1.5 pb-2',
    };
  }
  if (photoCount <= 2) {
    return {
      colsClass: 'grid-cols-2',
      imgMaxHeightClass: 'max-h-[180px]',
      gapClass: 'gap-2',
      cellPaddingClass: 'py-1 pb-1.5',
    };
  }
  if (photoCount === 3) {
    return {
      colsClass: 'grid-cols-3',
      imgMaxHeightClass: 'max-h-[160px]',
      gapClass: 'gap-2',
      cellPaddingClass: 'py-1 pb-1.5',
    };
  }
  if (photoCount === 4) {
    return {
      colsClass: 'grid-cols-4',
      imgMaxHeightClass: 'max-h-[145px]',
      gapClass: 'gap-1.5',
      cellPaddingClass: 'py-1 pb-1.5',
    };
  }
  if (photoCount === 5) {
    return {
      colsClass: 'grid-cols-5',
      imgMaxHeightClass: 'max-h-[125px]',
      gapClass: 'gap-1.5',
      cellPaddingClass: 'py-1 pb-1.5',
    };
  }
  if (photoCount === 6) {
    return {
      colsClass: 'grid-cols-6',
      imgMaxHeightClass: 'max-h-[115px]',
      gapClass: 'gap-1.5',
      cellPaddingClass: 'py-1 pb-1.5',
    };
  }
  if (photoCount === 7) {
    return {
      colsClass: 'grid-cols-7',
      imgMaxHeightClass: 'max-h-[105px]',
      gapClass: 'gap-1.5',
      cellPaddingClass: 'py-1 pb-1.5',
    };
  }
  if (photoCount === 8) {
    return {
      colsClass: 'grid-cols-8',
      imgMaxHeightClass: 'max-h-[95px]',
      gapClass: 'gap-1',
      cellPaddingClass: 'py-1 pb-1.5',
    };
  }
  if (photoCount <= 10) {
    return {
      colsClass: 'grid-cols-5',
      imgMaxHeightClass: 'max-h-[82px]',
      gapClass: 'gap-1.5',
      cellPaddingClass: 'py-0.5 pb-1',
    };
  }
  if (photoCount <= 12) {
    return {
      colsClass: 'grid-cols-6',
      imgMaxHeightClass: 'max-h-[78px]',
      gapClass: 'gap-1',
      cellPaddingClass: 'py-0.5 pb-1',
    };
  }
  if (photoCount <= 14) {
    return {
      colsClass: 'grid-cols-7',
      imgMaxHeightClass: 'max-h-[72px]',
      gapClass: 'gap-1',
      cellPaddingClass: 'py-0.5 pb-1',
    };
  }
  return {
    colsClass: 'grid-cols-7',
    imgMaxHeightClass: 'max-h-[60px]',
    gapClass: 'gap-1',
    cellPaddingClass: 'py-0.5 pb-1',
  };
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
      <div className="bg-[#003366] text-white text-center font-bold text-[10px] tracking-wide py-1 pb-1.5 px-2 uppercase leading-normal">
        {title}
      </div>
      <div className="p-2 flex flex-col gap-1 text-[9.5px] leading-normal text-[#002244] bg-white flex-1">
        <div className="flex items-baseline gap-2 leading-normal">
          <span className="font-bold uppercase w-14 shrink-0 pb-1">FECHA :</span>
          <span className="flex-1 font-mono tabular-nums text-[8.5px] leading-normal pb-1 whitespace-normal break-words">
            {sig.fecha || ''}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-bold uppercase w-14 shrink-0 leading-normal pb-1">FIRMA:</span>
          <div className="flex-1 min-h-[44px] py-0.5 flex items-center justify-center">
            {sig.firmaTipo === 'draw' && sig.firmaImagen ? (
              <SafePrintImage
                src={sig.firmaImagen}
                alt={`Firma ${title}`}
                className="w-auto h-auto max-h-10 max-w-full object-contain mx-auto block"
                forPdfCapture={forPdfCapture}
                compactFallback
                fallbackLabel="Firma no disponible"
                onSettled={onImageSettled}
              />
            ) : sig.firmaTipo === 'text' && sig.firmaTexto.trim() ? (
              <span className="font-serif italic text-sm font-semibold text-[#003366] leading-normal pb-1">
                {sig.firmaTexto}
              </span>
            ) : (
              <span className="text-transparent select-none">.</span>
            )}
          </div>
        </div>

        <div className="flex items-baseline gap-2 leading-normal">
          <span className="font-bold uppercase w-14 shrink-0 pb-1">NOMBRE:</span>
          <span className="flex-1 font-semibold uppercase leading-normal pb-1 whitespace-normal break-words">
            {sig.nombre || ''}
          </span>
        </div>

        <div className="flex items-baseline gap-2 leading-normal">
          <span className="font-bold uppercase w-14 shrink-0 pb-1">CARGO:</span>
          <span className="flex-1 font-semibold uppercase leading-normal pb-1 whitespace-normal break-words">
            {sig.cargo || ''}
          </span>
        </div>
      </div>
    </div>
  );
}

export function ActaPrintPages({
  acta,
  customLogoUrl,
  customPluspetrolLogoUrl,
  showOnScreen = false,
  forPdfCapture = false,
  hydratingAttachments = false,
  onImageSettled,
}: ActaPrintPagesProps) {
  const pages = buildPaginatedPages(acta.items || []);
  const fotos = acta.fotos || [];
  const pdfs = acta.pdfs || [];
  const photoBuckets = distributePhotosAcrossPages(fotos, pages.length);
  const photoGrid = getCompactPhotoGridConfig(fotos.length);
  const totalPhotosBadge = `FOTOS (${fotos.length} ${fotos.length === 1 ? 'ADJUNTA' : 'ADJUNTAS'})`;

  return (
    <div className={showOnScreen ? 'flex flex-col gap-6' : 'hidden print:block'}>
      {pages.map((page, pageIdx) => {
        const isLastPage = page.pageNumber === page.totalPages;
        const pageLabel = `${page.pageNumber}/${page.totalPages}`;
        const pagePhotos = photoBuckets[pageIdx] || [];
        const hasDiagonalClosure = isLastPage && page.emptySlots > 0;

        return (
          <section
            key={page.pageNumber}
            className={`print-page bg-white text-[#002244] flex flex-col ${
              forPdfCapture
                ? 'p-4 w-[1120px] min-h-[750px]'
                : showOnScreen
                  ? 'border border-[#003366]/25 shadow-sm rounded-md p-4 min-w-[1060px] max-w-[1340px] min-h-[735px] mx-auto w-full'
                  : 'w-full min-h-[186mm]'
            }`}
          >
            {/* 1. ENCABEZADO SUPERIOR */}
            <div className="shrink-0 grid grid-cols-12 items-start gap-2 pb-1.5">
              <div className="col-span-3 flex items-center gap-2.5 pt-0.5">
                {customLogoUrl ? (
                  <SafePrintImage
                    src={customLogoUrl}
                    alt="Logo principal"
                    className="w-auto h-auto max-h-8 max-w-[132px] object-contain shrink-0 block"
                    forPdfCapture={forPdfCapture}
                    compactFallback
                    fallbackLabel="Logo"
                    onSettled={onImageSettled}
                  />
                ) : (
                  <SepconLogo className="h-8 w-auto shrink-0" />
                )}
                {customPluspetrolLogoUrl ? (
                  <SafePrintImage
                    src={customPluspetrolLogoUrl}
                    alt="Pluspetrol"
                    className="w-auto h-auto max-h-8 max-w-[140px] object-contain shrink-0 block"
                    forPdfCapture={forPdfCapture}
                    compactFallback
                    fallbackLabel="Pluspetrol"
                    onSettled={onImageSettled}
                  />
                ) : (
                  <PluspetrolLogo className="h-8 w-auto shrink-0" />
                )}
              </div>

              <div className="col-span-6 flex flex-col items-center justify-center pt-1">
                <h1 className="text-[16px] leading-normal pb-1 font-extrabold tracking-tight text-[#003366] text-center uppercase">
                  ACTA DE DEVOLUCIÓN DE MATERIALES
                </h1>
              </div>

              <div className="col-span-3 flex flex-col items-end text-[8.5px] leading-normal text-[#002244] font-medium">
                <span className="font-semibold pb-0.5">{acta.codigo_formato}</span>
                <span className="tabular-nums pb-0.5">Fecha: {acta.fecha_formato}</span>
                <span className="font-bold tabular-nums pb-0.5">Página {pageLabel}</span>
              </div>
            </div>

            {/* 2. DATOS DE CABECERA */}
            <div className="grid grid-cols-12 gap-x-4 gap-y-1 py-1.5 text-[10px] leading-normal items-center">
              <div className="col-span-8 flex flex-col gap-1">
                <div className="grid grid-cols-12 items-baseline gap-2">
                  <span className="col-span-2 font-bold text-[#003366] uppercase text-[9.5px] leading-normal pb-1">
                    CLIENTE
                  </span>
                  <span className="col-span-10 font-bold text-[#002244] uppercase leading-normal pb-1 break-words">
                    {acta.cliente}
                  </span>
                </div>

                <div className="grid grid-cols-12 items-baseline gap-2">
                  <span className="col-span-2 font-bold text-[#003366] uppercase text-[9.5px] leading-normal pb-1">
                    PROYECTO
                  </span>
                  <span className="col-span-10 font-bold text-[#002244] uppercase text-center leading-normal pb-1 break-words">
                    {acta.proyecto}
                  </span>
                </div>

                <div className="grid grid-cols-12 items-baseline gap-2">
                  <span className="col-span-2 font-bold text-[#003366] uppercase text-[9.5px] leading-normal pb-1">
                    PROVEEDOR
                  </span>
                  <span className="col-span-10 font-bold text-[#002244] uppercase leading-normal pb-1 break-words">
                    {acta.proveedor}
                  </span>
                </div>
              </div>

              <div className="col-span-4 flex flex-col gap-1 border border-[#0066B3]/30 bg-[#F8FBFE] rounded px-2.5 py-1.5">
                <div className="grid grid-cols-12 items-center gap-2">
                  <span className="col-span-6 font-bold text-[#003366] uppercase text-[9px] text-right leading-normal pb-0.5">
                    FECHA
                  </span>
                  <span className="col-span-6 font-bold text-[#002244] text-center font-mono tabular-nums leading-normal pb-0.5">
                    {acta.fecha}
                  </span>
                </div>

                <div className="grid grid-cols-12 items-center gap-2">
                  <div className="col-span-6 flex flex-col items-center text-center leading-normal">
                    <span className="text-[8px] font-bold text-[#003366] uppercase pb-0.5">
                      DOCUMENTO DE DEVOLUCION
                    </span>
                    <span className="font-bold text-[#B91C1C] text-[10px] tabular-nums pb-0.5">
                      {pageLabel}
                    </span>
                  </div>
                  <div className="col-span-6 flex flex-col items-center text-center leading-normal">
                    <span className="text-[8px] font-bold text-[#003366] uppercase pb-0.5">
                      REGISTRO DE DEVOLUCIÓN N°
                    </span>
                    <span className="font-extrabold text-[#B91C1C] text-[12px] tracking-wide uppercase font-mono tabular-nums pb-0.5">
                      {acta.numero_registro}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-12 items-center gap-2">
                  <span className="col-span-6 font-bold text-[#003366] uppercase text-[9px] text-right leading-normal pb-0.5">
                    ALMACEN DESTINO
                  </span>
                  <span className="col-span-6 font-bold text-[#002244] text-center uppercase text-[10px] leading-normal pb-0.5">
                    {acta.almacen_destino}
                  </span>
                </div>
              </div>
            </div>

            {/* 3. BARRA AZUL CORPORATIVA */}
            <div className="bg-[#EBF3FA] border-y-2 border-[#0066B3] text-[#002244] px-2.5 py-1.5 my-1 grid grid-cols-12 gap-2 items-center text-[9.5px] leading-normal">
              <div className="col-span-4 flex items-baseline gap-1.5 min-w-0">
                <span className="font-extrabold text-[#003366] shrink-0 pb-1">CC</span>
                <span className="font-bold font-mono tabular-nums shrink-0 pb-1">
                  {acta.cc || (resolveCostCenterKey(acta) === 'OTROS' ? 'SIN C.C.' : '')}
                </span>
                <span className="font-bold text-[#0066B3] text-[8.5px] uppercase leading-normal pb-1 whitespace-normal break-words">
                  {acta.cc_descripcion ||
                    (resolveCostCenterKey(acta) === 'OTROS'
                      ? acta.proyecto || 'OTROS PROYECTOS / SIN C.C.'
                      : '')}
                </span>
              </div>

              <div className="col-span-2 flex items-baseline gap-1.5">
                <span className="font-extrabold text-[#003366] shrink-0 pb-1">AREA</span>
                <span className="font-bold uppercase leading-normal pb-1 break-words">{acta.area}</span>
              </div>

              <div className="col-span-3 flex items-center gap-1.5">
                <span className="font-extrabold text-[#003366] leading-normal pb-1 text-[8.5px] uppercase shrink-0">
                  ORDEN DE COMPRA /<br />RESERVA
                </span>
                <span className="font-bold font-mono tabular-nums leading-normal pb-1 break-words">{acta.orden_compra}</span>
              </div>

              <div className="col-span-3 flex items-baseline gap-1.5 min-w-0">
                <span className="font-extrabold text-[#003366] text-[8.5px] leading-normal pb-1 uppercase shrink-0">
                  {acta.documento_referencia || 'GUÍA DE REMISIÓN'}
                </span>
                <span className="font-bold font-mono tabular-nums leading-normal pb-1 whitespace-normal break-words">
                  {acta.guia_remision}
                </span>
              </div>
            </div>

            {/* 4. TABLA DE ÍTEMS (OCUPA EL ESPACIO DISPONIBLE HASTA FIRMAS EN LA ÚLTIMA HOJA) */}
            <div
              className={`mt-1 border border-[#003366]/35 flex flex-col ${
                isLastPage ? 'flex-1' : 'shrink-0'
              }`}
            >
              <table className="w-full border-collapse text-[8.5px] leading-normal shrink-0">
                <thead>
                  <tr className="bg-[#003366] text-white uppercase font-bold text-[8px] tracking-wide leading-normal">
                    <th className="py-1.5 pb-2 px-1 border-r border-white/20 w-8 text-center">ITEM</th>
                    <th className="py-1.5 pb-2 px-1 border-r border-white/20 w-20 text-center">
                      CODIGO SISTEMA
                    </th>
                    <th className="py-1.5 pb-2 px-1 border-r border-white/20 w-22 text-center">
                      CODIGO PPC
                    </th>
                    <th className="py-1.5 pb-2 px-1.5 border-r border-white/20 text-center">
                      DESCRIPCION
                    </th>
                    <th className="py-1.5 pb-2 px-1 border-r border-white/20 w-12 text-center">
                      UND/MED
                    </th>
                    <th className="py-1.5 pb-2 px-1 border-r border-white/20 w-18 text-center leading-normal">
                      CANTIDAD DEVUELTA
                    </th>
                    <th className="py-1.5 pb-2 px-1 border-r border-white/20 w-18 text-center">OC</th>
                    <th className="py-1.5 pb-2 px-1 border-r border-white/20 w-14 text-center">
                      PROVEEDOR
                    </th>
                    <th className="py-1.5 pb-2 px-1 border-r border-white/20 w-18 text-center">TAG</th>
                    <th className="py-1.5 pb-2 px-1 border-r border-white/20 w-12 text-center">
                      COLADA
                    </th>
                    <th className="py-1.5 pb-2 px-1 border-r border-white/20 w-22 text-center">SERIE</th>
                    <th className="py-1.5 pb-2 px-1 border-r border-white/20 w-22 text-center">
                      UBICACIÓN
                    </th>
                    <th className="py-1.5 pb-2 px-1 w-24 text-center">OBSERVACIONES</th>
                  </tr>
                </thead>
                <tbody>
                  {page.rows.map(({ itemNumber, data }, idx) => (
                    <tr
                      key={itemNumber}
                      className={`border-t border-[#003366]/15 leading-normal ${
                        idx % 2 === 1 ? 'bg-[#F8FBFE]' : 'bg-white'
                      }`}
                    >
                      <td className={`${photoGrid.cellPaddingClass} px-1 text-center font-bold font-mono tabular-nums leading-normal align-middle border-r border-[#003366]/15 text-[#003366]`}>
                        {itemNumber}
                      </td>
                      <td className={`${photoGrid.cellPaddingClass} px-1 text-center font-semibold font-mono leading-normal align-middle whitespace-normal break-words border-r border-[#003366]/15`}>
                        {data?.codigo_sistema || ''}
                      </td>
                      <td className={`${photoGrid.cellPaddingClass} px-1 text-center font-semibold font-mono leading-normal align-middle whitespace-normal break-words border-r border-[#003366]/15`}>
                        {data?.codigo_ppc || ''}
                      </td>
                      <td className={`${photoGrid.cellPaddingClass} px-1.5 text-left font-semibold leading-normal align-middle whitespace-normal break-words border-r border-[#003366]/15`}>
                        {data?.descripcion || ''}
                      </td>
                      <td className={`${photoGrid.cellPaddingClass} px-1 text-center font-medium leading-normal align-middle border-r border-[#003366]/15`}>
                        {data ? data.und_med : ''}
                      </td>
                      <td className={`${photoGrid.cellPaddingClass} px-1 text-center font-bold font-mono tabular-nums leading-normal align-middle border-r border-[#003366]/15`}>
                        {data?.cantidad_devuelta || ''}
                      </td>
                      <td className={`${photoGrid.cellPaddingClass} px-1 text-center font-mono tabular-nums font-semibold leading-normal align-middle whitespace-normal break-words border-r border-[#003366]/15`}>
                        {data?.oc || ''}
                      </td>
                      <td className={`${photoGrid.cellPaddingClass} px-1 text-center font-semibold leading-normal align-middle whitespace-normal break-words border-r border-[#003366]/15`}>
                        {data?.proveedor || ''}
                      </td>
                      <td className={`${photoGrid.cellPaddingClass} px-1 text-center font-mono font-semibold leading-normal align-middle whitespace-normal break-words border-r border-[#003366]/15`}>
                        {data?.tag || ''}
                      </td>
                      <td className={`${photoGrid.cellPaddingClass} px-1 text-center font-mono font-semibold leading-normal align-middle whitespace-normal break-words border-r border-[#003366]/15`}>
                        {data?.colada || ''}
                      </td>
                      <td className={`${photoGrid.cellPaddingClass} px-1 text-center font-mono tabular-nums font-semibold leading-normal align-middle whitespace-normal break-words border-r border-[#003366]/15`}>
                        {data?.serie || ''}
                      </td>
                      <td className={`${photoGrid.cellPaddingClass} px-1 text-center font-semibold leading-normal align-middle whitespace-normal break-words border-r border-[#003366]/15`}>
                        {data?.ubicacion || ''}
                      </td>
                      <td className={`${photoGrid.cellPaddingClass} px-1 text-center font-bold leading-normal align-middle whitespace-normal break-words text-[#B91C1C]`}>
                        {data?.observaciones || ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* LÍNEA DIAGONAL DE CIERRE (ANULACIÓN DE ESPACIO SOBRANTE EN LA ÚLTIMA PÁGINA) */}
              {hasDiagonalClosure && (
                <div
                  className="flex-1 relative min-h-[42px] w-full bg-white border-t border-[#003366]/25 overflow-hidden"
                  aria-label="Espacio en blanco anulado con línea diagonal de cierre"
                >
                  <svg
                    className="absolute inset-0 w-full h-full block pointer-events-none"
                    aria-hidden="true"
                  >
                    <line
                      x1="0"
                      y1="100%"
                      x2="100%"
                      y2="0"
                      stroke="black"
                      strokeWidth="1"
                    />
                  </svg>
                </div>
              )}
            </div>

            {/* 5. RECOMENDACIÓN DE ALMACENAMIENTO / COMENTARIOS */}
            <div className={`shrink-0 ${!isLastPage ? 'mt-auto pt-2' : 'mt-2'}`}>
              <div className="text-[8.5px] font-extrabold text-[#003366] uppercase tracking-wide leading-normal pb-0.5">
                RECOMENDACIÓN DE ALMACENAMIENTO / COMENTARIOS :
              </div>
              <div className="min-h-[24px] text-[9px] leading-normal text-[#002244] px-1.5 py-0.5 pb-1 whitespace-pre-wrap break-words">
                {acta.comentarios || ''}
              </div>
            </div>

            {/* 6. REGISTRO FOTOGRÁFICO / SUSTENTOS (TODAS LAS FOTOS EN CADA HOJA) */}
            {pagePhotos.length > 0 && (
              <div className="mt-1.5 shrink-0 print-photo-block print-break-avoid">
                <div className="flex items-center justify-between gap-2 text-[8px] font-extrabold text-[#003366] uppercase tracking-wide leading-normal pb-1">
                  <span className="inline-flex items-center gap-1.5">
                    <Camera className="w-3 h-3 text-[#0066B3] shrink-0" />
                    <span>REGISTRO FOTOGRÁFICO / SUSTENTOS</span>
                  </span>
                  <span className="text-[7.5px] font-extrabold text-[#0066B3] uppercase tracking-wide tabular-nums">
                    {totalPhotosBadge}
                  </span>
                </div>
                <div className={`grid ${photoGrid.colsClass} ${photoGrid.gapClass} items-stretch`}>
                  {pagePhotos.map(({ foto, globalIndex }) => (
                    <div
                      key={`${page.pageNumber}-${foto.id}`}
                      className="print-photo-card print-break-avoid w-full min-h-[80px] p-1 border border-[#003366]/60 bg-white rounded-xs flex items-center justify-center"
                    >
                      {foto.url ? (
                        <SafePrintImage
                          src={foto.url}
                          alt={foto.name || `Foto ${globalIndex}`}
                          className={`w-auto h-auto max-w-full ${photoGrid.imgMaxHeightClass} object-contain mx-auto shrink-0 block`}
                          forPdfCapture={forPdfCapture}
                          fallbackLabel="Foto no disponible"
                          onSettled={onImageSettled}
                        />
                      ) : hydratingAttachments ? (
                        <div className="flex flex-col items-center justify-center gap-0.5 text-[#0066B3] py-4">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span className="text-[6.5px] font-semibold leading-normal">Cargando...</span>
                        </div>
                      ) : (
                        <div className="w-full flex flex-col items-center justify-center gap-0.5 bg-slate-100 text-slate-500 p-2 text-center">
                          <ImageOff className="w-3.5 h-3.5 text-slate-400" />
                          <span className="text-[6.5px] font-semibold leading-normal">
                            Sin imagen
                          </span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 7. BLOQUE DE 3 FIRMAS EN LA PARTE INFERIOR */}
            <div className="mt-2 shrink-0 border border-[#003366]/35 print-break-avoid">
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
            <div className="mt-1.5 shrink-0 flex items-center justify-between text-[8.5px] leading-normal pb-1 text-[#002244]/80">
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
