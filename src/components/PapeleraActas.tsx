import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
} from 'firebase/firestore';
import {
  FileText,
  Image as ImageIcon,
  Loader2,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  ACTAS_COLLECTION,
  db,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import type { ActaDevolucion } from '../types/acta';

interface PapeleraActasProps {
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function PapeleraActas({ onNotify }: PapeleraActasProps) {
  const [deletedActas, setDeletedActas] = useState<ActaDevolucion[]>([]);
  const [loading, setLoading] = useState(true);
  const [restoringId, setRestoringId] = useState<string | null>(null);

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
          .filter((item) => item.eliminada === true);
        setDeletedActas(list);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        handleFirestoreError(err, OperationType.LIST, ACTAS_COLLECTION);
      }
    );

    return () => unsubscribe();
  }, []);

  const handleRestore = async (row: ActaDevolucion) => {
    if (!row.id) return;
    setRestoringId(row.id);
    try {
      await updateDoc(doc(db, ACTAS_COLLECTION, row.id), {
        eliminada: false,
        eliminada_at: null,
        eliminada_por: null,
        updated_at: new Date().toISOString(),
      });
      onNotify(
        'success',
        `Acta ${row.numero_registro || ''} restaurada al Historial de Actas.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${ACTAS_COLLECTION}/${row.id}`);
    } finally {
      setRestoringId(null);
    }
  };

  return (
    <div className="bg-white border border-[#003366]/15 rounded-lg shadow-xs overflow-hidden">
      <div className="bg-[#003366] text-white px-5 py-3.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Trash2 className="w-4 h-4 text-[#EBF3FA]" />
          <div>
            <h2 className="text-sm font-bold uppercase tracking-wide">
              Papelera de Seguridad (Solo Administradora)
            </h2>
            <p className="text-xs text-[#EBF3FA]/80 mt-0.5">
              Las actas eliminadas permanecen resguardadas junto a sus archivos en Firebase Storage y pueden restaurarse con un clic.
            </p>
          </div>
        </div>
        <span className="text-xs font-mono tabular-nums font-bold bg-[#002244] px-2.5 py-1 rounded">
          {deletedActas.length} en papelera
        </span>
      </div>

      {loading ? (
        <div className="p-10 flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="w-6 h-6 animate-spin text-[#0066B3]" />
          <span>Cargando papelera desde Cloud Firestore...</span>
        </div>
      ) : deletedActas.length === 0 ? (
        <div className="p-10 text-center text-xs text-slate-500">
          <p className="font-semibold text-[#003366] text-sm mb-1">
            La papelera está vacía
          </p>
          <p>Ninguna acta ha sido marcada como eliminada.</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F4F7FA] border-b border-[#003366]/20 text-[#003366] uppercase text-[10px] font-bold">
                <th className="py-2.5 px-4">N° Registro</th>
                <th className="py-2.5 px-3">Fecha Acta</th>
                <th className="py-2.5 px-3">Proyecto / Cliente</th>
                <th className="py-2.5 px-3 text-center">Adjuntos</th>
                <th className="py-2.5 px-3">Eliminada Por</th>
                <th className="py-2.5 px-4 text-right">Restaurar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {deletedActas.map((row) => (
                <tr key={row.id} className="hover:bg-[#EBF3FA]/40 transition-colors">
                  <td className="py-3 px-4 font-mono font-bold text-[#B91C1C] tabular-nums whitespace-nowrap">
                    {row.numero_registro || 'S/N'}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-[#002244] whitespace-nowrap">
                    {row.fecha || '-'}
                  </td>
                  <td className="py-3 px-3 max-w-xs">
                    <p className="font-bold text-[#003366] truncate">{row.proyecto || '-'}</p>
                    <p className="text-[11px] text-slate-600 truncate">{row.cliente}</p>
                  </td>
                  <td className="py-3 px-3 text-center">
                    <span className="inline-flex items-center gap-2 text-[11px] tabular-nums text-[#002244]">
                      <span className="inline-flex items-center gap-0.5">
                        <ImageIcon className="w-3.5 h-3.5 text-[#0066B3]" />
                        {row.fotos?.length || 0}
                      </span>
                      <span className="inline-flex items-center gap-0.5">
                        <FileText className="w-3.5 h-3.5 text-[#B91C1C]" />
                        {row.pdfs?.length || 0}
                      </span>
                    </span>
                  </td>
                  <td className="py-3 px-3 text-[11px] text-slate-600">
                    <p>{row.eliminada_por || '-'}</p>
                    {row.eliminada_at && (
                      <p className="text-[10px] text-slate-400 font-mono tabular-nums">
                        {new Date(row.eliminada_at).toLocaleString()}
                      </p>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      disabled={restoringId === row.id}
                      onClick={() => handleRestore(row)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-[#0066B3] hover:bg-[#005599] disabled:opacity-60 rounded transition-colors cursor-pointer"
                    >
                      {restoringId === row.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RotateCcw className="w-3.5 h-3.5" />
                      )}
                      Restaurar Acta
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
