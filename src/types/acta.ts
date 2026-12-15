export type UserRole = 'admin' | 'editor' | 'lector';

export interface DefaultSignature {
  firmaTipo: 'draw' | 'text';
  firmaImagen: string;
  firmaTexto: string;
}

export interface UserProfile {
  id: string;
  nombre: string;
  email: string;
  cargo?: string;
  rol: UserRole;
  requiereCambioClave?: boolean;
  firma_predeterminada?: DefaultSignature | null;
  created_at?: string;
}

export const ADMIN_DEFAULT_NAME = 'Luis Torres Vargas';
export const ADMIN_DEFAULT_CARGO = 'Operario de Almacén';

export type SignerArea = 'ALMACEN' | 'QAQC' | 'LOGISTICA';

export interface FirmanteRecord {
  id?: number;
  nombreKey: string;
  nombre: string;
  cargo: string;
  area: SignerArea;
  firmaTipo: 'draw' | 'text';
  firmaImagen: string;
  firmaTexto: string;
  updatedByEmail?: string;
  updatedAt?: string;
}

export function normalizeSignerNameKey(rawName?: string): string {
  return (rawName || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
}

export interface AlmacenSignerOption {
  nombre: string;
  cargo: string;
}

export const ALMACEN_SIGNER_OPTIONS: AlmacenSignerOption[] = [
  { nombre: 'Luis Torres Vargas', cargo: 'Operario de Almacén' },
  { nombre: 'Carlos Gutierrez', cargo: 'Jefe de Almacén' },
];

export function findAlmacenSignerByName(rawName?: string): AlmacenSignerOption | undefined {
  const clean = (rawName || '').trim().toLowerCase();
  if (!clean) return undefined;
  return ALMACEN_SIGNER_OPTIONS.find((opt) => opt.nombre.toLowerCase() === clean);
}

export function findAlmacenSignerByCargo(rawCargo?: string): AlmacenSignerOption | undefined {
  const clean = (rawCargo || '').trim().toLowerCase();
  if (!clean) return undefined;
  return ALMACEN_SIGNER_OPTIONS.find((opt) => opt.cargo.toLowerCase() === clean);
}

export interface ActaItem {
  id: string;
  item: number;
  codigo_sistema: string;
  codigo_ppc: string;
  descripcion: string;
  und_med: string;
  cantidad_devuelta: string;
  oc: string;
  proveedor: string;
  tag: string;
  colada: string;
  serie: string;
  ubicacion: string;
  observaciones: string;
}

export interface ActaFoto {
  id: string;
  name: string;
  url: string;
  size?: number;
  type?: string;
  uploadedAt?: string;
  storageMode?: 'cloudinary' | 'firestore' | 'legacy';
}

export interface ActaPdf {
  id: string;
  name: string;
  url: string;
  size?: number;
  type?: string;
  uploadedAt?: string;
  storageMode?: 'cloudinary' | 'firestore' | 'legacy';
}

export interface ActaAdjuntoDoc {
  id: string;
  actaId: string;
  kind: 'foto' | 'pdf';
  name: string;
  size: number;
  type: string;
  dataUrl: string;
  uploadedAt: string;
  creado_por_id?: string;
}

export interface ActaEnlace {
  id: string;
  title: string;
  url: string;
  addedAt?: string;
}

export interface SignatureData {
  fecha: string;
  firmaTipo: 'draw' | 'text';
  firmaImagen: string; // Base64 PNG data URL if drawn
  firmaTexto: string; // Typed signature if text mode
  nombre: string;
  cargo: string;
}

export interface ActaFirmas {
  almacen: SignatureData;
  qaqc: SignatureData;
  logistica: SignatureData;
}

export interface ActaDevolucion {
  id?: string;
  codigo_formato: string;
  fecha_formato: string;
  cliente: string;
  proyecto: string;
  proveedor: string;
  fecha: string;
  documento_devolucion: string;
  numero_registro: string;
  almacen_destino: string;
  cc_key?: CostCenterKey;
  cc: string;
  cc_descripcion: string;
  area: string;
  orden_compra: string;
  documento_referencia: string;
  guia_remision: string;
  items: ActaItem[];
  comentarios: string;
  fotos: ActaFoto[];
  pdfs: ActaPdf[];
  enlaces?: ActaEnlace[];
  firmas: ActaFirmas;
  eliminada?: boolean;
  eliminada_at?: string | null;
  eliminada_por?: string | null;
  creado_por_id?: string;
  creado_por_email?: string;
  creado_por_nombre?: string;
  creado_por_cargo?: string;
  fecha_hora_emision?: string;
  created_at?: string;
  updated_at?: string;
}

export function createEmptyItem(index: number): ActaItem {
  return {
    id: crypto.randomUUID(),
    item: index,
    codigo_sistema: '',
    codigo_ppc: '',
    descripcion: '',
    und_med: 'Und',
    cantidad_devuelta: '1.00',
    oc: '',
    proveedor: '',
    tag: '-',
    colada: '-',
    serie: '-',
    ubicacion: 'ALMACEN',
    observaciones: '',
  };
}

export function createEmptySignature(defaultFecha = ''): SignatureData {
  return {
    fecha: defaultFecha,
    firmaTipo: 'draw',
    firmaImagen: '',
    firmaTexto: '',
    nombre: '',
    cargo: '',
  };
}

export function hasSignatureData(sig?: Partial<SignatureData> | null): boolean {
  if (!sig) return false;
  return (
    (sig.firmaTipo === 'draw' && Boolean(sig.firmaImagen)) ||
    (sig.firmaTipo === 'text' && Boolean(sig.firmaTexto?.trim()))
  );
}

export function getTodayFormatted(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function formatDateTimeAmPm(date: Date = new Date()): string {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  let hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  if (hours === 0) hours = 12;
  const hh = String(hours).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${minutes} ${ampm}`;
}

export function formatActaEmissionDateTime(acta: Pick<ActaDevolucion, 'fecha_hora_emision' | 'created_at' | 'fecha' | 'firmas'>): string {
  if (acta.fecha_hora_emision && acta.fecha_hora_emision.trim()) {
    return acta.fecha_hora_emision.trim();
  }
  if (acta.firmas?.almacen?.fecha && /\b(AM|PM)\b/i.test(acta.firmas.almacen.fecha)) {
    return acta.firmas.almacen.fecha.trim();
  }
  if (acta.created_at) {
    const parsed = new Date(acta.created_at);
    if (!Number.isNaN(parsed.getTime())) {
      return formatDateTimeAmPm(parsed);
    }
  }
  return acta.fecha || '-';
}

export type CostCenterKey = '4500.04' | '4500-FG' | '4500-IEC' | 'OTROS';

export interface CostCenterOption {
  key: CostCenterKey;
  cc: string;
  proyecto: string;
  label: string;
  folderTitle: string;
}

export const COST_CENTER_OPTIONS: CostCenterOption[] = [
  {
    key: '4500.04',
    cc: '4500.04',
    proyecto: 'TRABAJOS INTERCONEXION B58',
    label: '4500.04 - Trabajos Interconexion B58',
    folderTitle: 'TRABAJOS INTERCONEXION B58',
  },
  {
    key: '4500-FG',
    cc: '4500',
    proyecto: 'EPC MALVINAS F&G DETECTION SYSTEM',
    label: '4500 - EPC MALVINAS F&G DETECTION SYSTEM',
    folderTitle: 'EPC MALVINAS F&G DETECTION SYSTEM',
  },
  {
    key: '4500-IEC',
    cc: '4500',
    proyecto: 'EPC MALVINAS IMPLEMENTACION IEC61511',
    label: '4500 - EPC MALVINAS IMPLEMENTACION IEC61511',
    folderTitle: 'EPC MALVINAS IMPLEMENTACION IEC61511',
  },
  {
    key: 'OTROS',
    cc: '',
    proyecto: '',
    label: 'OTROS PROYECTOS / SIN C.C.',
    folderTitle: 'OTROS PROYECTOS / SIN C.C.',
  },
];

export const ALMACEN_DESTINO_OPTIONS = [
  'ALMACEN SEPCON',
  'ALMACENES AID/PPC',
] as const;

export function getCostCenterOption(key: CostCenterKey): CostCenterOption {
  return COST_CENTER_OPTIONS.find((opt) => opt.key === key) || COST_CENTER_OPTIONS[0];
}

export function resolveCostCenterKey(fields: {
  cc_key?: CostCenterKey | string;
  cc?: string;
  cc_descripcion?: string;
  proyecto?: string;
}): CostCenterKey {
  if (
    fields.cc_key === '4500.04' ||
    fields.cc_key === '4500-FG' ||
    fields.cc_key === '4500-IEC' ||
    fields.cc_key === 'OTROS'
  ) {
    return fields.cc_key;
  }

  const cc = (fields.cc || '').trim().toUpperCase();
  const desc = `${fields.proyecto || ''} ${fields.cc_descripcion || ''}`.toUpperCase();

  if (cc === '4500-IEC' || desc.includes('IEC61511') || desc.includes('IMPLEMENTACION IEC')) {
    return '4500-IEC';
  }
  if (cc === '4500-FG' || desc.includes('F&G') || desc.includes('DETECTION SYSTEM')) {
    return '4500-FG';
  }
  if (cc === '4500.04' || desc.includes('B58') || desc.includes('INTERCONEXION')) {
    return '4500.04';
  }
  return 'OTROS';
}

export function computeNextRegistroNumber(
  actas: ActaDevolucion[],
  targetKey: CostCenterKey
): string {
  let maxNum = 0;
  for (const item of actas) {
    if (item.eliminada === true) continue;
    if (resolveCostCenterKey(item) !== targetKey) continue;
    const raw = (item.numero_registro || '').trim().toUpperCase();
    const match = raw.match(/^AD(\d+)$/) || raw.match(/(\d+)$/);
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }
  return `AD${String(maxNum + 1).padStart(4, '0')}`;
}

export function createDefaultActa(
  userEmail?: string,
  defaultRegistro = 'AD0001',
  costCenterKey: CostCenterKey = '4500.04'
): ActaDevolucion {
  const today = getTodayFormatted();
  const ccOpt = getCostCenterOption(costCenterKey);
  return {
    codigo_formato: 'PMAI-300-OF-X-002- Prot 01 Revision:0',
    fecha_formato: '15/05/2021',
    cliente: 'PLUSPETROL',
    proyecto: ccOpt.proyecto,
    proveedor: 'PPC',
    fecha: today,
    documento_devolucion: '1/1',
    numero_registro: defaultRegistro,
    almacen_destino: ALMACEN_DESTINO_OPTIONS[0],
    cc_key: ccOpt.key,
    cc: ccOpt.cc,
    cc_descripcion: ccOpt.proyecto,
    area: 'E&I',
    orden_compra: '3100144103',
    documento_referencia: 'Guía de Remisión',
    guia_remision: '',
    items: [],
    comentarios: '',
    fotos: [],
    pdfs: [],
    enlaces: [],
    eliminada: false,
    firmas: {
      almacen: createEmptySignature(today),
      qaqc: createEmptySignature(today),
      logistica: createEmptySignature(today),
    },
    creado_por_email: userEmail || '',
  };
}
