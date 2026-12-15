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
import { isCloudinaryConfigured, uploadImageToCloudinary } from './cloudinary';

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

function canvasToMimeBlob(
  canvas: HTMLCanvasElement,
  mime: string,
  quality?: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('No se pudo procesar la imagen en el navegador.'));
      },
      mime,
      quality
    );
  });
}

async function compressGraphicToDataUrl(
  file: File,
  maxWidth: number,
  maxHeight: number,
  maxBytes: number,
  fallbackName: string
): Promise<{ dataUrl: string; fileName: string; size: number; type: string }> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Por favor seleccione un archivo de imagen válido (PNG o JPG).');
  }

  const img = await loadImageElement(file);
  const origW = img.naturalWidth || img.width || 1;
  const origH = img.naturalHeight || img.height || 1;
  const scale = Math.min(1, maxWidth / origW, maxHeight / origH);
  let w = Math.max(1, Math.round(origW * scale));
  let h = Math.max(1, Math.round(origH * scale));

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('El navegador no soporta procesamiento de imágenes en Canvas.');
  }

  const preferPng = file.type === 'image/png' || file.type === 'image/webp';
  const draw = (targetW: number, targetH: number, opaqueBg: boolean) => {
    canvas.width = Math.max(1, targetW);
    canvas.height = Math.max(1, targetH);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (opaqueBg) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  };

  let blob: Blob;
  let finalMime = preferPng ? 'image/png' : 'image/jpeg';

  if (preferPng) {
    draw(w, h, false);
    blob = await canvasToMimeBlob(canvas, 'image/png');
    const shrinkSteps = [0.8, 0.65, 0.5];
    for (const factor of shrinkSteps) {
      if (blob.size <= maxBytes) break;
      draw(Math.round(w * factor), Math.round(h * factor), false);
      blob = await canvasToMimeBlob(canvas, 'image/png');
    }
    if (blob.size > maxBytes) {
      finalMime = 'image/jpeg';
      draw(w, h, true);
      blob = await canvasToMimeBlob(canvas, 'image/jpeg', 0.82);
    }
  } else {
    draw(w, h, true);
    blob = await canvasToMimeBlob(canvas, 'image/jpeg', 0.86);
  }

  if (finalMime === 'image/jpeg' && blob.size > maxBytes) {
    for (const q of [0.75, 0.65, 0.55, 0.45]) {
      if (blob.size <= maxBytes) break;
      blob = await canvasToMimeBlob(canvas, 'image/jpeg', q);
    }
    if (blob.size > maxBytes) {
      w = Math.round(w * 0.7);
      h = Math.round(h * 0.7);
      draw(w, h, true);
      blob = await canvasToMimeBlob(canvas, 'image/jpeg', 0.6);
    }
  }

  const dataUrl = await blobToDataUrl(blob);
  const ext = finalMime === 'image/png' ? 'png' : 'jpg';
  const baseName = file.name.replace(/\.[^.]+$/, '') || fallbackName;
  return {
    dataUrl,
    fileName: `${sanitizeFileName(baseName)}.${ext}`,
    size: blob.size,
    type: finalMime,
  };
}

/**
 * Optimiza el logo del encabezado del acta (PNG con transparencia o JPG, < 180 KB)
 * para almacenarlo directamente en Cloud Firestore.
 */
export async function compressLogoToDataUrl(file: File) {
  return compressGraphicToDataUrl(file, 480, 180, 180 * 1024, 'logo_acta');
}

/**
 * Optimiza una imagen de firma subida (PNG con transparencia o JPG, < 90 KB).
 */
export async function compressSignatureImageToDataUrl(file: File) {
  return compressGraphicToDataUrl(file, 520, 200, 90 * 1024, 'firma_usuario');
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
 * Sube una firma en Data URL Base64 a Cloudinary si está configurado; de lo contrario conserva el Data URL.
 */
export async function uploadSignatureDataUrlIfConfigured(
  dataUrl: string,
  fileName = 'firma_digital.png'
): Promise<string> {
  const clean = (dataUrl || '').trim();
  if (!clean || !clean.startsWith('data:image/')) return clean;
  if (!isCloudinaryConfigured()) return clean;
  const uploaded = await uploadImageToCloudinary(clean, { fileName });
  return uploaded.secureUrl;
}

/**
 * Sube un logo optimizado a Cloudinary si está configurado; de lo contrario devuelve su Data URL.
 */
export async function uploadLogoDataUrlIfConfigured(
  dataUrl: string,
  fileName = 'logo_corporativo.png'
): Promise<{ url: string; storageMode: 'cloudinary' | 'firestore' }> {
  const clean = (dataUrl || '').trim();
  if (!clean || !clean.startsWith('data:image/') || !isCloudinaryConfigured()) {
    return { url: clean, storageMode: 'firestore' };
  }
  const uploaded = await uploadImageToCloudinary(clean, { fileName });
  return { url: uploaded.secureUrl, storageMode: 'cloudinary' };
}

/**
 * Guarda un adjunto:
 * - Si kind === 'foto' y Cloudinary está configurado, comprime y sube la foto a Cloudinary devolviendo su secure_url para guardarla en el documento del acta en Firestore.
 * - Si no está configurado Cloudinary o kind === 'pdf', guarda en la subcolección actas_devolucion/{actaId}/adjuntos/{adjuntoId} en Cloud Firestore.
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
  storageMode: 'cloudinary' | 'firestore';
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

    if (isCloudinaryConfigured()) {
      const cloudRes = await uploadImageToCloudinary(dataUrl, { fileName: name });
      return {
        id: adjuntoId,
        name,
        url: cloudRes.secureUrl,
        size: cloudRes.bytes || size,
        type,
        uploadedAt,
        storageMode: 'cloudinary',
      };
    }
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
    fotos: fotos.map((f) => {
      const hasRemoteUrl = Boolean(f.url && !f.url.startsWith('data:'));
      return {
        id: f.id,
        name: f.name,
        url: hasRemoteUrl ? f.url : '',
        size: f.size,
        type: f.type,
        uploadedAt: f.uploadedAt,
        storageMode:
          f.storageMode || (hasRemoteUrl ? 'cloudinary' : 'firestore'),
      };
    }),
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
 * Decodifica un Data URL Base64 a Uint8Array tolerando saltos de línea o espacios.
 */
export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const commaIdx = dataUrl.indexOf(',');
  const rawBase64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const cleanBase64 = rawBase64.replace(/\s+/g, '');
  const binary = atob(cleanBase64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Convierte un Data URL Base64 en un Blob URL seguro para descarga o visualización en navegadores.
 * Permite indicar `overrideMime` (ej. 'application/pdf') cuando el archivo fue cargado sin tipo MIME.
 */
export function dataUrlToBlobUrl(dataUrl: string, overrideMime?: string): string {
  if (!dataUrl.startsWith('data:')) return dataUrl;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return dataUrl;
  const header = dataUrl.slice(0, commaIdx);
  const base64Data = dataUrl.slice(commaIdx + 1);
  if (!base64Data) return dataUrl;

  const mimeMatch = header.match(/data:([^;]+);/i);
  const detectedMime = mimeMatch ? mimeMatch[1].trim().toLowerCase() : '';
  const mime =
    overrideMime ||
    (detectedMime && detectedMime !== 'application/octet-stream'
      ? detectedMime
      : 'application/octet-stream');

  const bytes = dataUrlToBytes(dataUrl);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mime });
  return URL.createObjectURL(blob);
}

/**
 * Descarga un archivo PDF o imagen a partir de su URL o Data URL Base64.
 */
export function triggerAttachmentDownload(url: string, fileName: string): void {
  const isData = url.startsWith('data:');
  const isPdf = fileName.toLowerCase().endsWith('.pdf');
  const href = isData
    ? dataUrlToBlobUrl(url, isPdf ? 'application/pdf' : undefined)
    : url;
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
