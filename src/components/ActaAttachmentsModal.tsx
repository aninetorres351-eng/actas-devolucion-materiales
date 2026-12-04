import React, { useEffect, useRef, useState } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import {
  Camera,
  Download,
  ExternalLink,
  FileText,
  ImagePlus,
  Link2,
  Loader2,
  Plus,
  Trash2,
  Upload,
  X,
  ZoomIn,
} from 'lucide-react';
import { ACTAS_COLLECTION, db, handleFirestoreError, OperationType } from '../lib/firebase';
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
  stripBase64FromMetadata,
  triggerAttachmentDownload,
} from '../lib/attachmentHelpers';
import type { ActaDevolucion, ActaEnlace, ActaFoto, ActaPdf } from '../types/acta';

interface ActaAttachmentsModalProps {
  acta: ActaDevolucion;
  canEdit: boolean;
  onClose: () => void;
  onUpdated: (updated: ActaDevolucion) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function ActaAttachmentsModal({
  acta,
  canEdit,
  onClose,
  onUpdated,
  onNotify,
}: ActaAttachmentsModalProps) {
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);

  const [hydrating, setHydrating] = useState(false);
  const [hydratedActa, setHydratedActa] = useState<ActaDevolucion>(acta);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  const [uploadingPdfs, setUploadingPdfs] = useState(false);
  const [pdfLimitNotice, setPdfLimitNotice] = useState<string | null>(null);
  const [savingLinks, setSavingLinks] = useState(false);
  const [linkTitle, setLinkTitle] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [previewPhoto, setPreviewPhoto] = useState<ActaFoto | null>(null);
  const [previewPdf, setPreviewPdf] = useState<{
    name: string;
    blobUrl: string;
    isBlob: boolean;
  } | null>(null);

  useEffect(() => {
    let active = true;
    setHydratedActa(acta);

    const needsLoad =
      Boolean(acta.id) &&
      ((acta.fotos || []).some((f) => !f.url) || (acta.pdfs || []).some((p) => !p.url));

    if (!needsLoad) return;

    setHydrating(true);
    hydrateActaAttachments(acta)
      .then((loaded) => {
        if (active) setHydratedActa(loaded);
      })
      .catch(() => {
        // Error ya reportado por handleFirestoreError
      })
      .finally(() => {
        if (active) setHydrating(false);
      });

    return () => {
      active = false;
    };
  }, [acta]);

  const fotos = hydratedActa.fotos || [];
  const pdfs = hydratedActa.pdfs || [];
  const enlaces = hydratedActa.enlaces || [];

  const persistAttachments = async (next: {
    fotos: ActaFoto[];
    pdfs: ActaPdf[];
    enlaces: ActaEnlace[];
  }) => {
    if (!hydratedActa.id) return;
    const updatedAt = new Date().toISOString();
    const cleaned = stripBase64FromMetadata(next.fotos, next.pdfs);

    try {
      await updateDoc(doc(db, ACTAS_COLLECTION, hydratedActa.id), {
        fotos: cleaned.fotos,
        pdfs: cleaned.pdfs,
        enlaces: next.enlaces,
        updated_at: updatedAt,
      });

      const updatedLocal: ActaDevolucion = {
        ...hydratedActa,
        fotos: next.fotos,
        pdfs: next.pdfs,
        enlaces: next.enlaces,
        updated_at: updatedAt,
      };
      setHydratedActa(updatedLocal);
      onUpdated({
        ...hydratedActa,
        fotos: cleaned.fotos,
        pdfs: cleaned.pdfs,
        enlaces: next.enlaces,
        updated_at: updatedAt,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${ACTAS_COLLECTION}/${hydratedActa.id}`);
    }
  };

  const handleUploadPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canEdit || !hydratedActa.id) return;
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    setUploadingPhotos(true);
    try {
      const uploaded: ActaFoto[] = [];
      for (const file of files) {
        const res = await saveActaAttachmentToFirestore(hydratedActa.id, file, 'foto');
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
      const nextFotos = [...fotos, ...uploaded];
      await persistAttachments({ fotos: nextFotos, pdfs, enlaces });
      onNotify(
        'success',
        `${uploaded.length} imagen(es) comprimida(s) (< 120 KB) y guardada(s) en Cloud Firestore.`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error guardando imágenes.';
      onNotify('error', msg);
    } finally {
      setUploadingPhotos(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  const handleRemovePhoto = async (foto: ActaFoto) => {
    if (!canEdit || !hydratedActa.id) return;
    await deleteActaAttachmentFromFirestore(hydratedActa.id, foto.id);
    const nextFotos = fotos.filter((f) => f.id !== foto.id);
    await persistAttachments({ fotos: nextFotos, pdfs, enlaces });
    onNotify('info', 'Fotografía eliminada del acta.');
  };

  const handleUploadPdfs = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canEdit || !hydratedActa.id) return;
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

    setUploadingPdfs(true);
    try {
      const uploaded: ActaPdf[] = [];
      for (const file of validFiles) {
        const res = await saveActaAttachmentToFirestore(hydratedActa.id, file, 'pdf');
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
      const nextPdfs = [...pdfs, ...uploaded];
      await persistAttachments({ fotos, pdfs: nextPdfs, enlaces });
      onNotify('success', `${uploaded.length} PDF(s) guardado(s) en Cloud Firestore.`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error guardando PDF.';
      onNotify('error', msg);
    } finally {
      setUploadingPdfs(false);
      if (pdfInputRef.current) pdfInputRef.current.value = '';
    }
  };

  const handleRemovePdf = async (pdf: ActaPdf) => {
    if (!canEdit || !hydratedActa.id) return;
    await deleteActaAttachmentFromFirestore(hydratedActa.id, pdf.id);
    const nextPdfs = pdfs.filter((p) => p.id !== pdf.id);
    await persistAttachments({ fotos, pdfs: nextPdfs, enlaces });
    onNotify('info', 'Documento PDF eliminado del acta.');
  };

  const resolvePdfUrl = async (pdf: ActaPdf): Promise<string | null> => {
    if (pdf.url) return pdf.url;
    if (!hydratedActa.id) return null;
    const loaded = await fetchSingleAdjuntoDataUrl(hydratedActa.id, pdf.id);
    if (loaded) {
      setHydratedActa((prev) => ({
        ...prev,
        pdfs: (prev.pdfs || []).map((p) => (p.id === pdf.id ? { ...p, url: loaded } : p)),
      }));
    }
    return loaded;
  };

  const handleOpenPdfPreview = async (pdf: ActaPdf) => {
    try {
      const resolved = await resolvePdfUrl(pdf);
      if (!resolved) {
        onNotify('error', 'No se encontró el archivo PDF en Cloud Firestore.');
        return;
      }
      const isData = resolved.startsWith('data:');
      const blobUrl = isData ? dataUrlToBlobUrl(resolved) : resolved;
      setPreviewPdf({ name: pdf.name, blobUrl, isBlob: isData });
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'No se pudo abrir el PDF.');
    }
  };

  const handleDownloadPdf = async (pdf: ActaPdf) => {
    try {
      const resolved = await resolvePdfUrl(pdf);
      if (!resolved) {
        onNotify('error', 'No se encontró el archivo PDF en Cloud Firestore.');
        return;
      }
      triggerAttachmentDownload(resolved, pdf.name);
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'No se pudo descargar el PDF.');
    }
  };

  const closePdfPreview = () => {
    if (previewPdf?.isBlob) {
      URL.revokeObjectURL(previewPdf.blobUrl);
    }
    setPreviewPdf(null);
  };

  const handleAddExternalLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !hydratedActa.id) return;
    const cleanUrl = linkUrl.trim();
    const cleanTitle = linkTitle.trim() || 'Expediente / Enlace externo';

    if (!isValidExternalUrl(cleanUrl)) {
      onNotify('error', 'Ingrese una URL válida que comience con https:// o http://');
      return;
    }

    setSavingLinks(true);
    try {
      const nextEnlaces: ActaEnlace[] = [
        ...enlaces,
        {
          id: crypto.randomUUID(),
          title: cleanTitle,
          url: cleanUrl,
          addedAt: new Date().toISOString(),
        },
      ];
      await persistAttachments({ fotos, pdfs, enlaces: nextEnlaces });
      setLinkTitle('');
      setLinkUrl('');
      onNotify('success', 'Enlace externo agregado al acta.');
    } finally {
      setSavingLinks(false);
    }
  };

  const handleRemoveLink = async (id: string) => {
    if (!canEdit || !hydratedActa.id) return;
    const nextEnlaces = enlaces.filter((l) => l.id !== id);
    await persistAttachments({ fotos, pdfs, enlaces: nextEnlaces });
    onNotify('info', 'Enlace externo eliminado.');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-lg shadow-xl border border-[#003366]/20 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabecera */}
        <div className="bg-[#003366] text-white px-5 py-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-bold uppercase tracking-wide">
              Adjuntos y Sustentos — Registro {hydratedActa.numero_registro || 'S/N'}
            </h3>
            <p className="text-[11px] text-[#EBF3FA]/80 truncate max-w-xl">
              {hydratedActa.proyecto || hydratedActa.cliente}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/80 hover:text-white p-1 cursor-pointer shrink-0"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Contenido */}
        <div className="p-4 sm:p-5 overflow-y-auto flex flex-col gap-5 text-xs text-[#002244]">
          {hydrating && (
            <div className="flex items-center gap-2 text-xs text-[#0066B3] bg-[#EBF3FA] px-3 py-2 rounded">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Cargando fotografías y PDFs desde Cloud Firestore...</span>
            </div>
          )}

          {/* 1. Imágenes */}
          <section className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-[#003366] uppercase">
                <Camera className="w-4 h-4 text-[#0066B3]" />
                <span>Fotografías ({fotos.length})</span>
              </div>
              {canEdit && (
                <div>
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/*"
                    multiple
                    onChange={handleUploadPhotos}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    disabled={uploadingPhotos}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0066B3] hover:bg-[#005599] disabled:opacity-60 rounded cursor-pointer"
                  >
                    {uploadingPhotos ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ImagePlus className="w-3.5 h-3.5" />
                    )}
                    {uploadingPhotos ? 'Comprimiendo...' : 'Agregar Imágenes'}
                  </button>
                </div>
              )}
            </div>

            {fotos.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {fotos.map((foto) => (
                  <div
                    key={foto.id}
                    className="group relative border border-[#003366]/25 rounded bg-white p-1 flex flex-col gap-1"
                  >
                    <div className="relative aspect-[16/10] overflow-hidden rounded-xs bg-slate-100">
                      {foto.url ? (
                        <img
                          src={foto.url}
                          alt={foto.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[10px] text-slate-400">
                          Cargando...
                        </div>
                      )}
                      <div className="absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/35 transition-colors flex items-center justify-center gap-2 sm:opacity-0 sm:group-hover:opacity-100">
                        {foto.url && (
                          <button
                            type="button"
                            onClick={() => setPreviewPhoto(foto)}
                            className="p-1.5 rounded-full bg-white text-[#003366] shadow cursor-pointer"
                            title="Ampliar"
                          >
                            <ZoomIn className="w-4 h-4" />
                          </button>
                        )}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => handleRemovePhoto(foto)}
                            className="p-1.5 rounded-full bg-white text-red-700 shadow cursor-pointer"
                            title="Eliminar imagen"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="px-1 flex items-center justify-between gap-1 text-[10px] text-slate-600">
                      <span className="truncate font-medium" title={foto.name}>
                        {foto.name}
                      </span>
                      {foto.size && (
                        <span className="shrink-0 tabular-nums">{formatBytes(foto.size)}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="border border-dashed border-[#0066B3]/30 bg-[#F8FBFE] rounded py-4 text-center text-slate-500">
                No hay fotografías adjuntas en esta acta.
              </div>
            )}
          </section>

          {/* 2. PDFs */}
          <section className="flex flex-col gap-2.5 border-t border-slate-200 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-[#003366] uppercase">
                <FileText className="w-4 h-4 text-[#B91C1C]" />
                <span>Documentos PDF ({pdfs.length})</span>
              </div>
              {canEdit && (
                <div>
                  <input
                    ref={pdfInputRef}
                    type="file"
                    accept="application/pdf,.pdf"
                    multiple
                    onChange={handleUploadPdfs}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => pdfInputRef.current?.click()}
                    disabled={uploadingPdfs}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#003366] bg-[#EBF3FA] hover:bg-[#D8E8F7] border border-[#0066B3]/30 disabled:opacity-60 rounded cursor-pointer"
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
              <div className="flex items-start justify-between gap-2 p-2.5 rounded bg-amber-50 border border-amber-300 text-xs text-amber-900">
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

            {pdfs.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {pdfs.map((pdf) => (
                  <div
                    key={pdf.id}
                    className="flex items-center justify-between gap-2 bg-[#F8FBFE] border border-[#0066B3]/25 rounded px-3 py-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className="w-4 h-4 text-[#B91C1C] shrink-0" />
                      <div className="min-w-0">
                        <p className="font-semibold text-[#002244] truncate" title={pdf.name}>
                          {pdf.name}
                        </p>
                        <p className="text-[10px] text-slate-500 tabular-nums">
                          {formatBytes(pdf.size)} {pdf.type ? `· ${pdf.type}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleOpenPdfPreview(pdf)}
                        className="p-1.5 text-[#0066B3] hover:bg-white rounded cursor-pointer"
                        title="Ver PDF"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadPdf(pdf)}
                        className="p-1.5 text-[#003366] hover:bg-white rounded cursor-pointer"
                        title="Descargar PDF"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => handleRemovePdf(pdf)}
                          className="p-1.5 text-slate-400 hover:text-red-700 rounded cursor-pointer"
                          title="Eliminar PDF"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="border border-dashed border-[#0066B3]/30 bg-[#F8FBFE] rounded py-4 text-center text-slate-500">
                No hay documentos PDF adjuntos (límite por PDF: 700 KB).
              </div>
            )}
          </section>

          {/* 3. Enlaces externos (Google Drive, etc.) */}
          <section className="flex flex-col gap-2.5 border-t border-slate-200 pt-4">
            <div className="flex items-center gap-2 font-bold text-[#003366] uppercase">
              <Link2 className="w-4 h-4 text-[#0066B3]" />
              <span>Enlaces Externos de Respaldo ({enlaces.length})</span>
            </div>

            {canEdit && (
              <form
                onSubmit={handleAddExternalLink}
                className="flex flex-wrap items-center gap-2 bg-[#EBF3FA]/60 p-2.5 rounded border border-[#0066B3]/20"
              >
                <input
                  type="text"
                  value={linkTitle}
                  onChange={(e) => setLinkTitle(e.target.value)}
                  placeholder="Título (ej. Dossier Google Drive)"
                  className="flex-1 min-w-[160px] px-2.5 py-1.5 bg-white border border-[#0066B3]/30 rounded text-xs focus:outline-none focus:border-[#003366]"
                />
                <input
                  type="url"
                  required
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="https://drive.google.com/..."
                  className="flex-[2] min-w-[220px] px-2.5 py-1.5 bg-white border border-[#0066B3]/30 rounded text-xs focus:outline-none focus:border-[#003366]"
                />
                <button
                  type="submit"
                  disabled={savingLinks}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-white bg-[#003366] hover:bg-[#004488] rounded cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Agregar Enlace
                </button>
              </form>
            )}

            {enlaces.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                {enlaces.map((link) => (
                  <div
                    key={link.id}
                    className="flex items-center justify-between gap-2 bg-[#F8FBFE] border border-[#0066B3]/25 rounded px-3 py-2"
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
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#0066B3] hover:bg-white rounded border border-[#0066B3]/25"
                        >
                          <ExternalLink className="w-3 h-3" />
                          Abrir
                        </a>
                      )}
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => handleRemoveLink(link.id)}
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
            ) : (
              <p className="text-[11px] text-slate-500">
                No hay enlaces externos registrados (útil para PDFs mayores a 700 KB en Google Drive).
              </p>
            )}
          </section>
        </div>

        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-bold text-white bg-[#003366] hover:bg-[#004488] rounded cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      </div>

      {previewPhoto && previewPhoto.url && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/85 flex items-center justify-center p-4"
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
              referrerPolicy="no-referrer"
              className="max-h-[82vh] w-auto object-contain rounded"
            />
            <p className="text-center text-xs font-medium text-[#002244] mt-2">
              {previewPhoto.name} {previewPhoto.size ? `(${formatBytes(previewPhoto.size)})` : ''}
            </p>
          </div>
        </div>
      )}

      {previewPdf && previewPdf.blobUrl && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/85 flex items-center justify-center p-3 sm:p-5"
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
