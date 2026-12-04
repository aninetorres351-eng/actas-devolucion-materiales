import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
} from 'firebase/firestore';
import {
  ACTAS_COLLECTION,
  ADJUNTOS_SUBCOLLECTION,
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';
import type { ActaAdjuntoDoc, ActaDevolucion, ActaFoto, ActaPdf } from '../types/acta';

// Límites estrictos para plan gratuito Firestore Spark (máx 1 MiB/documento)
const MAX_IMAGE_WIDTH = 1000;
const INITIAL_JPEG_QUALITY = 0.65;
const TARGET_MAX_IMAGE_BYTES = 120 * 1024; // 120 KB
export const MAX_PDF_BYTES = 700 * 1024; // 700 KB
export const PDF_TOO_LARGE_MESSAGE =
  'Este PDF pesa más de 700 KB. Súbelo a Google Drive y pega el enlace en la sección de Enlaces Externos de abajo';

export function sanitizeFileName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_');
}

export function formatBytes(bytes?: number): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function isValidExternalUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('No se pudo convertir el archivo a formato Base64.'));
      }
    };
    reader.onerror = () => reject(new Error('Error leyendo archivo en el navegador.'));
    reader.readAsDataURL(blob);
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('No se pudo generar la imagen comprimida.'));
      },
      'image/jpeg',
      quality
    );
  });
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error(`No se pudo leer la imagen ${file.name}.`));
    };
    img.src = objectUrl;
  });
}

/**
 * Comprime una imagen en el navegador a JPEG (máximo 1000px de ancho, calidad 0.65)
 * asegurando que pese menos de 120 KB y la convierte a Data URL (Base64).
 */
export async function compressImageToJpegDataUrl(file: File): Promise<{
  dataUrl: string;
  fileName: string;
  size: number;
  type: 'image/jpeg';
  originalSize: number;
}> {
  const img = await loadImageElement(file);
  const baseName = file.name.replace(/\.[^.]+$/, '') || 'evidencia';
  const fileName = `${sanitizeFileName(baseName)}.jpg`;

  const origW = img.naturalWidth || img.width || 1;
  const origH = img.naturalHeight || img.height || 1;

  let targetWidth = Math.min(origW, MAX_IMAGE_WIDTH);
  let targetHeight = Math.round((origH * targetWidth) / origW);

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('El navegador no soporta compresión en Canvas.');
  }

  const drawResized = (w: number, h: number) => {
    canvas.width = Math.max(1, w);
    canvas.height = Math.max(1, h);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  };

  drawResized(targetWidth, targetHeight);
  let blob = await canvasToBlob(canvas, INITIAL_JPEG_QUALITY);

  // Reducir calidad si supera 120 KB
  const qualitySteps = [0.58, 0.5, 0.42, 0.35];
  for (const q of qualitySteps) {
    if (blob.size <= TARGET_MAX_IMAGE_BYTES) break;
    blob = await canvasToBlob(canvas, q);
  }

  // Si aún supera 120 KB, reducir resolución manteniendo proporción
  const widthSteps = [800, 640];
  for (const nextW of widthSteps) {
    if (blob.size <= TARGET_MAX_IMAGE_BYTES) break;
    if (targetWidth > nextW) {
      targetWidth = nextW;
      targetHeight = Math.round((origH * targetWidth) / origW);
      drawResized(targetWidth, targetHeight);
      blob = await canvasToBlob(canvas, 0.6);
      if (blob.size > TARGET_MAX_IMAGE_BYTES) {
        blob = await canvasToBlob(canvas, 0.45);
      }
    }
  }

  const dataUrl = await blobToDataUrl(blob);

  return {
    dataUrl,
    fileName,
    size: blob.size,
    type: 'image/jpeg',
    originalSize: file.size,
  };
}

/**
 * Valida que el PDF pese <= 700 KB y lo convierte a Data URL Base64.
 */
export async function readPdfAsDataUrl(file: File): Promise<{
  dataUrl: string;
  fileName: string;
  size: number;
  type: string;
}> {
  if (file.size > MAX_PDF_BYTES) {
    throw new Error(PDF_TOO_LARGE_MESSAGE);
  }

  const dataUrl = await blobToDataUrl(file);
  return {
    dataUrl,
    fileName: file.name,
    size: file.size,
    type: file.type || 'application/pdf',
  };
}

/**
 * Guarda un adjunto (foto o PDF en Base64) dentro de la subcolección
 * actas_devolucion/{actaId}/adjuntos/{adjuntoId} en Cloud Firestore.
 */
export async function saveActaAttachmentToFirestore(
  actaId: string,
  file: File,
  kind: 'foto' | 'pdf'
): Promise<{
  id: string;
  name: string;
  url: string;
  size: number;
  type: string;
  uploadedAt: string;
  storageMode: 'firestore';
}> {
  const adjuntoId = crypto.randomUUID();
  const uploadedAt = new Date().toISOString();

  let name: string;
  let dataUrl: string;
  let size: number;
  let type: string;

  if (kind === 'foto') {
    const compressed = await compressImageToJpegDataUrl(file);
    name = compressed.fileName;
    dataUrl = compressed.dataUrl;
    size = compressed.size;
    type = compressed.type;
  } else {
    const pdfRes = await readPdfAsDataUrl(file);
    name = pdfRes.fileName;
    dataUrl = pdfRes.dataUrl;
    size = pdfRes.size;
    type = pdfRes.type;
  }

  const docPayload: ActaAdjuntoDoc = {
    id: adjuntoId,
    actaId,
    kind,
    name,
    size,
    type,
    dataUrl,
    uploadedAt,
    creado_por_id: auth.currentUser?.uid || '',
  };

  try {
    await setDoc(
      doc(db, ACTAS_COLLECTION, actaId, ADJUNTOS_SUBCOLLECTION, adjuntoId),
      docPayload
    );
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.CREATE,
      `${ACTAS_COLLECTION}/${actaId}/${ADJUNTOS_SUBCOLLECTION}/${adjuntoId}`
    );
  }

  return {
    id: adjuntoId,
    name,
    url: dataUrl,
    size,
    type,
    uploadedAt,
    storageMode: 'firestore',
  };
}

/**
 * Elimina un adjunto de la subcolección actas_devolucion/{actaId}/adjuntos/{adjuntoId}.
 */
export async function deleteActaAttachmentFromFirestore(
  actaId: string | undefined,
  adjuntoId: string
): Promise<void> {
  if (!actaId || !adjuntoId) return;
  try {
    await deleteDoc(doc(db, ACTAS_COLLECTION, actaId, ADJUNTOS_SUBCOLLECTION, adjuntoId));
  } catch {
    // Ignorar si el adjunto solo existía en memoria o ya fue eliminado
  }
}

/**
 * Obtiene todos los adjuntos (Base64) de la subcolección de un acta.
 */
export async function fetchActaAdjuntos(actaId: string): Promise<ActaAdjuntoDoc[]> {
  try {
    const snap = await getDocs(
      collection(db, ACTAS_COLLECTION, actaId, ADJUNTOS_SUBCOLLECTION)
    );
    return snap.docs.map((d) => ({
      ...(d.data() as ActaAdjuntoDoc),
      id: d.id,
    }));
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.LIST,
      `${ACTAS_COLLECTION}/${actaId}/${ADJUNTOS_SUBCOLLECTION}`
    );
  }
}

/**
 * Obtiene el Data URL de un adjunto individual desde la subcolección.
 */
export async function fetchSingleAdjuntoDataUrl(
  actaId: string,
  adjuntoId: string
): Promise<string | null> {
  try {
    const snap = await getDoc(
      doc(db, ACTAS_COLLECTION, actaId, ADJUNTOS_SUBCOLLECTION, adjuntoId)
    );
    if (!snap.exists()) return null;
    const data = snap.data() as Partial<ActaAdjuntoDoc>;
    return typeof data.dataUrl === 'string' ? data.dataUrl : null;
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.GET,
      `${ACTAS_COLLECTION}/${actaId}/${ADJUNTOS_SUBCOLLECTION}/${adjuntoId}`
    );
  }
}

/**
 * Hidrata los campos `url` de `fotos` y `pdfs` de un acta leyendo la subcolección
 * actas_devolucion/{actaId}/adjuntos cuando `url` está vacío.
 */
export async function hydrateActaAttachments(acta: ActaDevolucion): Promise<ActaDevolucion> {
  if (!acta.id) return acta;
  const needsHydration =
    (acta.fotos || []).some((f) => !f.url) || (acta.pdfs || []).some((p) => !p.url);
  if (!needsHydration) return acta;

  const docs = await fetchActaAdjuntos(acta.id);
  const byId = new Map<string, string>();
  for (const item of docs) {
    if (item.dataUrl) {
      byId.set(item.id, item.dataUrl);
    }
  }

  return {
    ...acta,
    fotos: (acta.fotos || []).map((f) => ({
      ...f,
      url: f.url || byId.get(f.id) || '',
    })),
    pdfs: (acta.pdfs || []).map((p) => ({
      ...p,
      url: p.url || byId.get(p.id) || '',
    })),
  };
}

/**
 * Limpia los strings Base64 pesados (`data:...`) antes de guardar el documento
 * principal del acta en Cloud Firestore (manteniendo la metadata ligera).
 */
export function stripBase64FromMetadata(
  fotos: ActaFoto[],
  pdfs: ActaPdf[]
): { fotos: ActaFoto[]; pdfs: ActaPdf[] } {
  return {
    fotos: fotos.map((f) => ({
      id: f.id,
      name: f.name,
      url: f.url && !f.url.startsWith('data:') ? f.url : '',
      size: f.size,
      type: f.type,
      uploadedAt: f.uploadedAt,
      storageMode: f.storageMode || 'firestore',
    })),
    pdfs: pdfs.map((p) => ({
      id: p.id,
      name: p.name,
      url: p.url && !p.url.startsWith('data:') ? p.url : '',
      size: p.size,
      type: p.type,
      uploadedAt: p.uploadedAt,
      storageMode: p.storageMode || 'firestore',
    })),
  };
}

/**
 * Convierte un Data URL Base64 en un Blob URL seguro para descarga o visualización en navegadores.
 */
export function dataUrlToBlobUrl(dataUrl: string): string {
  if (!dataUrl.startsWith('data:')) return dataUrl;
  const [header, base64Data] = dataUrl.split(',');
  if (!base64Data) return dataUrl;
  const mimeMatch = header.match(/data:([^;]+);/);
  const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
  const binary = atob(base64Data);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mime });
  return URL.createObjectURL(blob);
}

/**
 * Descarga un archivo PDF o imagen a partir de su URL o Data URL Base64.
 */
export function triggerAttachmentDownload(url: string, fileName: string): void {
  const isData = url.startsWith('data:');
  const href = isData ? dataUrlToBlobUrl(url) : url;
  const link = document.createElement('a');
  link.href = href;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  if (isData) {
    setTimeout(() => URL.revokeObjectURL(href), 15000);
  }
}
