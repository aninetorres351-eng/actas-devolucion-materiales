import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  ImagePlus,
  Link2,
  Loader2,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Upload,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  type ActaDevolucion,
  type ActaEnlace,
  type ActaFoto,
  type ActaItem,
  type ActaPdf,
  ALMACEN_DESTINO_OPTIONS,
  ALMACEN_SIGNER_OPTIONS,
  COST_CENTER_OPTIONS,
  type CostCenterKey,
  createEmptyItem,
  type DefaultSignature,
  type FirmanteRecord,
  getCostCenterOption,
  resolveCostCenterKey,
  type SignerArea,
} from '../types/acta';
import {
  dataUrlToBlobUrl,
  deleteActaAttachmentFromFirestore,
  fetchSingleAdjuntoDataUrl,
  formatBytes,
  hydrateActaAttachments,
  isValidExternalUrl,
  MAX_PDF_BYTES,
  PDF_TOO_LARGE_MESSAGE,
  saveActaAttachmentToFirestore,
  triggerAttachmentDownload,
} from '../lib/attachmentHelpers';
import { waitForImagesInContainer, waitForNextPaint } from '../lib/pdfExport';
import { PluspetrolLogo, SepconLogo } from './CorporateLogos';
import { SignatureBlock } from './SignaturePad';
import { BulkImportModal } from './BulkImportModal';
import { ActaPrintPages, buildPaginatedPages, isItemPopulated } from './ActaPrintPages';
import { ActaPdfPreviewModal } from './ActaPdfPreviewModal';

interface ActaDocumentProps {
  acta: ActaDevolucion;
  editingActaId?: string | null;
  onChange: (next: ActaDevolucion) => void;
  onSave: () => Promise<void>;
  onNewActa: () => void;
  onCancelEdit?: () => void;
  getNextRegistro?: (costCenterKey: CostCenterKey) => string;
  onRegistroManualEdit?: () => void;
  onCostCenterAutoNumber?: () => void;
  onBackToHistory?: () => void;
  readOnly?: boolean;
  isAdmin?: boolean;
  customLogoUrl?: string | null;
  uploadingLogo?: boolean;
  onUploadLogo?: (file: File) => Promise<void>;
  onResetLogo?: () => Promise<void>;
  customPluspetrolLogoUrl?: string | null;
  uploadingPluspetrolLogo?: boolean;
  onUploadPluspetrolLogo?: (file: File) => Promise<void>;
  onResetPluspetrolLogo?: () => Promise<void>;
  firmantesDirectory?: FirmanteRecord[];
  savingSignerArea?: SignerArea | null;
  onLookupSignerByName?: (nombre: string, area: SignerArea) => Promise<FirmanteRecord | null>;
  onSaveSignerDefault?: (payload: {
    nombre: string;
    cargo: string;
    area: SignerArea;
    sig: DefaultSignature;
  }) => Promise<void>;
  onClearAlmacenSignature?: () => void;
  saving: boolean;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function ActaDocument({
  acta,
  editingActaId = null,
  onChange,
  onSave,
  onNewActa,
  onCancelEdit,
  getNextRegistro,
  onRegistroManualEdit,
  onCostCenterAutoNumber,
  onBackToHistory,
  readOnly = false,
  isAdmin = false,
  customLogoUrl,
  uploadingLogo = false,
  onUploadLogo,
  onResetLogo,
  customPluspetrolLogoUrl,
  uploadingPluspetrolLogo = false,
  onUploadPluspetrolLogo,
  onResetPluspetrolLogo,
  firmantesDirectory = [],
  savingSignerArea = null,
  onLookupSignerByName,
  onSaveSignerDefault,
  onClearAlmacenSignature,
  saving,
  onNotify,
}: ActaDocumentProps) {
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const pluspetrolLogoInputRef = useRef<HTMLInputElement | null>(null);

  const nativePrintRootRef = useRef<HTMLDivElement | null>(null);

  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  const [uploadingPdfs, setUploadingPdfs] = useState(false);
  const [pdfLimitNotice, setPdfLimitNotice] = useState<string | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<ActaFoto | null>(null);
  const [previewPdf, setPreviewPdf] = useState<{ name: string; blobUrl: string; isBlob: boolean } | null>(null);
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [showPdfPreviewModal, setShowPdfPreviewModal] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [printActa, setPrintActa] = useState<ActaDevolucion | null>(null);
  const [linkTitle, setLinkTitle] = useState('');
  const [linkUrl, setLinkUrl] = useState('');

  const isEditing = editingActaId !== null;
  const totalPrintPages = buildPaginatedPages(acta.items).length;
  const selectedCostCenterKey = resolveCostCenterKey(acta);

  const updateField = <K extends keyof ActaDevolucion>(key: K, value: ActaDevolucion[K]) => {
    if (readOnly) return;
    onChange({ ...acta, [key]: value });
  };

  const isCustomCostCenter = selectedCostCenterKey === 'OTROS';

  const handleCostCenterChange = (nextKey: CostCenterKey) => {
    if (readOnly) return;
    const opt = getCostCenterOption(nextKey);
    const shouldAutoNumber = !isEditing && !acta.created_at && Boolean(getNextRegistro);
    const nextRegistro =
      shouldAutoNumber && getNextRegistro
        ? getNextRegistro(opt.key)
        : acta.numero_registro;

    if (shouldAutoNumber) {
      onCostCenterAutoNumber?.();
    }

    if (nextKey === 'OTROS') {
      const wasPresetProject = COST_CENTER_OPTIONS.some(
        (preset) => preset.key !== 'OTROS' && preset.proyecto === acta.proyecto
      );
      const wasPresetCc = COST_CENTER_OPTIONS.some(
        (preset) => preset.key !== 'OTROS' && preset.cc === acta.cc
      );

      onChange({
        ...acta,
        cc_key: 'OTROS',
        cc: wasPresetCc ? '' : acta.cc,
        cc_descripcion: wasPresetProject ? '' : acta.cc_descripcion,
        proyecto: wasPresetProject ? '' : acta.proyecto,
        numero_registro: nextRegistro,
      });
      return;
    }

    onChange({
      ...acta,
      cc_key: opt.key,
      cc: opt.cc,
      cc_descripcion: opt.proyecto,
      proyecto: opt.proyecto,
      numero_registro: nextRegistro,
    });
  };

  const updateItem = (id: string, field: keyof ActaItem, value: string | number) => {
    if (readOnly) return;
    const updated = acta.items.map((row) => (row.id === id ? { ...row, [field]: value } : row));
    onChange({ ...acta, items: updated });
  };

  const handleAddRows = (count: number) => {
    if (readOnly) return;
    const newRows: ActaItem[] = [];
    for (let i = 0; i < count; i++) {
      const nextNum = acta.items.length + i + 1;
      const newRow = createEmptyItem(nextNum);
      if (acta.orden_compra) newRow.oc = acta.orden_compra;
      if (acta.proveedor) newRow.proveedor = acta.proveedor;
      newRows.push(newRow);
    }
    onChange({ ...acta, items: [...acta.items, ...newRows] });
  };

  const handleRemoveRow = (id: string) => {
    if (readOnly) return;
    const filtered = acta.items
      .filter((row) => row.id !== id)
      .map((row, idx) => ({ ...row, item: idx + 1 }));
    onChange({ ...acta, items: filtered });
  };

  const handleBulkImport = (
    importedRows: Omit<ActaItem, 'id' | 'item'>[],
    mode: 'append' | 'replace'
  ) => {
    if (readOnly) return;
    // Eliminar filas vacías existentes para insertar desde la primera fila disponible sin espacios en blanco arriba ni abajo
    const baseItems =
      mode === 'replace' ? [] : acta.items.filter((row) => isItemPopulated(row));
    const combined: ActaItem[] = [
      ...baseItems,
      ...importedRows.map((row) => ({
        ...row,
        id: crypto.randomUUID(),
        item: 0,
      })),
    ].map((row, idx) => ({
      ...row,
      item: idx + 1,
    }));

    onChange({ ...acta, items: combined });
    setShowBulkModal(false);
    onNotify(
      'success',
      `Se importaron ${importedRows.length} ítem(s). Total actual: ${combined.length} materiales (${Math.max(
        1,
        Math.ceil(combined.length / 10)
      )} hoja(s) al imprimir).`
    );
  };

  const ensureActaId = (): string => {
    if (acta.id) return acta.id;
    return crypto.randomUUID();
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (readOnly) return;
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const targetActaId = ensureActaId();
    setUploadingPhotos(true);
    try {
      const uploaded: ActaFoto[] = [];
      for (const file of files) {
        const res = await saveActaAttachmentToFirestore(targetActaId, file, 'foto');
        uploaded.push({
          id: res.id,
          name: res.name,
          url: res.url,
          size: res.size,
          type: res.type,
          uploadedAt: res.uploadedAt,
          storageMode: res.storageMode,
        });
      }
      onChange({
        ...acta,
        id: targetActaId,
        fotos: [...acta.fotos, ...uploaded],
      });
      const cloudinaryCount = uploaded.filter((u) => u.storageMode === 'cloudinary').length;
      onNotify(
        'success',
        cloudinaryCount > 0
          ? `${uploaded.length} fotografía(s) subida(s) a Cloudinary y vinculada(s) en Firestore.`
          : `${uploaded.length} fotografía(s) comprimida(s) (< 120 KB) y guardada(s) en Cloud Firestore.`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al procesar fotografías.';
      onNotify('error', `Error guardando fotos: ${msg}`);
    } finally {
      setUploadingPhotos(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  const handleRemovePhoto = async (photo: ActaFoto) => {
    if (readOnly) return;
    await deleteActaAttachmentFromFirestore(acta.id, photo.id);
    onChange({
      ...acta,
      fotos: acta.fotos.filter((f) => f.id !== photo.id),
    });
  };

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (readOnly) return;
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    setPdfLimitNotice(null);
    const oversized = files.filter((f) => f.size > MAX_PDF_BYTES);
    const validFiles = files.filter((f) => f.size <= MAX_PDF_BYTES);

    if (oversized.length > 0) {
      setPdfLimitNotice(PDF_TOO_LARGE_MESSAGE);
      onNotify('error', PDF_TOO_LARGE_MESSAGE);
    }

    if (validFiles.length === 0) {
      if (pdfInputRef.current) pdfInputRef.current.value = '';
      return;
    }

    const targetActaId = ensureActaId();
    setUploadingPdfs(true);
    try {
      const uploaded: ActaPdf[] = [];
      for (const file of validFiles) {
        const res = await saveActaAttachmentToFirestore(targetActaId, file, 'pdf');
        uploaded.push({
          id: res.id,
          name: res.name,
          url: res.url,
          size: res.size,
          type: res.type,
          uploadedAt: res.uploadedAt,
          storageMode: res.storageMode,
        });
      }
      onChange({
        ...acta,
        id: targetActaId,
        pdfs: [...acta.pdfs, ...uploaded],
      });
      onNotify(
        'success',
        `${uploaded.length} PDF(s) guardado(s) en Cloud Firestore.`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al guardar PDF.';
      onNotify('error', msg);
    } finally {
      setUploadingPdfs(false);
      if (pdfInputRef.current) pdfInputRef.current.value = '';
    }
  };

  const handleRemovePdf = async (pdf: ActaPdf) => {
    if (readOnly) return;
    await deleteActaAttachmentFromFirestore(acta.id, pdf.id);
    onChange({
      ...acta,
      pdfs: acta.pdfs.filter((p) => p.id !== pdf.id),
    });
  };

  const resolvePdfUrl = async (pdf: ActaPdf): Promise<string | null> => {
    if (pdf.url) return pdf.url;
    if (!acta.id) return null;
    const loaded = await fetchSingleAdjuntoDataUrl(acta.id, pdf.id);
    if (loaded) {
      onChange({
        ...acta,
        pdfs: acta.pdfs.map((p) => (p.id === pdf.id ? { ...p, url: loaded } : p)),
      });
    }
    return loaded;
  };

  const handleOpenPdfPreview = async (pdf: ActaPdf) => {
    try {
      const resolved = await resolvePdfUrl(pdf);
      if (!resolved) {
        onNotify('error', 'No se encontró el contenido del PDF en Firestore.');
        return;
      }
      const isData = resolved.startsWith('data:');
      const blobUrl = isData ? dataUrlToBlobUrl(resolved, 'application/pdf') : resolved;
      setPreviewPdf((prev) => {
        if (prev?.isBlob && prev.blobUrl !== blobUrl) {
          URL.revokeObjectURL(prev.blobUrl);
        }
        return { name: pdf.name, blobUrl, isBlob: isData };
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'No se pudo abrir el PDF.';
      onNotify('error', msg);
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
      const msg = err instanceof Error ? err.message : 'No se pudo descargar el PDF.';
      onNotify('error', msg);
    }
  };

  const closePdfPreview = () => {
    if (previewPdf?.isBlob) {
      URL.revokeObjectURL(previewPdf.blobUrl);
    }
    setPreviewPdf(null);
  };

  const previewPdfRef = useRef(previewPdf);
  previewPdfRef.current = previewPdf;
  useEffect(() => {
    return () => {
      if (previewPdfRef.current?.isBlob) {
        URL.revokeObjectURL(previewPdfRef.current.blobUrl);
      }
    };
  }, []);

  const handleAddExternalLink = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    const cleanUrl = linkUrl.trim();
    if (!isValidExternalUrl(cleanUrl)) {
      onNotify('error', 'Ingrese una URL válida que comience con https:// o http://');
      return;
    }
    const newLink: ActaEnlace = {
      id: crypto.randomUUID(),
      title: linkTitle.trim() || 'Expediente / Enlace externo',
      url: cleanUrl,
      addedAt: new Date().toISOString(),
    };
    onChange({
      ...acta,
      enlaces: [...(acta.enlaces || []), newLink],
    });
    setLinkTitle('');
    setLinkUrl('');
    onNotify('success', 'Enlace externo agregado al acta.');
  };

  const handleRemoveExternalLink = (id: string) => {
    if (readOnly) return;
    onChange({
      ...acta,
      enlaces: (acta.enlaces || []).filter((l) => l.id !== id),
    });
  };

  const handleDirectDownloadPdf = async () => {
    if (exportingPdf) return;
    const PRINT_BLOCKED_MSG =
      'Para descargar o imprimir, abre la app en una pestaña nueva o usa Imprimir (Navegador)';
    const previousTitle = document.title;
    const hasMissingPhotos = (acta.fotos || []).some((f) => !f.url);

    const runPrint = (numeroRegistro?: string) => {
      const numeroActa =
        (numeroRegistro || 'SIN_REGISTRO').trim().replace(/[^a-zA-Z0-9_-]/g, '_') ||
        'SIN_REGISTRO';
      document.title = 'Acta_' + numeroActa;

      let beforePrintFired = false;
      let afterPrintFired = false;
      const onBeforePrint = () => {
        beforePrintFired = true;
      };
      const cleanupTitle = () => {
        afterPrintFired = true;
        document.title = previousTitle;
        setPrintActa(null);
        window.removeEventListener('beforeprint', onBeforePrint);
        window.removeEventListener('afterprint', cleanupTitle);
      };
      window.addEventListener('beforeprint', onBeforePrint, { once: true });
      window.addEventListener('afterprint', cleanupTitle, { once: true });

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
        cleanupTitle();
        onNotify('info', PRINT_BLOCKED_MSG);
        return;
      }

      const elapsed = Date.now() - startedAt;
      if (inIframe && !beforePrintFired && !afterPrintFired && elapsed < 100) {
        window.setTimeout(() => {
          if (!beforePrintFired && !afterPrintFired) {
            cleanupTitle();
            onNotify('info', PRINT_BLOCKED_MSG);
          }
        }, 250);
      }
    };

    if (!hasMissingPhotos) {
      runPrint(acta.numero_registro);
      return;
    }

    setExportingPdf(true);
    try {
      const hydrated = await hydrateActaAttachments(acta);
      setPrintActa(hydrated);
      await waitForNextPaint(3);

      if (nativePrintRootRef.current) {
        await waitForImagesInContainer(nativePrintRootRef.current, 10000);
      }
      await waitForNextPaint(1);

      runPrint(hydrated.numero_registro);
    } catch (err: unknown) {
      document.title = previousTitle;
      setPrintActa(null);
      const msg = err instanceof Error ? err.message : 'No se pudo preparar la impresión del PDF.';
      onNotify('error', msg);
    } finally {
      setExportingPdf(false);
    }
  };

  const handleOpenPreviewModal = () => {
    setShowPdfPreviewModal(true);
  };

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onUploadLogo) return;
    try {
      await onUploadLogo(file);
    } finally {
      if (logoInputRef.current) logoInputRef.current.value = '';
    }
  };

  const handlePluspetrolLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onUploadPluspetrolLogo) return;
    try {
      await onUploadPluspetrolLogo(file);
    } finally {
      if (pluspetrolLogoInputRef.current) pluspetrolLogoInputRef.current.value = '';
    }
  };

  const creatorLabel = acta.creado_por_nombre
    ? `${acta.creado_por_nombre}${acta.creado_por_cargo ? ` - ${acta.creado_por_cargo}` : ''}`
    : acta.creado_por_email || '';

  return (
    <div className="flex flex-col gap-4">
      {/* Barra de herramientas superior (oculta al imprimir) */}
      <div className="no-print bg-white border border-[#003366]/15 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#002244]">
          {onBackToHistory && (
            <button
              type="button"
              onClick={onBackToHistory}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#003366] bg-[#EBF3FA] hover:bg-[#D8E8F7] rounded transition-colors cursor-pointer mr-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Volver al Historial
            </button>
          )}

          <span className="font-bold text-[#003366]">
            {readOnly
              ? `Visualizando Registro ${acta.numero_registro || 'Sin N°'}`
              : acta.id
                ? `Editando Registro ${acta.numero_registro || 'Sin N°'}`
                : 'Nueva Acta de Devolución'}
          </span>

          {readOnly && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600">
              · <Lock className="w-3 h-3" /> Solo Lectura
            </span>
          )}

          {isEditing && !readOnly && (
            <>
              <span className="text-slate-300">|</span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold bg-[#EBF3FA] text-[#003366] border border-[#0066B3]/40 rounded-xs">
                <Pencil className="w-3 h-3 text-[#0066B3]" />
                Editando {acta.numero_registro}
              </span>
            </>
          )}
          <span className="text-slate-300">|</span>
          <span className="text-slate-600 tabular-nums">
            {acta.items.length} ítem(s) · {totalPrintPages} hoja(s) A4 al imprimir
          </span>
          {creatorLabel && (
            <>
              <span className="text-slate-300">|</span>
              <span className="text-slate-600">
                Creado por: <strong className="text-[#002244]">{creatorLabel}</strong>
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!readOnly && !isEditing && (
            <button
              type="button"
              onClick={onNewActa}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#003366] bg-[#EBF3FA] hover:bg-[#D8E8F7] border border-[#0066B3]/25 rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Nueva Acta
            </button>
          )}

          <button
            type="button"
            onClick={handleOpenPreviewModal}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border rounded-md transition-colors cursor-pointer whitespace-nowrap bg-white text-[#003366] hover:bg-[#EBF3FA] border-[#0066B3]/35"
          >
            <Eye className="w-3.5 h-3.5 text-[#0066B3]" />
            Vista Previa PDF ({totalPrintPages} pág.)
          </button>

          <button
            type="button"
            onClick={handleDirectDownloadPdf}
            disabled={exportingPdf}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#002244] bg-white hover:bg-slate-50 border border-[#003366]/30 disabled:opacity-60 rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            {exportingPdf ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0066B3]" />
            ) : (
              <Download className="w-3.5 h-3.5 text-[#0066B3]" />
            )}
            {exportingPdf ? 'Preparando PDF...' : 'Descargar PDF / Imprimir'}
          </button>

          {!readOnly && isEditing && onCancelEdit && (
            <button
              type="button"
              onClick={onCancelEdit}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 disabled:opacity-60 rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5" />
              Cancelar Edición
            </button>
          )}

          {!readOnly && (
            <button
              type="button"
              onClick={onSave}
              disabled={saving}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white disabled:opacity-60 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                isEditing
                  ? 'bg-[#0066B3] hover:bg-[#005599]'
                  : 'bg-[#003366] hover:bg-[#004488]'
              }`}
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              {saving
                ? isEditing
                  ? 'Actualizando...'
                  : 'Guardando...'
                : isEditing
                  ? 'Actualizar Acta'
                  : 'Guardar en Nube'}
            </button>
          )}
        </div>
      </div>

      {/* MODO DOCUMENTO EN PANTALLA (Oculto al imprimir) */}
      <div className="no-print overflow-x-auto pb-2">
          <div className="bg-white border border-[#003366]/20 shadow-sm rounded-md p-4 sm:p-5 min-w-[1060px] max-w-[1340px] mx-auto text-[#002244]">
            {/* 1. ENCABEZADO SUPERIOR */}
            <div className="grid grid-cols-12 items-start gap-2 pb-2">
              <div className="col-span-3 flex flex-col items-start gap-1 pt-1">
                <div className="flex items-center gap-2.5">
                  {customLogoUrl ? (
                    <img
                      src={customLogoUrl}
                      alt="Logo principal"
                      crossOrigin="anonymous"
                      className="h-9 max-w-[140px] w-auto object-contain shrink-0"
                    />
                  ) : (
                    <SepconLogo className="h-9 w-auto shrink-0" />
                  )}
                  <PluspetrolLogo
                    src={customPluspetrolLogoUrl}
                    className="h-9 max-w-[146px] w-auto object-contain shrink-0"
                  />
                </div>

                {isAdmin && !readOnly && (onUploadLogo || onUploadPluspetrolLogo) && (
                  <div className="no-print flex flex-wrap items-center gap-1.5">
                    {onUploadLogo && (
                      <>
                        <input
                          ref={logoInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={handleLogoFileChange}
                          className="hidden"
                        />
                        <button
                          type="button"
                          disabled={uploadingLogo}
                          onClick={() => logoInputRef.current?.click()}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[9.5px] font-semibold text-[#003366]/80 hover:text-[#003366] bg-[#EBF3FA]/80 hover:bg-[#D8E8F7] border border-[#0066B3]/25 rounded-xs transition-colors cursor-pointer disabled:opacity-60"
                          title="Cambiar logo principal en todas las actas y vistas previas (solo administrador)"
                        >
                          {uploadingLogo ? (
                            <Loader2 className="w-2.5 h-2.5 animate-spin" />
                          ) : (
                            <Camera className="w-2.5 h-2.5 text-[#0066B3]" />
                          )}
                          <span>{uploadingLogo ? 'Guardando...' : 'Cambiar Logo'}</span>
                        </button>

                        {customLogoUrl && onResetLogo && (
                          <button
                            type="button"
                            disabled={uploadingLogo}
                            onClick={() => void onResetLogo()}
                            className="inline-flex items-center gap-0.5 px-1 py-0.5 text-[9.5px] font-medium text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-xs transition-colors cursor-pointer disabled:opacity-50"
                            title="Restaurar logo principal por defecto"
                          >
                            <RotateCcw className="w-2.5 h-2.5" />
                          </button>
                        )}
                      </>
                    )}

                    {onUploadPluspetrolLogo && (
                      <>
                        <input
                          ref={pluspetrolLogoInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={handlePluspetrolLogoFileChange}
                          className="hidden"
                        />
                        <button
                          type="button"
                          disabled={uploadingPluspetrolLogo}
                          onClick={() => pluspetrolLogoInputRef.current?.click()}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[9.5px] font-semibold text-[#003366]/80 hover:text-[#003366] bg-[#EBF3FA]/80 hover:bg-[#D8E8F7] border border-[#0066B3]/25 rounded-xs transition-colors cursor-pointer disabled:opacity-60"
                          title="Cambiar logo de Pluspetrol en todas las actas, vistas previas y PDFs (solo administrador)"
                        >
                          {uploadingPluspetrolLogo ? (
                            <Loader2 className="w-2.5 h-2.5 animate-spin" />
                          ) : (
                            <Camera className="w-2.5 h-2.5 text-[#0066B3]" />
                          )}
                          <span>
                            {uploadingPluspetrolLogo ? 'Guardando...' : 'Logo Pluspetrol'}
                          </span>
                        </button>

                        {customPluspetrolLogoUrl && onResetPluspetrolLogo && (
                          <button
                            type="button"
                            disabled={uploadingPluspetrolLogo}
                            onClick={() => void onResetPluspetrolLogo()}
                            className="inline-flex items-center gap-0.5 px-1 py-0.5 text-[9.5px] font-medium text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-xs transition-colors cursor-pointer disabled:opacity-50"
                            title="Restaurar logo de Pluspetrol por defecto"
                          >
                            <RotateCcw className="w-2.5 h-2.5" />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>

              <div className="col-span-6 flex flex-col items-center justify-center pt-1.5">
                <h1 className="text-[16px] sm:text-[18px] font-extrabold tracking-tight text-[#003366] text-center uppercase">
                  ACTA DE DEVOLUCIÓN DE MATERIALES
                </h1>
              </div>

              <div className="col-span-3 flex flex-col items-end text-[9px] leading-tight text-[#002244]/85 font-medium">
                <input
                  type="text"
                  readOnly={readOnly}
                  value={acta.codigo_formato}
                  onChange={(e) => updateField('codigo_formato', e.target.value)}
                  aria-label="Código de formato"
                  className="text-right w-full bg-transparent focus:outline-none focus:border-b focus:border-[#0066B3] font-semibold"
                />
                <div className="flex items-center justify-end gap-1 w-full">
                  <span>Fecha:</span>
                  <input
                    type="text"
                    readOnly={readOnly}
                    value={acta.fecha_formato}
                    onChange={(e) => updateField('fecha_formato', e.target.value)}
                    aria-label="Fecha de formato"
                    className="text-right w-16 bg-transparent focus:outline-none focus:border-b focus:border-[#0066B3] tabular-nums"
                  />
                </div>
                <span className="tabular-nums font-semibold">
                  Página 1/{totalPrintPages}
                </span>
              </div>
            </div>

            {/* 2. BLOQUE DE DATOS DE CABECERA */}
            <div className="grid grid-cols-12 gap-x-4 gap-y-1.5 py-2 text-[11px] items-center">
              <div className="col-span-8 flex flex-col gap-1.5">
                <div className="grid grid-cols-12 items-center gap-2">
                  <label className="col-span-2 font-bold text-[#003366] uppercase text-[10px]">
                    CLIENTE
                  </label>
                  <div className="col-span-10">
                    <input
                      type="text"
                      readOnly={readOnly}
                      value={acta.cliente}
                      onChange={(e) => updateField('cliente', e.target.value.toUpperCase())}
                      className="w-full font-bold text-[#002244] uppercase bg-transparent border-b border-transparent hover:border-[#0066B3]/35 focus:border-[#003366] focus:outline-none px-1 py-0.5"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-12 items-center gap-2">
                  <label className="col-span-2 font-bold text-[#003366] uppercase text-[10px]">
                    PROYECTO
                  </label>
                  <div className="col-span-10">
                    <input
                      type="text"
                      readOnly={readOnly}
                      value={acta.proyecto}
                      onChange={(e) => {
                        const nextProyecto = e.target.value.toUpperCase();
                        if (isCustomCostCenter) {
                          onChange({
                            ...acta,
                            cc_key: 'OTROS',
                            proyecto: nextProyecto,
                            cc_descripcion: nextProyecto,
                          });
                        } else {
                          updateField('proyecto', nextProyecto);
                        }
                      }}
                      placeholder={
                        isCustomCostCenter
                          ? 'ESCRIBA LIBREMENTE EL NOMBRE DEL PROYECTO...'
                          : 'NOMBRE DEL PROYECTO'
                      }
                      className={`w-full font-bold text-[#002244] uppercase text-center focus:outline-none px-1.5 py-0.5 ${
                        isCustomCostCenter && !readOnly
                          ? 'bg-purple-50/70 border border-purple-400/70 rounded-xs focus:border-purple-700'
                          : 'bg-transparent border-b border-transparent hover:border-[#0066B3]/35 focus:border-[#003366]'
                      }`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-12 items-center gap-2">
                  <label className="col-span-2 font-bold text-[#003366] uppercase text-[10px]">
                    PROVEEDOR
                  </label>
                  <div className="col-span-10">
                    <input
                      type="text"
                      readOnly={readOnly}
                      value={acta.proveedor}
                      onChange={(e) => updateField('proveedor', e.target.value.toUpperCase())}
                      placeholder="PROVEEDOR"
                      className="w-full font-bold text-[#002244] uppercase bg-transparent border-b border-transparent hover:border-[#0066B3]/35 focus:border-[#003366] focus:outline-none px-1 py-0.5"
                    />
                  </div>
                </div>
              </div>

              <div className="col-span-4 flex flex-col gap-1.5 border border-[#0066B3]/25 bg-[#F8FBFE] rounded px-3 py-2">
                <div className="grid grid-cols-12 items-center gap-2">
                  <label className="col-span-6 font-bold text-[#003366] uppercase text-[10px] text-right">
                    FECHA
                  </label>
                  <div className="col-span-6">
                    <input
                      type="text"
                      readOnly={readOnly}
                      value={acta.fecha}
                      onChange={(e) => updateField('fecha', e.target.value)}
                      placeholder="DD/MM/AAAA"
                      className="w-full font-bold text-[#002244] text-center font-mono tabular-nums bg-transparent border-b border-[#0066B3]/30 focus:border-[#003366] focus:outline-none py-0.5"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-12 items-center gap-2">
                  <div className="col-span-6 flex flex-col items-center text-center leading-tight">
                    <span className="text-[8.5px] font-bold text-[#003366] uppercase">
                      DOCUMENTO DE DEVOLUCION
                    </span>
                    <input
                      type="text"
                      readOnly={readOnly}
                      value={acta.documento_devolucion}
                      onChange={(e) => updateField('documento_devolucion', e.target.value)}
                      className="w-16 text-center font-bold text-[#B91C1C] text-[11px] tabular-nums bg-transparent border-b border-transparent focus:border-[#003366] focus:outline-none"
                    />
                  </div>
                  <div className="col-span-6 flex flex-col items-center text-center leading-tight">
                    <span className="text-[8.5px] font-bold text-[#003366] uppercase">
                      REGISTRO DE DEVOLUCIÓN N°
                    </span>
                    <input
                      type="text"
                      readOnly={readOnly || isEditing}
                      value={acta.numero_registro}
                      onChange={(e) => {
                        if (isEditing) return;
                        onRegistroManualEdit?.();
                        updateField('numero_registro', e.target.value.toUpperCase());
                      }}
                      title={
                        isEditing
                          ? 'El N° de Registro se mantiene intacto al actualizar un acta existente'
                          : undefined
                      }
                      placeholder="AD0001"
                      className={`w-full text-center font-extrabold text-[#B91C1C] text-[13px] tracking-wide uppercase font-mono tabular-nums bg-transparent border-b border-[#0066B3]/35 focus:border-[#003366] focus:outline-none ${
                        isEditing ? 'cursor-not-allowed opacity-90' : ''
                      }`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-12 items-center gap-2 pt-0.5">
                  <label
                    htmlFor="acta-almacen-destino"
                    className="col-span-6 font-bold text-[#003366] uppercase text-[9.5px] text-right"
                  >
                    ALMACEN DESTINO
                  </label>
                  <div className="col-span-6">
                    <select
                      id="acta-almacen-destino"
                      disabled={readOnly}
                      value={acta.almacen_destino}
                      onChange={(e) => updateField('almacen_destino', e.target.value)}
                      className="w-full font-bold text-[#002244] text-center uppercase text-[10px] bg-white/85 border border-[#0066B3]/30 rounded-xs focus:border-[#003366] focus:outline-none py-0.5 px-1 cursor-pointer disabled:opacity-80 disabled:cursor-default"
                    >
                      {!ALMACEN_DESTINO_OPTIONS.includes(
                        acta.almacen_destino as (typeof ALMACEN_DESTINO_OPTIONS)[number]
                      ) &&
                        acta.almacen_destino && (
                          <option value={acta.almacen_destino}>{acta.almacen_destino}</option>
                        )}
                      {ALMACEN_DESTINO_OPTIONS.map((almacen) => (
                        <option key={almacen} value={almacen}>
                          {almacen}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            </div>

            {/* 3. BARRA CORPORATIVA DESTACADA */}
            <div className="bg-[#EBF3FA] border-y-2 border-[#0066B3] text-[#002244] px-2.5 py-2 my-1.5 grid grid-cols-12 gap-2 items-center text-[10px]">
              <div className="col-span-4 flex items-center gap-1.5 min-w-0">
                <label
                  htmlFor="acta-cc-select"
                  className="font-extrabold text-[#003366] shrink-0"
                >
                  CC
                </label>
                <div className="flex-1 min-w-0 flex flex-col gap-1">
                  <select
                    id="acta-cc-select"
                    disabled={readOnly}
                    value={selectedCostCenterKey}
                    onChange={(e) => handleCostCenterChange(e.target.value as CostCenterKey)}
                    className="w-full min-w-0 font-bold text-[#002244] bg-white/90 px-2 py-1 rounded-xs border border-[#0066B3]/35 focus:border-[#003366] focus:outline-none text-[9.5px] cursor-pointer disabled:opacity-80 disabled:cursor-default truncate"
                  >
                    {COST_CENTER_OPTIONS.map((opt) => (
                      <option key={opt.key} value={opt.key}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  {isCustomCostCenter && (
                    <input
                      type="text"
                      readOnly={readOnly}
                      value={acta.cc}
                      onChange={(e) =>
                        onChange({
                          ...acta,
                          cc_key: 'OTROS',
                          cc: e.target.value.toUpperCase(),
                        })
                      }
                      placeholder="Escriba C.C. manual (ej. 4500.10 o SIN C.C.)"
                      className="w-full min-w-0 font-bold font-mono text-[#002244] uppercase bg-white px-2 py-0.5 rounded-xs border border-purple-400 focus:border-purple-700 focus:outline-none text-[9.5px]"
                      title="Centro de Costo manual para Otros Proyectos / Sin C.C."
                    />
                  )}
                </div>
              </div>

              <div className="col-span-2 flex items-center gap-1.5">
                <span className="font-extrabold text-[#003366] shrink-0">AREA</span>
                <input
                  type="text"
                  readOnly={readOnly}
                  value={acta.area}
                  onChange={(e) => updateField('area', e.target.value.toUpperCase())}
                  placeholder="E&I"
                  className="w-full font-bold text-[#002244] uppercase text-center bg-white/70 px-1.5 py-0.5 rounded-xs border border-[#0066B3]/25 focus:border-[#003366] focus:outline-none"
                />
              </div>

              <div className="col-span-3 flex items-center gap-1.5">
                <span className="font-extrabold text-[#003366] leading-tight text-[9px] uppercase shrink-0">
                  ORDEN DE COMPRA /<br />RESERVA
                </span>
                <input
                  type="text"
                  readOnly={readOnly}
                  value={acta.orden_compra}
                  onChange={(e) => updateField('orden_compra', e.target.value.toUpperCase())}
                  placeholder="3100144103"
                  className="w-full font-bold font-mono tabular-nums text-[#002244] text-center bg-white/70 px-1.5 py-0.5 rounded-xs border border-[#0066B3]/25 focus:border-[#003366] focus:outline-none"
                />
              </div>

              <div className="col-span-3 flex items-center gap-1.5 min-w-0">
                <input
                  type="text"
                  readOnly={readOnly}
                  value={acta.documento_referencia}
                  onChange={(e) =>
                    updateField('documento_referencia', e.target.value.toUpperCase())
                  }
                  className="w-24 font-extrabold text-[#003366] text-[9px] leading-tight uppercase bg-transparent focus:outline-none shrink-0"
                  title="Tipo de documento de referencia"
                />
                <input
                  type="text"
                  readOnly={readOnly}
                  value={acta.guia_remision}
                  onChange={(e) => updateField('guia_remision', e.target.value.toUpperCase())}
                  placeholder="T001-00034201"
                  className="w-full min-w-0 font-bold font-mono tabular-nums text-[#002244] text-center bg-white/70 px-1.5 py-0.5 rounded-xs border border-[#0066B3]/25 focus:border-[#003366] focus:outline-none"
                />
              </div>
            </div>

            {/* 4. TABLA DINÁMICA DE MATERIALES */}
            <div className="mt-1 border border-[#003366]/30">
              <table className="w-full border-collapse text-[9.5px]">
                <thead>
                  <tr className="bg-[#003366] text-white uppercase font-bold text-[8.5px] tracking-wide">
                    <th className="py-2 px-1 border-r border-white/20 w-9 text-center">ITEM</th>
                    <th className="py-2 px-1.5 border-r border-white/20 w-22 text-center">
                      CODIGO SISTEMA
                    </th>
                    <th className="py-2 px-1.5 border-r border-white/20 w-24 text-center">
                      CODIGO PPC
                    </th>
                    <th className="py-2 px-2 border-r border-white/20 text-center">DESCRIPCION</th>
                    <th className="py-2 px-1 border-r border-white/20 w-13 text-center">UND/MED</th>
                    <th className="py-2 px-1.5 border-r border-white/20 w-20 text-center leading-tight">
                      CANTIDAD DEVUELTA
                    </th>
                    <th className="py-2 px-1.5 border-r border-white/20 w-20 text-center">OC</th>
                    <th className="py-2 px-1.5 border-r border-white/20 w-16 text-center">
                      PROVEEDOR
                    </th>
                    <th className="py-2 px-1.5 border-r border-white/20 w-20 text-center">TAG</th>
                    <th className="py-2 px-1.5 border-r border-white/20 w-14 text-center">COLADA</th>
                    <th className="py-2 px-1.5 border-r border-white/20 w-24 text-center">SERIE</th>
                    <th className="py-2 px-1.5 border-r border-white/20 w-24 text-center">
                      UBICACIÓN
                    </th>
                    <th className="py-2 px-1.5 w-28 text-center">OBSERVACIONES</th>
                    {!readOnly && (
                      <th className="py-2 px-1 w-8 text-center border-l border-white/20">
                        <span className="sr-only">Eliminar</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {acta.items.length === 0 ? (
                    <tr className="border-t border-[#003366]/15 bg-[#F8FBFE]/70">
                      <td
                        colSpan={readOnly ? 13 : 14}
                        className="py-7 px-4 text-center text-xs text-slate-500"
                      >
                        {readOnly
                          ? 'Esta acta no tiene materiales registrados.'
                          : 'Tabla vacía (0 filas). Usa "+ Agregar Fila", "+ Agregar 5 filas" o "Carga Masiva (Pegar desde Excel / CSV)" para añadir materiales.'}
                      </td>
                    </tr>
                  ) : (
                    acta.items.map((row, idx) => (
                    <tr
                      key={row.id}
                      className={`border-t border-[#003366]/15 ${
                        idx % 2 === 1 ? 'bg-[#F8FBFE]' : 'bg-white'
                      } hover:bg-[#EBF3FA]/50`}
                    >
                      <td className="py-1 px-1 text-center font-bold font-mono tabular-nums border-r border-[#003366]/15 text-[#003366]">
                        {row.item}
                      </td>
                      <td className="p-0.5 border-r border-[#003366]/15">
                        <input
                          type="text"
                          readOnly={readOnly}
                          value={row.codigo_sistema}
                          onChange={(e) =>
                            updateItem(row.id, 'codigo_sistema', e.target.value.toUpperCase())
                          }
                          className="w-full text-center font-semibold font-mono bg-transparent px-1 py-1 focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#0066B3]"
                        />
                      </td>
                      <td className="p-0.5 border-r border-[#003366]/15">
                        <input
                          type="text"
                          readOnly={readOnly}
                          value={row.codigo_ppc}
                          onChange={(e) =>
                            updateItem(row.id, 'codigo_ppc', e.target.value.toUpperCase())
                          }
                          className="w-full text-center font-semibold font-mono bg-transparent px-1 py-1 focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#0066B3]"
                        />
                      </td>
                      <td className="p-0.5 border-r border-[#003366]/15">
                        <input
                          type="text"
                          readOnly={readOnly}
                          value={row.descripcion}
                          onChange={(e) =>
                            updateItem(row.id, 'descripcion', e.target.value.toUpperCase())
                          }
                          placeholder={readOnly ? '' : 'Descripción del material...'}
                          className="w-full text-left font-semibold bg-transparent px-1.5 py-1 focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#0066B3]"
                        />
                      </td>
                      <td className="p-0.5 border-r border-[#003366]/15">
                        <input
                          type="text"
                          readOnly={readOnly}
                          value={row.und_med}
                          onChange={(e) => updateItem(row.id, 'und_med', e.target.value)}
                          className="w-full text-center font-medium bg-transparent px-1 py-1 focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#0066B3]"
                        />
                      </td>
                      <td className="p-0.5 border-r border-[#003366]/15">
                        <input
                          type="text"
                          readOnly={readOnly}
                          value={row.cantidad_devuelta}
                          onChange={(e) =>
                            updateItem(row.id, 'cantidad_devuelta', e.target.value)
                          }
                          className="w-full text-center font-bold font-mono tabular-nums bg-transparent px-1 py-1 focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#0066B3]"
                        />
                      </td>
                      <td className="p-0.5 border-r border-[#003366]/15">
                        <input
                          type="text"
                          readOnly={readOnly}
                          value={row.oc}
                          onChange={(e) =>
                            updateItem(row.id, 'oc', e.target.value.toUpperCase())
                          }
                          className="w-full text-center font-mono tabular-nums font-semibold bg-transparent px-1 py-1 focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#0066B3]"
                        />
                      </td>
                      <td className="p-0.5 border-r border-[#003366]/15">
                        <input
                          type="text"
                          readOnly={readOnly}
                          value={row.proveedor}
                          onChange={(e) =>
                            updateItem(row.id, 'proveedor', e.target.value.toUpperCase())
                          }
                          className="w-full text-center font-semibold bg-transparent px-1 py-1 focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#0066B3]"
                        />
                      </td>
                      <td className="p-0.5 border-r border-[#003366]/15">
                        <input
                          type="text"
                          readOnly={readOnly}
                          value={row.tag}
                          onChange={(e) =>
                            updateItem(row.id, 'tag', e.target.value.toUpperCase())
                          }
                          className="w-full text-center font-mono font-semibold bg-transparent px-1 py-1 focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#0066B3]"
                        />
                      </td>
                      <td className="p-0.5 border-r border-[#003366]/15">
                        <input
                          type="text"
                          readOnly={readOnly}
                          value={row.colada}
                          onChange={(e) =>
                            updateItem(row.id, 'colada', e.target.value.toUpperCase())
                          }
                          className="w-full text-center font-mono font-semibold bg-transparent px-1 py-1 focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#0066B3]"
                        />
                      </td>
                      <td className="p-0.5 border-r border-[#003366]/15">
                        <input
                          type="text"
                          readOnly={readOnly}
                          value={row.serie}
                          onChange={(e) =>
                            updateItem(row.id, 'serie', e.target.value.toUpperCase())
                          }
                          className="w-full text-center font-mono tabular-nums font-semibold bg-transparent px-1 py-1 focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#0066B3]"
                        />
                      </td>
                      <td className="p-0.5 border-r border-[#003366]/15">
                        <input
                          type="text"
                          readOnly={readOnly}
                          value={row.ubicacion}
                          onChange={(e) =>
                            updateItem(row.id, 'ubicacion', e.target.value.toUpperCase())
                          }
                          className="w-full text-center font-semibold bg-transparent px-1 py-1 focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#0066B3]"
                        />
                      </td>
                      <td className="p-0.5">
                        <input
                          type="text"
                          readOnly={readOnly}
                          value={row.observaciones}
                          onChange={(e) =>
                            updateItem(row.id, 'observaciones', e.target.value.toUpperCase())
                          }
                          className="w-full text-center font-bold text-[#B91C1C] bg-transparent px-1 py-1 focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#0066B3]"
                        />
                      </td>
                      {!readOnly && (
                        <td className="p-0.5 text-center border-l border-[#003366]/15">
                          <button
                            type="button"
                            onClick={() => handleRemoveRow(row.id)}
                            className="p-1 text-slate-400 hover:text-red-700 cursor-pointer"
                            title="Eliminar fila"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                    ))
                  )}
                </tbody>
              </table>

              {/* Barra inferior de acciones de tabla */}
              <div className="px-3 py-2 bg-[#F8FBFE] border-t border-[#003366]/15 flex flex-wrap items-center justify-between gap-2">
                {!readOnly ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleAddRows(1)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#003366] bg-[#EBF3FA] hover:bg-[#D8E8F7] border border-[#0066B3]/30 rounded transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Agregar Fila
                    </button>

                    <button
                      type="button"
                      onClick={() => handleAddRows(5)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#003366] bg-white hover:bg-[#EBF3FA] border border-[#0066B3]/30 rounded transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#0066B3]" />
                      Agregar 5 filas
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowBulkModal(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-[#0066B3] hover:bg-[#005599] rounded transition-colors cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      Carga Masiva (Pegar desde Excel / CSV)
                    </button>
                  </div>
                ) : (
                  <span className="text-[11px] font-semibold text-slate-500">
                    Documento en modo de consulta (Solo Lectura)
                  </span>
                )}

                <span className="text-[11px] text-slate-600 tabular-nums">
                  Total de ítems: <strong className="text-[#003366]">{acta.items.length}</strong> ·
                  Impresión automática: <strong className="text-[#003366]">{totalPrintPages}</strong>{' '}
                  hoja(s) A4 (10 ítems/hoja)
                </span>
              </div>
            </div>

            {/* 5. RECOMENDACIÓN DE ALMACENAMIENTO / COMENTARIOS */}
            <div className="mt-3">
              <label
                htmlFor="acta-comentarios"
                className="block text-[9.5px] font-extrabold text-[#003366] uppercase tracking-wide mb-1"
              >
                RECOMENDACIÓN DE ALMACENAMIENTO / COMENTARIOS :
              </label>
              <textarea
                id="acta-comentarios"
                rows={2}
                readOnly={readOnly}
                value={acta.comentarios}
                onChange={(e) => updateField('comentarios', e.target.value)}
                placeholder={
                  readOnly
                    ? ''
                    : 'Escriba aquí las recomendaciones de almacenamiento, estado de conservación de los materiales devueltos u observaciones generales...'
                }
                className="w-full text-[10px] text-[#002244] bg-[#F8FBFE] border border-[#0066B3]/30 rounded-xs px-2.5 py-1.5 focus:outline-none focus:border-[#003366]"
              />
            </div>

            {/* 6. EVIDENCIA FOTOGRÁFICA EN CUADRÍCULA HORIZONTAL */}
            <div className="mt-3">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2">
                  <Camera className="w-4 h-4 text-[#0066B3]" />
                  <span className="text-xs font-bold text-[#003366] uppercase">
                    Registro Fotográfico ({acta.fotos.length})
                  </span>
                </div>

                {!readOnly && (
                  <div className="flex items-center gap-2">
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handlePhotoUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => photoInputRef.current?.click()}
                      disabled={uploadingPhotos}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0066B3] hover:bg-[#005599] disabled:opacity-60 rounded transition-colors cursor-pointer"
                    >
                      {uploadingPhotos ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ImagePlus className="w-3.5 h-3.5" />
                      )}
                      {uploadingPhotos ? 'Subiendo fotos...' : 'Subir Fotografías'}
                    </button>
                  </div>
                )}
              </div>

              {acta.fotos.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
                  {acta.fotos.map((foto) => (
                    <div
                      key={foto.id}
                      className="group relative block bg-transparent border-0 p-0"
                    >
                      {foto.url ? (
                        <img
                          src={foto.url}
                          alt={foto.name}
                          crossOrigin={foto.url.startsWith('http') ? 'anonymous' : undefined}
                          referrerPolicy="no-referrer"
                          className="block w-auto h-auto max-w-full max-h-[200px] object-contain"
                        />
                      ) : (
                        <div className="text-[10px] text-slate-500 py-2">
                          Cargando imagen...
                        </div>
                      )}
                      <div className="absolute top-1.5 right-1.5 flex items-center gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                        {foto.url && (
                          <button
                            type="button"
                            onClick={() => setPreviewPhoto(foto)}
                            className="p-1.5 rounded-full bg-white/95 text-[#003366] shadow hover:bg-[#EBF3FA] cursor-pointer"
                            title="Ampliar fotografía"
                          >
                            <ZoomIn className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {!readOnly && (
                          <button
                            type="button"
                            onClick={() => handleRemovePhoto(foto)}
                            className="p-1.5 rounded-full bg-white/95 text-red-700 shadow hover:bg-red-50 cursor-pointer"
                            title="Eliminar fotografía"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="border border-dashed border-[#0066B3]/35 bg-[#F8FBFE] rounded py-5 px-4 text-center text-xs text-slate-500">
                  {readOnly
                    ? 'Esta acta no contiene fotografías adjuntas.'
                    : 'No hay fotografías cargadas. Use el botón Subir Fotografías para adjuntar evidencia visual.'}
                </div>
              )}
            </div>

            {/* 7. ARCHIVOS PDF DE RESPALDO */}
            <div className="mt-4 border border-[#0066B3]/25 bg-[#F8FBFE] rounded-md p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[#0066B3]" />
                  <span className="text-xs font-bold text-[#003366] uppercase">
                    Documentos PDF de Respaldo ({acta.pdfs.length})
                  </span>
                </div>

                {!readOnly && (
                  <div>
                    <input
                      ref={pdfInputRef}
                      type="file"
                      accept="application/pdf,.pdf"
                      multiple
                      onChange={handlePdfUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => pdfInputRef.current?.click()}
                      disabled={uploadingPdfs}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#003366] bg-white hover:bg-[#EBF3FA] border border-[#0066B3]/35 disabled:opacity-60 rounded transition-colors cursor-pointer"
                    >
                      {uploadingPdfs ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5 text-[#0066B3]" />
                      )}
                      {uploadingPdfs ? 'Guardando PDF...' : 'Adjuntar PDFs (máx. 700 KB)'}
                    </button>
                  </div>
                )}
              </div>

              {pdfLimitNotice && (
                <div className="mb-2.5 flex items-start justify-between gap-2 p-2.5 rounded bg-amber-50 border border-amber-300 text-xs text-amber-900">
                  <span className="font-medium">{pdfLimitNotice}</span>
                  <button
                    type="button"
                    onClick={() => setPdfLimitNotice(null)}
                    className="text-amber-700 hover:text-amber-950 shrink-0 cursor-pointer"
                    aria-label="Cerrar aviso"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {acta.pdfs.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {acta.pdfs.map((pdf) => (
                    <div
                      key={pdf.id}
                      className="flex items-center justify-between gap-2 bg-white border border-[#0066B3]/25 rounded px-2.5 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText className="w-4 h-4 text-[#B91C1C] shrink-0" />
                        <div className="min-w-0">
                          <p className="font-semibold text-[#002244] truncate" title={pdf.name}>
                            {pdf.name}
                          </p>
                          {pdf.size && (
                            <p className="text-[10px] text-slate-500 tabular-nums">
                              {formatBytes(pdf.size)}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleOpenPdfPreview(pdf)}
                          className="p-1.5 text-[#0066B3] hover:bg-[#EBF3FA] rounded cursor-pointer"
                          title="Ver PDF"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadPdf(pdf)}
                          className="p-1.5 text-[#003366] hover:bg-[#EBF3FA] rounded cursor-pointer"
                          title="Descargar PDF"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        {!readOnly && (
                          <button
                            type="button"
                            onClick={() => handleRemovePdf(pdf)}
                            className="p-1.5 text-slate-400 hover:text-red-700 rounded cursor-pointer"
                            title="Quitar PDF"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-slate-500">
                  {readOnly
                    ? 'Esta acta no tiene archivos PDF de respaldo adjuntos.'
                    : 'Adjunte guías de remisión escaneadas o certificados en PDF (hasta 700 KB). Para archivos más pesados, use Enlaces Externos abajo.'}
                </p>
              )}

              {/* Enlaces externos opcionales (Google Drive, etc.) */}
              <div className="mt-3 pt-3 border-t border-[#0066B3]/20 flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <Link2 className="w-3.5 h-3.5 text-[#0066B3]" />
                  <span className="text-[11px] font-bold text-[#003366] uppercase">
                    Enlaces Externos Opcionales — Google Drive / Expedientes Pesados ({(acta.enlaces || []).length})
                  </span>
                </div>

                {!readOnly && (
                  <form onSubmit={handleAddExternalLink} className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={linkTitle}
                      onChange={(e) => setLinkTitle(e.target.value)}
                      placeholder="Nombre del enlace (ej. Expediente Drive)"
                      className="flex-1 min-w-[180px] bg-white border border-[#0066B3]/30 rounded px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#003366]"
                    />
                    <input
                      type="url"
                      required
                      value={linkUrl}
                      onChange={(e) => setLinkUrl(e.target.value)}
                      placeholder="https://drive.google.com/..."
                      className="flex-[2] min-w-[240px] bg-white border border-[#0066B3]/30 rounded px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#003366]"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#0066B3] hover:bg-[#005599] rounded cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Agregar Enlace
                    </button>
                  </form>
                )}

                {(acta.enlaces || []).length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {(acta.enlaces || []).map((link) => (
                      <div
                        key={link.id}
                        className="flex items-center justify-between gap-2 bg-white border border-[#0066B3]/25 rounded px-2.5 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Link2 className="w-3.5 h-3.5 text-[#0066B3] shrink-0" />
                          <div className="min-w-0">
                            <p className="font-semibold text-[#003366] truncate">{link.title}</p>
                            <p className="text-[10px] text-slate-500 truncate">{link.url}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {isValidExternalUrl(link.url) && (
                            <a
                              href={link.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-1.5 text-[#0066B3] hover:bg-[#EBF3FA] rounded"
                              title="Abrir enlace"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                          {!readOnly && (
                            <button
                              type="button"
                              onClick={() => handleRemoveExternalLink(link.id)}
                              className="p-1.5 text-slate-400 hover:text-red-700 rounded cursor-pointer"
                              title="Quitar enlace"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* 8. BLOQUE INFERIOR DE FIRMAS EN 3 COLUMNAS */}
            <div className="mt-5 border border-[#003366]/35">
              <div className="grid grid-cols-1 md:grid-cols-3">
                <SignatureBlock
                  title="ALMACEN SEPCON"
                  area="ALMACEN"
                  readOnly={readOnly}
                  value={acta.firmas.almacen}
                  signerOptions={ALMACEN_SIGNER_OPTIONS}
                  firmantesDirectory={firmantesDirectory}
                  canSaveDefault={!readOnly}
                  savingDefault={savingSignerArea === 'ALMACEN'}
                  onLookupSignerByName={onLookupSignerByName}
                  onSaveSignerDefault={onSaveSignerDefault}
                  onClear={onClearAlmacenSignature}
                  onNotify={onNotify}
                  onChange={(next) =>
                    onChange({
                      ...acta,
                      firmas: { ...acta.firmas, almacen: next },
                    })
                  }
                />
                <SignatureBlock
                  title="QA/QC"
                  area="QAQC"
                  readOnly={readOnly}
                  value={acta.firmas.qaqc}
                  firmantesDirectory={firmantesDirectory}
                  canSaveDefault={!readOnly}
                  savingDefault={savingSignerArea === 'QAQC'}
                  onLookupSignerByName={onLookupSignerByName}
                  onSaveSignerDefault={onSaveSignerDefault}
                  onNotify={onNotify}
                  onChange={(next) =>
                    onChange({
                      ...acta,
                      firmas: { ...acta.firmas, qaqc: next },
                    })
                  }
                />
                <SignatureBlock
                  title="LOGISTICA PPC"
                  area="LOGISTICA"
                  enableTopaz
                  readOnly={readOnly}
                  value={acta.firmas.logistica}
                  firmantesDirectory={firmantesDirectory}
                  canSaveDefault={!readOnly}
                  savingDefault={savingSignerArea === 'LOGISTICA'}
                  onLookupSignerByName={onLookupSignerByName}
                  onSaveSignerDefault={onSaveSignerDefault}
                  onNotify={onNotify}
                  onChange={(next) =>
                    onChange({
                      ...acta,
                      firmas: { ...acta.firmas, logistica: next },
                    })
                  }
                />
              </div>
            </div>

            <div className="mt-2 flex items-center justify-end text-[9px] text-[#002244]/75">
              <span className="font-semibold tabular-nums">1/{totalPrintPages}</span>
            </div>
          </div>
        </div>

      {/* HOJAS PAGINADAS PARA IMPRESIÓN NATIVA / GUARDAR COMO PDF */}
      <div ref={nativePrintRootRef}>
        <ActaPrintPages
          acta={printActa || acta}
          customLogoUrl={customLogoUrl}
          customPluspetrolLogoUrl={customPluspetrolLogoUrl}
          showOnScreen={false}
        />
      </div>

      {/* MODAL DE VISTA PREVIA PDF */}
      {showPdfPreviewModal && (
        <ActaPdfPreviewModal
          acta={acta}
          customLogoUrl={customLogoUrl}
          customPluspetrolLogoUrl={customPluspetrolLogoUrl}
          onClose={() => setShowPdfPreviewModal(false)}
          onNotify={onNotify}
          onActaHydrated={(hydrated) => onChange(hydrated)}
        />
      )}

      {/* Modal Carga Masiva Excel / CSV */}
      {!readOnly && showBulkModal && (
        <BulkImportModal
          defaultOc={acta.orden_compra}
          defaultProveedor={acta.proveedor}
          onClose={() => setShowBulkModal(false)}
          onImport={handleBulkImport}
        />
      )}

      {/* Visor ampliado de fotografía */}
      {previewPhoto && previewPhoto.url && (
        <div
          className="no-print fixed inset-0 z-[60] bg-slate-950/80 flex items-center justify-center p-4"
          onClick={() => setPreviewPhoto(null)}
        >
          <div
            className="relative max-w-4xl max-h-[90vh] bg-white rounded-lg p-2 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setPreviewPhoto(null)}
              className="absolute -top-3 -right-3 p-1.5 rounded-full bg-[#003366] text-white shadow cursor-pointer"
              aria-label="Cerrar imagen"
            >
              <X className="w-4 h-4" />
            </button>
            <img
              src={previewPhoto.url}
              alt={previewPhoto.name}
              crossOrigin={previewPhoto.url.startsWith('http') ? 'anonymous' : undefined}
              referrerPolicy="no-referrer"
              className="max-h-[82vh] w-auto object-contain rounded"
            />
            <p className="text-center text-xs font-medium text-[#002244] mt-2">
              {previewPhoto.name}
            </p>
          </div>
        </div>
      )}

      {/* Visor de PDF */}
      {previewPdf && previewPdf.blobUrl && (
        <div
          className="no-print fixed inset-0 z-[60] bg-slate-950/80 flex items-center justify-center p-3 sm:p-5"
          onClick={closePdfPreview}
        >
          <div
            className="bg-white rounded-lg shadow-2xl border border-[#003366]/25 w-full max-w-5xl h-[85vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#003366] text-white px-4 py-3 flex items-center justify-between gap-3">
              <span className="text-xs font-bold truncate">{previewPdf.name}</span>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={previewPdf.blobUrl}
                  download={previewPdf.name}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#0066B3] hover:bg-[#0077CC] text-white rounded"
                >
                  <Download className="w-3.5 h-3.5" />
                  Descargar PDF
                </a>
                <button
                  type="button"
                  onClick={closePdfPreview}
                  className="p-1.5 text-white/80 hover:text-white cursor-pointer"
                  aria-label="Cerrar visor PDF"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <iframe
              src={previewPdf.blobUrl}
              title={previewPdf.name}
              className="w-full flex-1 bg-slate-100"
            />
          </div>
        </div>
      )}
    </div>
  );
}
