import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
} from 'firebase/firestore';
import {
  Calendar,
  Check,
  Download,
  ExternalLink,
  FileText,
  Folder,
  FolderOpen,
  Image as ImageIcon,
  Link2,
  Loader2,
  Paperclip,
  RefreshCw,
  Search,
  Trash2,
  User,
  X,
} from 'lucide-react';
import {
  ACTAS_COLLECTION,
  db,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  type ActaDevolucion,
  type ActaPdf,
  computeNextRegistroNumber,
  COST_CENTER_OPTIONS,
  type CostCenterKey,
  getCostCenterOption,
  resolveCostCenterKey,
} from '../types/acta';
import {
  dataUrlToBlobUrl,
  fetchSingleAdjuntoDataUrl,
  triggerAttachmentDownload,
} from '../lib/attachmentHelpers';
import { ActaAttachmentsModal } from './ActaAttachmentsModal';

interface HistorialActasProps {
  onOpenActa: (acta: ActaDevolucion) => void;
  canEdit: boolean;
  currentUserEmail?: string;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function HistorialActas({
  onOpenActa,
  canEdit,
  currentUserEmail,
  onNotify,
}: HistorialActasProps) {
  const [actas, setActas] = useState<ActaDevolucion[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [activeFolder, setActiveFolder] = useState<CostCenterKey>('4500.04');

  const [filterRegistro, setFilterRegistro] = useState('');
  const [filterProyecto, setFilterProyecto] = useState('');
  const [filterFecha, setFilterFecha] = useState('');
  const [filterCreador, setFilterCreador] = useState('');

  const [attachmentsActa, setAttachmentsActa] = useState<ActaDevolucion | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [busyPdfId, setBusyPdfId] = useState<string | null>(null);
  const [previewPdf, setPreviewPdf] = useState<{
    name: string;
    blobUrl: string;
    isBlob: boolean;
  } | null>(null);

  const fetchActas = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const q = query(collection(db, ACTAS_COLLECTION), orderBy('created_at', 'desc'));
      const snap = await getDocs(q);
      const list: ActaDevolucion[] = snap.docs
        .map((d) => ({
          ...(d.data() as ActaDevolucion),
          id: d.id,
        }))
        .filter((item) => item.eliminada !== true);
      setActas(list);
    } catch (err: unknown) {
      try {
        handleFirestoreError(err, OperationType.LIST, ACTAS_COLLECTION);
      } catch (wrapped) {
        setErrorMsg(
          wrapped instanceof Error ? wrapped.message : 'No se pudo cargar el historial.'
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const q = query(collection(db, ACTAS_COLLECTION), orderBy('created_at', 'desc'));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: ActaDevolucion[] = snapshot.docs
          .map((d) => ({
            ...(d.data() as ActaDevolucion),
            id: d.id,
          }))
          .filter((item) => item.eliminada !== true);
        setActas(list);
        setLoading(false);
        setErrorMsg(null);
      },
      (err) => {
        setLoading(false);
        setErrorMsg(err.message || 'Error consultando Cloud Firestore.');
        handleFirestoreError(err, OperationType.LIST, ACTAS_COLLECTION);
      }
    );

    return () => unsubscribe();
  }, []);

  const handleSoftDelete = async (row: ActaDevolucion) => {
    if (!canEdit || !row.id) return;
    setDeletingId(row.id);
    try {
      await updateDoc(doc(db, ACTAS_COLLECTION, row.id), {
        eliminada: true,
        eliminada_at: new Date().toISOString(),
        eliminada_por: currentUserEmail || '',
        updated_at: new Date().toISOString(),
      });
      setConfirmDeleteId(null);
      onNotify(
        'info',
        `Acta ${row.numero_registro || ''} enviada a la Papelera de seguridad.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${ACTAS_COLLECTION}/${row.id}`);
    } finally {
      setDeletingId(null);
    }
  };

  const folderStats = useMemo(() => {
    return COST_CENTER_OPTIONS.map((opt) => {
      const items = actas.filter((item) => resolveCostCenterKey(item) === opt.key);
      return {
        ...opt,
        count: items.length,
        nextRegistro: computeNextRegistroNumber(actas, opt.key),
      };
    });
  }, [actas]);

  const folderActas = useMemo(() => {
    return actas.filter((item) => resolveCostCenterKey(item) === activeFolder);
  }, [actas, activeFolder]);

  const filteredActas = useMemo(() => {
    return folderActas.filter((item) => {
      const matchReg =
        !filterRegistro.trim() ||
        (item.numero_registro || '').toLowerCase().includes(filterRegistro.trim().toLowerCase());
      const matchProy =
        !filterProyecto.trim() ||
        (item.proyecto || '').toLowerCase().includes(filterProyecto.trim().toLowerCase());
      const matchFecha =
        !filterFecha.trim() ||
        (item.fecha || '').toLowerCase().includes(filterFecha.trim().toLowerCase());
      const matchCreador =
        !filterCreador.trim() ||
        (item.creado_por_email || '').toLowerCase().includes(filterCreador.trim().toLowerCase());
      return matchReg && matchProy && matchFecha && matchCreador;
    });
  }, [folderActas, filterRegistro, filterProyecto, filterFecha, filterCreador]);

  const activeFolderInfo = getCostCenterOption(activeFolder);
  const hasFilters = Boolean(filterRegistro || filterProyecto || filterFecha || filterCreador);

  const clearFilters = () => {
    setFilterRegistro('');
    setFilterProyecto('');
    setFilterFecha('');
    setFilterCreador('');
  };

  const resolveRowPdfUrl = async (actaId: string | undefined, pdf: ActaPdf): Promise<string | null> => {
    if (pdf.url) return pdf.url;
    if (!actaId) return null;
    setBusyPdfId(pdf.id);
    try {
      return await fetchSingleAdjuntoDataUrl(actaId, pdf.id);
    } finally {
      setBusyPdfId(null);
    }
  };

  const handleOpenRowPdf = async (actaId: string | undefined, pdf: ActaPdf) => {
    try {
      const resolved = await resolveRowPdfUrl(actaId, pdf);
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

  const handleDownloadRowPdf = async (actaId: string | undefined, pdf: ActaPdf) => {
    try {
      const resolved = await resolveRowPdfUrl(actaId, pdf);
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

  return (
    <div className="bg-white border border-[#003366]/15 rounded-lg shadow-xs overflow-hidden">
      {/* Encabezado de Historial */}
      <div className="bg-[#003366] text-white px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold uppercase tracking-wide">
            Historial Global de Actas de Devolución
          </h2>
          <p className="text-xs text-[#EBF3FA]/85 mt-0.5">
            Repositorio compartido en Cloud Firestore en tiempo real con documentos, fotografías comprimidas, PDFs y enlaces externos.
          </p>
        </div>

        <button
          type="button"
          onClick={fetchActas}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#0066B3] hover:bg-[#0077CC] text-white rounded transition-colors cursor-pointer whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Actualizar
        </button>
      </div>

      {/* Carpetas independientes por Centro de Costo */}
      <div className="bg-[#F4F7FA] border-b border-[#003366]/15 p-3 sm:p-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {folderStats.map((folder) => {
            const isActive = folder.key === activeFolder;
            return (
              <button
                key={folder.key}
                type="button"
                onClick={() => setActiveFolder(folder.key)}
                className={`text-left p-3 rounded-md border transition-all cursor-pointer flex items-start justify-between gap-3 ${
                  isActive
                    ? 'bg-[#003366] text-white border-[#003366] shadow-xs'
                    : 'bg-white text-[#002244] border-[#0066B3]/25 hover:border-[#0066B3] hover:bg-[#EBF3FA]/50'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  {isActive ? (
                    <FolderOpen className="w-5 h-5 text-sky-300 shrink-0 mt-0.5" />
                  ) : (
                    <Folder className="w-5 h-5 text-[#0066B3] shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <div
                      className={`text-xs font-extrabold tracking-tight truncate ${
                        isActive ? 'text-white' : 'text-[#003366]'
                      }`}
                      title={folder.label}
                    >
                      {folder.label}
                    </div>
                    <div
                      className={`text-[11px] mt-1 font-mono tabular-nums ${
                        isActive ? 'text-sky-200' : 'text-slate-500'
                      }`}
                    >
                      Correlativo siguiente: <strong>{folder.nextRegistro}</strong>
                    </div>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div
                    className={`text-base font-extrabold tabular-nums leading-none ${
                      isActive ? 'text-white' : 'text-[#003366]'
                    }`}
                  >
                    {folder.count}
                  </div>
                  <div
                    className={`text-[10px] font-semibold uppercase mt-0.5 ${
                      isActive ? 'text-sky-200' : 'text-slate-500'
                    }`}
                  >
                    {folder.count === 1 ? 'acta' : 'actas'}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Barra de filtros */}
      <div className="bg-[#EBF3FA] border-b border-[#0066B3]/25 p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#0066B3] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filterRegistro}
              onChange={(e) => setFilterRegistro(e.target.value)}
              placeholder="Filtrar por N° de Registro..."
              className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-[#0066B3]/30 rounded focus:outline-none focus:border-[#003366]"
            />
          </div>

          <div className="relative">
            <FolderOpen className="w-3.5 h-3.5 text-[#0066B3] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filterProyecto}
              onChange={(e) => setFilterProyecto(e.target.value)}
              placeholder="Filtrar por Proyecto..."
              className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-[#0066B3]/30 rounded focus:outline-none focus:border-[#003366]"
            />
          </div>

          <div className="relative">
            <Calendar className="w-3.5 h-3.5 text-[#0066B3] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filterFecha}
              onChange={(e) => setFilterFecha(e.target.value)}
              placeholder="Filtrar por Fecha (ej. 01/12/2026)..."
              className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-[#0066B3]/30 rounded focus:outline-none focus:border-[#003366]"
            />
          </div>

          <div className="relative">
            <User className="w-3.5 h-3.5 text-[#0066B3] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filterCreador}
              onChange={(e) => setFilterCreador(e.target.value)}
              placeholder="Filtrar por Creador (correo)..."
              className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-[#0066B3]/30 rounded focus:outline-none focus:border-[#003366]"
            />
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#002244]">
          <span className="tabular-nums">
            Carpeta <strong className="text-[#003366]">{activeFolderInfo.label}</strong>: mostrando{' '}
            <strong>{filteredActas.length}</strong> de <strong>{folderActas.length}</strong> actas
            <span className="text-slate-500"> ({actas.length} registradas en total)</span>
          </span>
          {hasFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1 text-[#003366] font-semibold hover:underline cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Limpiar filtros
            </button>
          )}
        </div>
      </div>

      {/* Estado de error */}
      {errorMsg && (
        <div className="m-4 p-3 rounded bg-red-50 border border-red-200 text-xs text-red-800">
          Error al consultar Cloud Firestore (<code className="font-mono">{ACTAS_COLLECTION}</code>):{' '}
          {errorMsg}
        </div>
      )}

      {/* Tabla de resultados */}
      {loading && actas.length === 0 ? (
        <div className="p-10 flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="w-6 h-6 animate-spin text-[#0066B3]" />
          <span>Cargando historial compartido desde Cloud Firestore...</span>
        </div>
      ) : filteredActas.length === 0 ? (
        <div className="p-10 text-center text-xs text-slate-500">
          <p className="font-semibold text-[#003366] text-sm mb-1">
            No se encontraron actas en {activeFolderInfo.label}
          </p>
          <p>
            {hasFilters
              ? 'Pruebe ajustando o limpiando los filtros de búsqueda.'
              : 'Cuando guarde actas bajo este Centro de Costo aparecerán organizadas en esta carpeta.'}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F4F7FA] border-b border-[#003366]/20 text-[#003366] uppercase text-[10px] font-bold">
                <th className="py-2.5 px-4">N° Registro</th>
                <th className="py-2.5 px-3">Fecha</th>
                <th className="py-2.5 px-3">Proyecto / Cliente</th>
                <th className="py-2.5 px-3">Almacén Destino / OC</th>
                <th className="py-2.5 px-3 text-center">Ítems</th>
                <th className="py-2.5 px-3 text-center">Sustentos</th>
                <th className="py-2.5 px-3">PDFs Adjuntos</th>
                <th className="py-2.5 px-3">Creado Por</th>
                <th className="py-2.5 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredActas.map((row) => {
                const fotoCount = row.fotos?.length || 0;
                const pdfCount = row.pdfs?.length || 0;
                const linkCount = row.enlaces?.length || 0;

                return (
                  <tr
                    key={row.id || row.numero_registro}
                    className="hover:bg-[#EBF3FA]/45 transition-colors"
                  >
                    <td className="py-3 px-4 font-mono font-bold text-[#B91C1C] tabular-nums whitespace-nowrap">
                      {row.numero_registro || 'S/N'}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-[#002244] whitespace-nowrap">
                      {row.fecha || '-'}
                    </td>
                    <td className="py-3 px-3 max-w-xs">
                      <p className="font-bold text-[#003366] truncate" title={row.proyecto}>
                        {row.proyecto || 'SIN PROYECTO'}
                      </p>
                      <p className="text-[11px] text-slate-600 truncate">
                        {row.cliente} {row.area ? `· ${row.area}` : ''} {row.cc ? `· CC ${row.cc}` : ''}
                      </p>
                    </td>
                    <td className="py-3 px-3">
                      <p className="font-semibold text-[#002244]">{row.almacen_destino || '-'}</p>
                      <p className="text-[11px] text-slate-600 font-mono tabular-nums">
                        OC: {row.orden_compra || '-'}
                      </p>
                    </td>
                    <td className="py-3 px-3 text-center font-mono tabular-nums font-bold text-[#003366]">
                      {row.items?.length || 0}
                    </td>
                    <td className="py-3 px-3 text-center">
                      <button
                        type="button"
                        onClick={() => setAttachmentsActa(row)}
                        className="inline-flex items-center gap-2 px-2.5 py-1 text-[11px] font-semibold text-[#003366] bg-[#EBF3FA] hover:bg-[#D8E8F7] border border-[#0066B3]/25 rounded cursor-pointer"
                        title="Ver / Gestionar imágenes, PDFs y enlaces"
                      >
                        <span className="inline-flex items-center gap-0.5 tabular-nums">
                          <ImageIcon className="w-3 h-3 text-[#0066B3]" />
                          {fotoCount}
                        </span>
                        <span className="inline-flex items-center gap-0.5 tabular-nums">
                          <FileText className="w-3 h-3 text-[#B91C1C]" />
                          {pdfCount}
                        </span>
                        {linkCount > 0 && (
                          <span className="inline-flex items-center gap-0.5 tabular-nums">
                            <Link2 className="w-3 h-3 text-[#0066B3]" />
                            {linkCount}
                          </span>
                        )}
                      </button>
                    </td>
                    <td className="py-3 px-3 max-w-[210px]">
                      {row.pdfs && row.pdfs.length > 0 ? (
                        <div className="flex flex-col gap-1">
                          {row.pdfs.map((pdf) => {
                            const isBusy = busyPdfId === pdf.id;
                            return (
                              <div key={pdf.id} className="flex items-center gap-1.5 text-[11px]">
                                <FileText className="w-3.5 h-3.5 text-[#B91C1C] shrink-0" />
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleOpenRowPdf(row.id, pdf)}
                                  className="text-left text-[#0066B3] hover:underline truncate font-medium cursor-pointer"
                                  title={`Abrir ${pdf.name}`}
                                >
                                  {pdf.name}
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleDownloadRowPdf(row.id, pdf)}
                                  className="text-slate-500 hover:text-[#003366] shrink-0 cursor-pointer"
                                  title="Descargar PDF"
                                >
                                  {isBusy ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Download className="w-3 h-3" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleOpenRowPdf(row.id, pdf)}
                                  className="text-slate-500 hover:text-[#003366] shrink-0 cursor-pointer"
                                  title="Ver PDF"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <span className="text-slate-400 text-[11px]">Sin PDFs</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-[11px] text-slate-700">
                      {row.creado_por_email || 'Usuario'}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setAttachmentsActa(row)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#003366] bg-[#EBF3FA] hover:bg-[#D8E8F7] border border-[#0066B3]/25 rounded transition-colors cursor-pointer"
                          title="Previsualizar o gestionar adjuntos"
                        >
                          <Paperclip className="w-3 h-3" />
                          Adjuntos
                        </button>

                        <button
                          type="button"
                          onClick={() => onOpenActa(row)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-[#003366] hover:bg-[#004488] rounded transition-colors cursor-pointer"
                        >
                          Abrir Acta
                        </button>

                        {canEdit && row.id && (
                          confirmDeleteId === row.id ? (
                            <div className="inline-flex items-center gap-1 ml-1">
                              <button
                                type="button"
                                disabled={deletingId === row.id}
                                onClick={() => handleSoftDelete(row)}
                                className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-bold text-white bg-red-700 hover:bg-red-800 rounded cursor-pointer"
                              >
                                <Check className="w-3 h-3" />
                                Sí
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1.5 text-[11px] font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                              >
                                No
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(row.id || null)}
                              className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded transition-colors cursor-pointer"
                              title="Enviar a Papelera"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {attachmentsActa && (
        <ActaAttachmentsModal
          acta={attachmentsActa}
          canEdit={canEdit}
          onClose={() => setAttachmentsActa(null)}
          onUpdated={(updated) => {
            setAttachmentsActa(updated);
            setActas((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
          }}
          onNotify={onNotify}
        />
      )}

      {previewPdf && previewPdf.blobUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-3 sm:p-5"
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
