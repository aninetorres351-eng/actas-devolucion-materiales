export type UserRole = 'admin' | 'editor' | 'lector';

export interface UserProfile {
  id: string;
  nombre: string;
  email: string;
  rol: UserRole;
  created_at?: string;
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
  storageMode?: 'firestore' | 'legacy';
}

export interface ActaPdf {
  id: string;
  name: string;
  url: string;
  size?: number;
  type?: string;
  uploadedAt?: string;
  storageMode?: 'firestore' | 'legacy';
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
    ubicacion: 'ALMACEN SEPCON',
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

export function getTodayFormatted(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export type CostCenterKey = '4500.04' | '4500-FG' | '4500-IEC';

export interface CostCenterOption {
  key: CostCenterKey;
  cc: string;
  proyecto: string;
  label: string;
}

export const COST_CENTER_OPTIONS: CostCenterOption[] = [
  {
    key: '4500.04',
    cc: '4500.04',
    proyecto: 'TRABAJOS INTERCONEXION B58',
    label: '4500.04 - Trabajos Interconexion B58',
  },
  {
    key: '4500-FG',
    cc: '4500',
    proyecto: 'EPC MALVINAS F&G DETECTION SYSTEM',
    label: '4500 - EPC MALVINAS F&G DETECTION SYSTEM',
  },
  {
    key: '4500-IEC',
    cc: '4500',
    proyecto: 'EPC MALVINAS IMPLEMENTACION IEC61511',
    label: '4500 - EPC MALVINAS IMPLEMENTACION IEC61511',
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
  cc?: string;
  cc_descripcion?: string;
  proyecto?: string;
}): CostCenterKey {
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
  return '4500.04';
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
    cc: ccOpt.cc,
    cc_descripcion: ccOpt.proyecto,
    area: 'E&I',
    orden_compra: '3100144103',
    documento_referencia: 'Guía de Remisión',
    guia_remision: '',
    items: [
      createEmptyItem(1),
      createEmptyItem(2),
      createEmptyItem(3),
    ],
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
