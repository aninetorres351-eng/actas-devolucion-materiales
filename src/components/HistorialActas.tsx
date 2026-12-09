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
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Folder,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Link2,
  Loader2,
  Paperclip,
  Pencil,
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
  ADMIN_DEFAULT_CARGO,
  ADMIN_DEFAULT_NAME,
  computeNextRegistroNumber,
  COST_CENTER_OPTIONS,
  type CostCenterKey,
  findAlmacenSignerByName,
  formatActaEmissionDateTime,
  getCostCenterOption,
  resolveCostCenterKey,
} from '../types/acta';
import {
  dataUrlToBlobUrl,
  fetchSingleAdjuntoDataUrl,
  triggerAttachmentDownload,
} from '../lib/attachmentHelpers';
import { ActaAttachmentsModal } from './ActaAttachmentsModal';
import { ActaPdfPreviewModal } from './ActaPdfPreviewModal';

interface HistorialActasProps {
  onOpenActa: (acta: ActaDevolucion) => void;
  onEditActa?: (acta: ActaDevolucion) => void;
  canEdit: boolean;
  isAdmin?: boolean;
  currentUserId?: string;
  currentUserEmail?: string;
  customLogoUrl?: string | null;
  customPluspetrolLogoUrl?: string | null;
  profilesByEmail?: Record<string, { nombre?: string; cargo?: string }>;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

interface FolderColorTheme {
  shortBadge: string;
  cardIdle: string;
  cardActive: string;
  iconBoxIdle: string;
  iconBoxActive: string;
  codeTagIdle: string;
  codeTagActive: string;
  statusIdleWithItems: string;
  statusIdleEmpty: string;
  statusActive: string;
  titleIdle: string;
  metaIdle: string;
  metaActive: string;
  countBoxIdle: string;
  countBoxActive: string;
  countNumIdle: string;
  countUnitIdle: string;
  countUnitActive: string;
  rowTag: string;
  rowDot: string;
}

const FOLDER_THEMES_BY_KEY: Record<CostCenterKey, FolderColorTheme> = {
  '4500.04': {
    shortBadge: 'CC 4500.04',
    cardIdle:
      'bg-indigo-50/85 hover:bg-indigo-100/75 text-indigo-950 border-indigo-200 border-l-4 border-l-indigo-600 shadow-[0_1px_2px_rgba(49,46,129,0.06)]',
    cardActive:
      'bg-indigo-700 text-white border-indigo-700 border-l-4 border-l-indigo-300 shadow-md ring-2 ring-indigo-500/30',
    iconBoxIdle: 'bg-indigo-100 text-indigo-700 border border-indigo-200/80',
    iconBoxActive: 'bg-white/15 text-indigo-100 border border-white/25',
    codeTagIdle: 'bg-indigo-600 text-white',
    codeTagActive: 'bg-white/20 text-white',
    statusIdleWithItems: 'bg-indigo-100 text-indigo-800 border border-indigo-200',
    statusIdleEmpty: 'bg-white/80 text-indigo-500 border border-indigo-200/70',
    statusActive: 'bg-indigo-900/50 text-indigo-100 border border-indigo-300/40',
    titleIdle: 'text-indigo-950',
    metaIdle: 'text-indigo-900/75',
    metaActive: 'text-indigo-100',
    countBoxIdle: 'bg-white/85 border border-indigo-200/90',
    countBoxActive: 'bg-indigo-900/45 border border-white/20',
    countNumIdle: 'text-indigo-700',
    countUnitIdle: 'text-indigo-600/80',
    countUnitActive: 'text-indigo-100',
    rowTag: 'bg-indigo-50 text-indigo-800 border border-indigo-200',
    rowDot: 'bg-indigo-600',
  },
  '4500-FG': {
    shortBadge: 'F&G · 4500',
    cardIdle:
      'bg-emerald-50/85 hover:bg-emerald-100/75 text-emerald-950 border-emerald-200 border-l-4 border-l-emerald-600 shadow-[0_1px_2px_rgba(6,78,59,0.06)]',
    cardActive:
      'bg-emerald-700 text-white border-emerald-700 border-l-4 border-l-emerald-300 shadow-md ring-2 ring-emerald-500/30',
    iconBoxIdle: 'bg-emerald-100 text-emerald-700 border border-emerald-200/80',
    iconBoxActive: 'bg-white/15 text-emerald-100 border border-white/25',
    codeTagIdle: 'bg-emerald-600 text-white',
    codeTagActive: 'bg-white/20 text-white',
    statusIdleWithItems: 'bg-emerald-100 text-emerald-800 border border-emerald-200',
    statusIdleEmpty: 'bg-white/80 text-emerald-600 border border-emerald-200/70',
    statusActive: 'bg-emerald-900/50 text-emerald-100 border border-emerald-300/40',
    titleIdle: 'text-emerald-950',
    metaIdle: 'text-emerald-900/75',
    metaActive: 'text-emerald-100',
    countBoxIdle: 'bg-white/85 border border-emerald-200/90',
    countBoxActive: 'bg-emerald-900/45 border border-white/20',
    countNumIdle: 'text-emerald-700',
    countUnitIdle: 'text-emerald-600/80',
    countUnitActive: 'text-emerald-100',
    rowTag: 'bg-emerald-50 text-emerald-800 border border-emerald-200',
    rowDot: 'bg-emerald-600',
  },
  '4500-IEC': {
    shortBadge: 'IEC61511 · 4500',
    cardIdle:
      'bg-amber-50/90 hover:bg-amber-100/80 text-amber-950 border-amber-200 border-l-4 border-l-amber-500 shadow-[0_1px_2px_rgba(120,53,15,0.06)]',
    cardActive:
      'bg-amber-600 text-white border-amber-600 border-l-4 border-l-amber-200 shadow-md ring-2 ring-amber-500/30',
    iconBoxIdle: 'bg-amber-100 text-amber-700 border border-amber-200/80',
    iconBoxActive: 'bg-white/15 text-amber-50 border border-white/25',
    codeTagIdle: 'bg-amber-600 text-white',
    codeTagActive: 'bg-white/20 text-white',
    statusIdleWithItems: 'bg-amber-100 text-amber-900 border border-amber-300/70',
    statusIdleEmpty: 'bg-white/85 text-amber-700 border border-amber-200/80',
    statusActive: 'bg-amber-800/50 text-amber-50 border border-amber-200/40',
    titleIdle: 'text-amber-950',
    metaIdle: 'text-amber-900/75',
    metaActive: 'text-amber-50',
    countBoxIdle: 'bg-white/90 border border-amber-200/90',
    countBoxActive: 'bg-amber-800/45 border border-white/25',
    countNumIdle: 'text-amber-700',
    countUnitIdle: 'text-amber-700/80',
    countUnitActive: 'text-amber-50',
    rowTag: 'bg-amber-50 text-amber-900 border border-amber-200',
    rowDot: 'bg-amber-500',
  },
  OTROS: {
    shortBadge: 'SIN C.C. / OTROS',
    cardIdle:
      'bg-purple-50/85 hover:bg-purple-100/75 text-purple-950 border-purple-200 border-l-4 border-l-purple-600 shadow-[0_1px_2px_rgba(88,28,135,0.06)]',
    cardActive:
      'bg-purple-700 text-white border-purple-700 border-l-4 border-l-purple-300 shadow-md ring-2 ring-purple-500/30',
    iconBoxIdle: 'bg-purple-100 text-purple-700 border border-purple-200/80',
    iconBoxActive: 'bg-white/15 text-purple-100 border border-white/25',
    codeTagIdle: 'bg-purple-600 text-white',
    codeTagActive: 'bg-white/20 text-white',
    statusIdleWithItems: 'bg-purple-100 text-purple-800 border border-purple-200',
    statusIdleEmpty: 'bg-white/80 text-purple-500 border border-purple-200/70',
    statusActive: 'bg-purple-900/50 text-purple-100 border border-purple-300/40',
    titleIdle: 'text-purple-950',
    metaIdle: 'text-purple-900/75',
    metaActive: 'text-purple-100',
    countBoxIdle: 'bg-white/85 border border-purple-200/90',
    countBoxActive: 'bg-purple-900/45 border border-white/20',
    countNumIdle: 'text-purple-700',
    countUnitIdle: 'text-purple-600/80',
    countUnitActive: 'text-purple-100',
    rowTag: 'bg-purple-50 text-purple-800 border border-purple-200',
    rowDot: 'bg-purple-600',
  },
};

const FALLBACK_FOLDER_THEMES: FolderColorTheme[] = [
  {
    shortBadge: 'CC',
    cardIdle:
      'bg-purple-50/85 hover:bg-purple-100/75 text-purple-950 border-purple-200 border-l-4 border-l-purple-600 shadow-[0_1px_2px_rgba(88,28,135,0.06)]',
    cardActive:
      'bg-purple-700 text-white border-purple-700 border-l-4 border-l-purple-300 shadow-md ring-2 ring-purple-500/30',
    iconBoxIdle: 'bg-purple-100 text-purple-700 border border-purple-200/80',
    iconBoxActive: 'bg-white/15 text-purple-100 border border-white/25',
    codeTagIdle: 'bg-purple-600 text-white',
    codeTagActive: 'bg-white/20 text-white',
    statusIdleWithItems: 'bg-purple-100 text-purple-800 border border-purple-200',
    statusIdleEmpty: 'bg-white/80 text-purple-500 border border-purple-200/70',
    statusActive: 'bg-purple-900/50 text-purple-100 border border-purple-300/40',
    titleIdle: 'text-purple-950',
    metaIdle: 'text-purple-900/75',
    metaActive: 'text-purple-100',
    countBoxIdle: 'bg-white/85 border border-purple-200/90',
    countBoxActive: 'bg-purple-900/45 border border-white/20',
    countNumIdle: 'text-purple-700',
    countUnitIdle: 'text-purple-600/80',
    countUnitActive: 'text-purple-100',
    rowTag: 'bg-purple-50 text-purple-800 border border-purple-200',
    rowDot: 'bg-purple-600',
  },
  {
    shortBadge: 'CC',
    cardIdle:
      'bg-cyan-50/85 hover:bg-cyan-100/75 text-cyan-950 border-cyan-200 border-l-4 border-l-cyan-600 shadow-[0_1px_2px_rgba(22,78,99,0.06)]',
    cardActive:
      'bg-cyan-700 text-white border-cyan-700 border-l-4 border-l-cyan-300 shadow-md ring-2 ring-cyan-500/30',
    iconBoxIdle: 'bg-cyan-100 text-cyan-700 border border-cyan-200/80',
    iconBoxActive: 'bg-white/15 text-cyan-100 border border-white/25',
    codeTagIdle: 'bg-cyan-600 text-white',
    codeTagActive: 'bg-white/20 text-white',
    statusIdleWithItems: 'bg-cyan-100 text-cyan-800 border border-cyan-200',
    statusIdleEmpty: 'bg-white/80 text-cyan-600 border border-cyan-200/70',
    statusActive: 'bg-cyan-900/50 text-cyan-100 border border-cyan-300/40',
    titleIdle: 'text-cyan-950',
    metaIdle: 'text-cyan-900/75',
    metaActive: 'text-cyan-100',
    countBoxIdle: 'bg-white/85 border border-cyan-200/90',
    countBoxActive: 'bg-cyan-900/45 border border-white/20',
    countNumIdle: 'text-cyan-700',
    countUnitIdle: 'text-cyan-600/80',
    countUnitActive: 'text-cyan-100',
    rowTag: 'bg-cyan-50 text-cyan-800 border border-cyan-200',
    rowDot: 'bg-cyan-600',
  },
];

function getFolderTheme(key: CostCenterKey, index = 0): FolderColorTheme {
  return (
    FOLDER_THEMES_BY_KEY[key] ||
    FALLBACK_FOLDER_THEMES[index % FALLBACK_FOLDER_THEMES.length]
  );
}

export function HistorialActas({
  onOpenActa,
  onEditActa,
  canEdit,
  isAdmin = false,
  currentUserId,
  currentUserEmail,
  customLogoUrl,
  customPluspetrolLogoUrl,
  profilesByEmail,
  onNotify,
}: HistorialActasProps) {
  const [actas, setActas] = useState<ActaDevolucion[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [activeFolder, setActiveFolder] = useState<CostCenterKey | 'ALL'>('ALL');

  const [filterRegistro, setFilterRegistro] = useState('');
  const [filterProyecto, setFilterProyecto] = useState('');
  const [filterFecha, setFilterFecha] = useState('');
  const [filterCreador, setFilterCreador] = useState('');

  const [attachmentsActa, setAttachmentsActa] = useState<ActaDevolucion | null>(null);
  const [previewActa, setPreviewActa] = useState<ActaDevolucion | null>(null);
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

  const resolveCreatorDisplay = useCallback(
    (row: ActaDevolucion): { nombre: string; cargo: string; combined: string; email: string } => {
      const emailKey = (row.creado_por_email || '').trim().toLowerCase();
      const matchedProfile = emailKey && profilesByEmail ? profilesByEmail[emailKey] : undefined;

      let nombre =
        (row.creado_por_nombre || '').trim() ||
        (matchedProfile?.nombre || '').trim() ||
        (row.firmas?.almacen?.nombre || '').trim();

      let cargo =
        (row.creado_por_cargo || '').trim() ||
        (matchedProfile?.cargo || '').trim() ||
        (row.firmas?.almacen?.cargo || '').trim();

      if (!nombre && emailKey === 'ltorresvargas41@gmail.com') {
        nombre = ADMIN_DEFAULT_NAME;
      }

      if (nombre && !cargo) {
        const known = findAlmacenSignerByName(nombre);
        if (known) {
          cargo = known.cargo;
        } else if (emailKey === 'ltorresvargas41@gmail.com') {
          cargo = ADMIN_DEFAULT_CARGO;
        }
      }

      const combined =
        nombre && cargo
          ? `${nombre} - ${cargo}`
          : nombre || row.creado_por_email || 'Usuario';

      return {
        nombre,
        cargo,
        combined,
        email: row.creado_por_email || '',
      };
    },
    [profilesByEmail]
  );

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
    if (activeFolder === 'ALL') return actas;
    return actas.filter((item) => resolveCostCenterKey(item) === activeFolder);
  }, [actas, activeFolder]);

  const filteredActas = useMemo(() => {
    return folderActas.filter((item) => {
      const matchReg =
        !filterRegistro.trim() ||
        (item.numero_registro || '').toLowerCase().includes(filterRegistro.trim().toLowerCase());
      const matchProy =
        !filterProyecto.trim() ||
        `${item.proyecto || ''} ${item.cliente || ''}`
          .toLowerCase()
          .includes(filterProyecto.trim().toLowerCase());
      const emissionText = formatActaEmissionDateTime(item);
      const matchFecha =
        !filterFecha.trim() ||
        `${item.fecha || ''} ${emissionText}`
          .toLowerCase()
          .includes(filterFecha.trim().toLowerCase());
      const creator = resolveCreatorDisplay(item);
      const matchCreador =
        !filterCreador.trim() ||
        `${creator.combined} ${creator.email}`
          .toLowerCase()
          .includes(filterCreador.trim().toLowerCase());
      return matchReg && matchProy && matchFecha && matchCreador;
    });
  }, [
    folderActas,
    filterRegistro,
    filterProyecto,
    filterFecha,
    filterCreador,
    resolveCreatorDisplay,
  ]);

  const activeFolderLabel =
    activeFolder === 'ALL'
      ? 'Todas las Actas Emitidas'
      : getCostCenterOption(activeFolder).label;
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
            Historial de Actas Emitidas
          </h2>
          <p className="text-xs text-[#EBF3FA]/85 mt-0.5">
            Registro global en tiempo real con fecha y hora de emisión, responsable creador, vista previa PDF y adjuntos.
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

      {/* Carpetas independientes por Centro de Costo + Todas */}
      <div className="bg-slate-50/90 border-b border-slate-200 p-3 sm:p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-700">
              Carpetas por Centro de Costo
            </span>
            <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-medium text-slate-500">
              <span className="w-2 h-2 rounded-xs bg-indigo-600" />
              <span className="w-2 h-2 rounded-xs bg-emerald-600" />
              <span className="w-2 h-2 rounded-xs bg-amber-500" />
              <span className="w-2 h-2 rounded-xs bg-purple-600" />
            </span>
          </div>
          <button
            type="button"
            onClick={() => setActiveFolder('ALL')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold rounded-md border transition-all cursor-pointer ${
              activeFolder === 'ALL'
                ? 'bg-slate-800 text-white border-slate-800 shadow-xs ring-2 ring-slate-400/30'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100 hover:border-slate-400'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Todas las actas</span>
            <span
              className={`ml-0.5 px-1.5 py-0.5 rounded text-[10px] font-extrabold tabular-nums ${
                activeFolder === 'ALL'
                  ? 'bg-white/20 text-white'
                  : 'bg-slate-100 text-slate-800'
              }`}
            >
              {actas.length}
            </span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {folderStats.map((folder, index) => {
            const isActive = folder.key === activeFolder;
            const theme = getFolderTheme(folder.key, index);
            const statusText = isActive
              ? 'Abierta'
              : folder.count > 0
                ? 'Con actas'
                : 'Vacía';

            return (
              <button
                key={folder.key}
                type="button"
                onClick={() => setActiveFolder(folder.key)}
                className={`group text-left p-3.5 rounded-lg border transition-all duration-150 cursor-pointer flex items-start justify-between gap-3 ${
                  isActive ? theme.cardActive : theme.cardIdle
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <div
                    className={`w-9 h-9 rounded-md flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                      isActive ? theme.iconBoxActive : theme.iconBoxIdle
                    }`}
                  >
                    {isActive ? (
                      <FolderOpen className="w-5 h-5" />
                    ) : (
                      <Folder className="w-5 h-5" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 mb-1">
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9.5px] font-extrabold tracking-wide uppercase font-mono tabular-nums ${
                          isActive ? theme.codeTagActive : theme.codeTagIdle
                        }`}
                      >
                        {theme.shortBadge}
                      </span>
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9.5px] font-bold uppercase tracking-wide ${
                          isActive
                            ? theme.statusActive
                            : folder.count > 0
                              ? theme.statusIdleWithItems
                              : theme.statusIdleEmpty
                        }`}
                      >
                        {statusText}
                      </span>
                    </div>

                    <div
                      className={`text-xs font-extrabold tracking-tight leading-snug line-clamp-2 ${
                        isActive ? 'text-white' : theme.titleIdle
                      }`}
                      title={folder.label}
                    >
                      {folder.folderTitle}
                    </div>

                    <div
                      className={`text-[10.5px] mt-1.5 font-mono tabular-nums ${
                        isActive ? theme.metaActive : theme.metaIdle
                      }`}
                    >
                      Siguiente:{' '}
                      <strong className={isActive ? 'text-white' : ''}>
                        {folder.nextRegistro}
                      </strong>
                    </div>
                  </div>
                </div>

                <div
                  className={`text-center shrink-0 min-w-[54px] px-2.5 py-1.5 rounded-md transition-colors ${
                    isActive ? theme.countBoxActive : theme.countBoxIdle
                  }`}
                >
                  <div
                    className={`text-lg font-extrabold tabular-nums leading-none ${
                      isActive ? 'text-white' : theme.countNumIdle
                    }`}
                  >
                    {folder.count}
                  </div>
                  <div
                    className={`text-[9.5px] font-bold uppercase tracking-wide mt-1 ${
                      isActive ? theme.countUnitActive : theme.countUnitIdle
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
              placeholder="Filtrar por Creador (nombre, cargo o correo)..."
              className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-[#0066B3]/30 rounded focus:outline-none focus:border-[#003366]"
            />
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#002244]">
          <span className="tabular-nums">
            <strong className="text-[#003366]">{activeFolderLabel}</strong>: mostrando{' '}
            <strong>{filteredActas.length}</strong> de <strong>{folderActas.length}</strong> actas
            {activeFolder !== 'ALL' && (
              <span className="text-slate-500"> ({actas.length} registradas en total)</span>
            )}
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
            No se encontraron actas en {activeFolderLabel}
          </p>
          <p>
            {hasFilters
              ? 'Pruebe ajustando o limpiando los filtros de búsqueda.'
              : 'Cuando guarde actas emitidas aparecerán listadas aquí.'}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F4F7FA] border-b border-[#003366]/20 text-[#003366] uppercase text-[10px] font-bold">
                <th className="py-2.5 px-4">N° Registro</th>
                <th className="py-2.5 px-3">Fecha y Hora de Emisión</th>
                <th className="py-2.5 px-3">Proyecto / Cliente</th>
                <th className="py-2.5 px-3">Almacén Destino / OC</th>
                <th className="py-2.5 px-3 text-center">Ítems</th>
                <th className="py-2.5 px-3 text-center">Sustentos</th>
                <th className="py-2.5 px-3">PDFs Adjuntos</th>
                <th className="py-2.5 px-3">Generado Por</th>
                <th className="py-2.5 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredActas.map((row) => {
                const fotoCount = row.fotos?.length || 0;
                const pdfCount = row.pdfs?.length || 0;
                const linkCount = row.enlaces?.length || 0;
                const emissionDateTime = formatActaEmissionDateTime(row);
                const creator = resolveCreatorDisplay(row);

                const rowCcKey = resolveCostCenterKey(row);
                const rowTheme = getFolderTheme(rowCcKey);
                const rowCcBadge =
                  rowCcKey === 'OTROS'
                    ? row.cc?.trim()
                      ? `OTROS · ${row.cc.trim()}`
                      : 'SIN C.C.'
                    : rowTheme.shortBadge;

                return (
                  <tr
                    key={row.id || row.numero_registro}
                    className="hover:bg-[#EBF3FA]/45 transition-colors"
                  >
                    <td className="py-3 px-4 font-mono font-bold text-[#B91C1C] tabular-nums whitespace-nowrap">
                      {row.numero_registro || 'S/N'}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="inline-flex items-center gap-1 font-mono tabular-nums font-semibold text-[#002244] text-[11px]">
                        <Clock className="w-3 h-3 text-[#0066B3] shrink-0" />
                        <span>{emissionDateTime}</span>
                      </div>
                    </td>
                    <td className="py-3 px-3 max-w-xs">
                      <p className="font-bold text-[#003366] truncate" title={row.proyecto}>
                        {row.proyecto || 'SIN PROYECTO'}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-bold font-mono tabular-nums ${rowTheme.rowTag}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${rowTheme.rowDot}`} />
                          {rowCcBadge}
                        </span>
                        <span className="truncate">
                          {row.cliente} {row.area ? `· ${row.area}` : ''}
                        </span>
                      </div>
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
                    <td className="py-3 px-3 text-[11px] max-w-[230px]">
                      <p
                        className="font-semibold text-[#002244] truncate"
                        title={creator.combined}
                      >
                        {creator.combined}
                      </p>
                      {creator.email && creator.email !== creator.combined && (
                        <p className="text-[10px] text-slate-500 font-mono truncate" title={creator.email}>
                          {creator.email}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {(() => {
                        const normalizedEmail = (currentUserEmail || '').trim().toLowerCase();
                        const rowCreatorEmail = (row.creado_por_email || '').trim().toLowerCase();
                        const isCreator =
                          (Boolean(currentUserId) && row.creado_por_id === currentUserId) ||
                          (Boolean(normalizedEmail) && rowCreatorEmail === normalizedEmail);
                        const canEditRow = Boolean(row.id) && (isAdmin || (canEdit && isCreator));

                        return (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPreviewActa(row)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#003366] bg-white hover:bg-[#EBF3FA] border border-[#0066B3]/35 rounded transition-colors cursor-pointer"
                              title="Abrir vista previa oficial PDF del acta"
                            >
                              <Eye className="w-3 h-3 text-[#0066B3]" />
                              Vista Previa
                            </button>

                            {canEditRow && onEditActa && (
                              <button
                                type="button"
                                onClick={() => onEditActa(row)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-white bg-[#0066B3] hover:bg-[#005599] rounded transition-colors cursor-pointer"
                                title="Editar esta acta manteniendo su N° de Registro"
                              >
                                <Pencil className="w-3 h-3" />
                                Editar
                              </button>
                            )}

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
                        );
                      })()}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {previewActa && (
        <ActaPdfPreviewModal
          acta={previewActa}
          customLogoUrl={customLogoUrl}
          customPluspetrolLogoUrl={customPluspetrolLogoUrl}
          onClose={() => setPreviewActa(null)}
          onNotify={onNotify}
        />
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
