import { authFetch } from './firebase';
import {
  type DefaultSignature,
  type FirmanteRecord,
  normalizeSignerNameKey,
  type SignerArea,
} from '../types/acta';

const LOCAL_FIRMANTES_CACHE_KEY = 'ltorres_firmantes_cache_v1';

export function readLocalFirmantesCache(): FirmanteRecord[] {
  try {
    if (typeof window === 'undefined') return [];
    const raw = window.localStorage.getItem(LOCAL_FIRMANTES_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as FirmanteRecord[]) : [];
  } catch {
    return [];
  }
}

export function writeLocalFirmantesCache(list: FirmanteRecord[]): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(LOCAL_FIRMANTES_CACHE_KEY, JSON.stringify(list));
  } catch {
    // Ignorar error de cuota en almacenamiento local
  }
}

export function mergeFirmanteInList(
  current: FirmanteRecord[],
  record: FirmanteRecord
): FirmanteRecord[] {
  const targetKey = normalizeSignerNameKey(record.nombreKey || record.nombre);
  const next = current.filter(
    (item) => normalizeSignerNameKey(item.nombreKey || item.nombre) !== targetKey
  );
  next.push({
    ...record,
    nombreKey: targetKey,
  });
  next.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }));
  return next;
}

export async function fetchAllFirmantesFromDb(): Promise<FirmanteRecord[]> {
  const res = await authFetch('/api/firmantes', { method: 'GET' });
  const data = (await res.json().catch(() => ({}))) as {
    firmantes?: FirmanteRecord[];
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'No se pudieron cargar los firmantes desde la base de datos.');
  }
  const list = Array.isArray(data.firmantes) ? data.firmantes : [];
  writeLocalFirmantesCache(list);
  return list;
}

export async function lookupFirmanteInDb(nombre: string): Promise<FirmanteRecord | null> {
  const clean = nombre.trim();
  if (!clean) return null;
  const res = await authFetch(`/api/firmantes/lookup?nombre=${encodeURIComponent(clean)}`, {
    method: 'GET',
  });
  const data = (await res.json().catch(() => ({}))) as {
    firmante?: FirmanteRecord | null;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'No se pudo consultar la firma del firmante.');
  }
  return data.firmante ?? null;
}

export async function saveFirmanteInDb(payload: {
  nombre: string;
  cargo: string;
  area: SignerArea;
  sig: DefaultSignature;
}): Promise<FirmanteRecord> {
  const res = await authFetch('/api/firmantes', {
    method: 'POST',
    body: JSON.stringify({
      nombre: payload.nombre.trim(),
      cargo: payload.cargo.trim(),
      area: payload.area,
      firmaTipo: payload.sig.firmaTipo,
      firmaImagen: payload.sig.firmaTipo === 'draw' ? payload.sig.firmaImagen : '',
      firmaTexto: payload.sig.firmaTipo === 'text' ? payload.sig.firmaTexto.trim() : '',
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    firmante?: FirmanteRecord;
    error?: string;
  };
  if (!res.ok || !data.firmante) {
    throw new Error(data.error || 'No se pudo guardar la firma predeterminada del firmante.');
  }
  return data.firmante;
}
