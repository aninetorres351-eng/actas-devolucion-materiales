import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkCheck,
  Check,
  Eraser,
  ImageUp,
  List,
  Loader2,
  PenLine,
  PenTool,
  RotateCcw,
  Type,
  UserPlus,
  X,
} from 'lucide-react';
import {
  type AlmacenSignerOption,
  type DefaultSignature,
  type FirmanteRecord,
  formatDateTimeAmPm,
  hasSignatureData,
  normalizeSignerNameKey,
  type SignatureData,
  type SignerArea,
} from '../types/acta';
import {
  compressSignatureImageToDataUrl,
  uploadSignatureDataUrlIfConfigured,
} from '../lib/attachmentHelpers';

interface MergedSignerOption {
  nombreKey: string;
  nombre: string;
  cargo: string;
  record?: FirmanteRecord;
}

interface SignaturePadProps {
  title: string;
  area: SignerArea;
  value: SignatureData;
  onChange: (next: SignatureData) => void;
  readOnly?: boolean;
  signerOptions?: AlmacenSignerOption[];
  firmantesDirectory?: FirmanteRecord[];
  required?: boolean;
  canSaveDefault?: boolean;
  savingDefault?: boolean;
  onLookupSignerByName?: (nombre: string, area: SignerArea) => Promise<FirmanteRecord | null>;
  onSaveSignerDefault?: (payload: {
    nombre: string;
    cargo: string;
    area: SignerArea;
    sig: DefaultSignature;
  }) => Promise<void> | void;
  onClear?: () => void;
  onNotify?: (type: 'success' | 'error' | 'info', message: string) => void;
  enableTopaz?: boolean;
}

const CUSTOM_SIGNER_OPTION = '__CUSTOM_SIGNER__';

const TOPAZ_SIGN_CONFIG = {
  metadata: { version: 1.0, command: 'SignatureCapture' },
  firstName: '',
  lastName: '',
  eMail: '',
  location: '',
  imageFormat: 1,
  imageX: 500,
  imageY: 150,
  imageTransparency: false,
  imageScaling: false,
  maxUpScalePercent: 0.0,
  rawDataFormat: 'ENC',
  minSigPoints: 25,
};


const TOPAZ_TIMEOUT_MS = 60000;
const TOPAZ_DETECT_INTERVAL_MS = 500;
const TOPAZ_DETECT_TIMEOUT_MS = 4000;
const TOPAZ_NOT_DETECTED_MESSAGE =
  'No se detectó el pad Topaz o falta activar la extensión SigPlusExtLite en este navegador. Puedes firmar manualmente en el recuadro.';

function isTopazExtensionDetected(): boolean {
  if (typeof document === 'undefined') return false;
  const htmlEl = document.documentElement;
  if (htmlEl) {
    if (
      htmlEl.getAttribute('SigPlusExtLiteExtension-installed') !== null ||
      htmlEl.getAttribute('sigplusextliteextension-installed') !== null
    ) {
      return true;
    }
    for (let i = 0; i < htmlEl.attributes.length; i++) {
      const name = htmlEl.attributes[i]?.name?.toLowerCase() || '';
      if (name.includes('sigplusextlite') || name.includes('topaz')) {
        return true;
      }
    }
  }
  if (document.querySelector('SigPlusExtLite, [sigplusextliteextension-installed]')) {
    return true;
  }
  return false;
}

interface TopazSignResponsePayload {
  isSigned?: boolean;
  imgData?: string;
  imageData?: string;
  rawData?: string;
  errorMsg?: string;
}

function parseTopazBoolean(val: unknown): boolean | undefined {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0;
  if (typeof val === 'string') {
    const lower = val.trim().toLowerCase();
    if (lower === 'true' || lower === '1') return true;
    if (lower === 'false' || lower === '0' || lower === '') return false;
  }
  return undefined;
}

function extractTopazErrorMsg(rec: Record<string, unknown>): string {
  const candidates = [rec.errorMsg, rec.ErrorMsg, rec.errorMessage, rec.ErrorMessage, rec.error];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) {
      return c.trim();
    }
  }
  return '';
}

function isTopazCancelError(msg: string): boolean {
  return /cancel|abort|closed?\s*by\s*user|dismiss/i.test(msg);
}

function isLikelyBase64Image(val: string): boolean {
  const clean = val.trim();
  if (!clean) return false;
  if (/^data:image\//i.test(clean)) return true;
  const compact = clean.replace(/\s+/g, '');
  return (
    compact.startsWith('iVBOR') ||
    compact.startsWith('/9j/') ||
    compact.startsWith('R0lG') ||
    compact.startsWith('UklG') ||
    compact.startsWith('Qk')
  );
}

function toPngDataUrl(raw: string): string {
  const trimmed = raw.trim();
  if (/^data:image/i.test(trimmed)) return trimmed;
  const cleaned = trimmed
    .replace(/^data:[^;]+;base64,/i, '')
    .replace(/\s+/g, '');
  return `data:image/png;base64,${cleaned}`;
}
function renderTopazSigStringToDataUrl(sigHex: string): string {
  try {
    const clean = sigHex.replace(/[^0-9A-Fa-f]/g, '');
    if (clean.length < 16) return '';

    const bytes = new Uint8Array(clean.length / 2);
    for (let i = 0; i < clean.length; i += 2) {
      bytes[i / 2] = parseInt(clean.substring(i, i + 2), 16);
    }

    const strokes: Array<Array<{ x: number; y: number }>> = [];
    let pos = 0;

       if (bytes[0] === 0x02) {
      while (pos + 8 <= bytes.length) {
        if (bytes[pos] !== 0x02) {
          pos += 1;
          continue;
        }
        const count = bytes[pos + 2] | (bytes[pos + 3] << 8);
        const x0 = bytes[pos + 4] | (bytes[pos + 5] << 8);
        const y0 = bytes[pos + 6] | (bytes[pos + 7] << 8);

        if (count === 0 || count > 2000 || x0 > 10000 || y0 > 10000 || pos + 8 + (count - 1) * 2 > bytes.length) {
          pos += 1;
          continue;
        }

        pos += 8;
        let x = x0;
        let y = y0;
        const pts: Array<{ x: number; y: number }> = [{ x, y }];
        for (let i = 1; i < count; i++) {
          const dx = (bytes[pos] << 24) >> 24;
          const dy = (bytes[pos + 1] << 24) >> 24;
          pos += 2;
          x += dx;
          y += dy;
          pts.push({ x, y });
        }
        strokes.push(pts);
      }
    }
    
     else if (bytes[0] === 0x01 && bytes.length > 10) {
      pos = 8;
      while (pos + 4 <= bytes.length) {
        const count = bytes[pos] | (bytes[pos + 1] << 8);
        pos += 2;
        if (count === 0 || count > 5000 || pos + count * 4 > bytes.length) break;
        const pts: Array<{ x: number; y: number }> = [];
        for (let i = 0; i < count; i++) {
          const x = bytes[pos] | (bytes[pos + 1] << 8);
          const y = bytes[pos + 2] | (bytes[pos + 3] << 8);
          pos += 4;
          pts.push({ x, y });
        }
        if (pts.length > 0) strokes.push(pts);
      }
    }

    if (strokes.length === 0) return '';

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const s of strokes) {
      for (const p of s) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
    }

    const w = Math.max(1, maxX - minX);
    const h = Math.max(1, maxY - minY);
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 200;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    const pad = 14;
    const scale = Math.min((canvas.width - pad * 2) / w, (canvas.height - pad * 2) / h);
    const offsetX = (canvas.width - w * scale) / 2;
    const offsetY = (canvas.height - h * scale) / 2;

    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const s of strokes) {
      ctx.beginPath();
      s.forEach((p, idx) => {
        const cx = offsetX + (p.x - minX) * scale;
        const cy = offsetY + (p.y - minY) * scale;
        if (idx === 0) ctx.moveTo(cx, cy);
        else ctx.lineTo(cx, cy);
      });
      ctx.stroke();
    }

    return canvas.toDataURL('image/png');
  } catch {
    return '';
  }
}


function extractTopazPayload(raw: unknown): TopazSignResponsePayload | null {
  if (!raw) return null;
  let obj: unknown = raw;
  if (typeof obj === 'string') {
    const trimmed = obj.trim();
    if (!trimmed) return null;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      if (isLikelyBase64Image(trimmed)) {
        return { isSigned: true, imgData: trimmed };
      }
      return null;
    }
  }
  if (typeof obj !== 'object' || obj === null) return null;

  const rec = obj as Record<string, unknown>;
  const parsedSigned = parseTopazBoolean(rec.isSigned);
  const errorMsg = extractTopazErrorMsg(rec);
  const rawDataVal =
    (typeof rec.rawData === 'string' && rec.rawData.trim()) ||
    (typeof rec.RawData === 'string' && rec.RawData.trim()) ||
    '';
  const imageDataVal =
    (typeof rec.imageData === 'string' && rec.imageData.trim()) ||
    (typeof rec.ImageData === 'string' && rec.ImageData.trim()) ||
    '';
  const imgDataVal =
    (typeof rec.imgData === 'string' && rec.imgData.trim()) ||
    (typeof rec.ImgData === 'string' && rec.ImgData.trim()) ||
    (typeof rec.sigImage === 'string' && rec.sigImage.trim()) ||
    '';

  const preferredImg = imageDataVal || imgDataVal;
  if (preferredImg) {
    return {
      isSigned: parsedSigned !== undefined ? parsedSigned : true,
      imgData: preferredImg,
      imageData: imageDataVal || undefined,
      rawData: rawDataVal || undefined,
      errorMsg: errorMsg || undefined,
    };
  }

  // Si rawData contiene una imagen base64 explícita, usarla directamente
  if (rawDataVal && isLikelyBase64Image(rawDataVal)) {
    return {
      isSigned: parsedSigned !== undefined ? parsedSigned : true,
      imgData: rawDataVal,
      rawData: rawDataVal,
      errorMsg: errorMsg || undefined,
    };
  }

  // Si no hay encabezado de imagen explícito, intentar renderizar sigString vectorial
  if (typeof rec.sigString === 'string' && rec.sigString.trim().length > 20) {
    const rendered = renderTopazSigStringToDataUrl(rec.sigString.trim());
    if (rendered) {
      return {
        isSigned: parsedSigned !== undefined ? parsedSigned : true,
        imgData: rendered,
        rawData: rawDataVal || undefined,
        errorMsg: errorMsg || undefined,
      };
    }
  }

  // Aceptar rawData en base64 aunque no traiga el prefijo data:image/png;base64,
  if (rawDataVal) {
    return {
      isSigned: parsedSigned !== undefined ? parsedSigned : true,
      imgData: rawDataVal,
      rawData: rawDataVal,
      errorMsg: errorMsg || undefined,
    };
  }

  for (const [key, val] of Object.entries(rec)) {
    if (key === 'rawData' || key === 'RawData' || key === 'sigString') continue;
    if (typeof val === 'string' && isLikelyBase64Image(val)) {
      return {
        isSigned: parsedSigned !== undefined ? parsedSigned : true,
        imgData: val.trim(),
        errorMsg: errorMsg || undefined,
      };
    }
    if (typeof val === 'object' && val !== null) {
      const nested = extractTopazPayload(val);
      if (nested?.imgData || nested?.imageData || nested?.rawData) {
        return {
          ...nested,
          isSigned: parsedSigned !== undefined ? parsedSigned : nested.isSigned,
          errorMsg: errorMsg || nested.errorMsg,
        };
      }
    }
  }

  if (parsedSigned !== undefined || errorMsg) {
    return {
      isSigned: parsedSigned,
      imgData: '',
      errorMsg: errorMsg || undefined,
    };
  }
  return null;
}

interface ParsedTopazEvent {
  rawResponse: unknown;
  payload: TopazSignResponsePayload | null;
}

function tryParseJsonString(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  const trimmed = raw.trim();
  if (!trimmed) return raw;
  try {
    return JSON.parse(trimmed);
  } catch {
    return trimmed;
  }
}

function parseTopazResponseEvent(event: Event): ParsedTopazEvent {
  const detailRaw = (event as CustomEvent<unknown>).detail;
  const detailParsed = tryParseJsonString(detailRaw);
  const fromDetail = extractTopazPayload(detailParsed);
  if (fromDetail?.imageData || fromDetail?.rawData || fromDetail?.imgData) {
    return { rawResponse: detailParsed, payload: fromDetail };
  }

  let fallbackResult: ParsedTopazEvent = {
    rawResponse: detailParsed ?? null,
    payload: fromDetail,
  };

  const candidateElements: (Element | null)[] = [
    event.target as Element | null,
    document.querySelector('MyExtensionDataElement'),
    document.documentElement,
    document.querySelector('SigPlusExtLite'),
  ];

  for (const el of candidateElements) {
    if (!el) continue;
    if (el.attributes) {
      for (let i = 0; i < el.attributes.length; i++) {
        const attr = el.attributes[i];
        if (!attr?.value || attr.name === 'messageattribute') continue;
        const parsedRaw = tryParseJsonString(attr.value);
        const parsed = extractTopazPayload(parsedRaw);
        if (!parsed) continue;
        if (parsed.imageData || parsed.rawData || parsed.imgData) {
          return { rawResponse: parsedRaw, payload: parsed };
        }
        if (!fallbackResult.payload) {
          fallbackResult = { rawResponse: parsedRaw, payload: parsed };
        }
      }
    }
    if (el.textContent && el.textContent.trim().length > 100) {
      const parsedRaw = tryParseJsonString(el.textContent);
      const fromText = extractTopazPayload(parsedRaw);
      if (fromText) {
        if (fromText.imageData || fromText.rawData || fromText.imgData) {
          return { rawResponse: parsedRaw, payload: fromText };
        }
        if (!fallbackResult.payload) {
          fallbackResult = { rawResponse: parsedRaw, payload: fromText };
        }
      }
    }
  }

  return fallbackResult;
}


export function SignatureBlock({
  title,

  area,
  value,
  onChange,
  readOnly = false,
  signerOptions,
  firmantesDirectory = [],
  required = false,
  canSaveDefault = false,
  savingDefault = false,
  onLookupSignerByName,
  onSaveSignerDefault,
  onClear,
  onNotify,
  enableTopaz = area === 'LOGISTICA',
}: SignaturePadProps) {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [customNameMode, setCustomNameMode] = useState(false);
  const [lookingUpSigner, setLookingUpSigner] = useState(false);
  const [capturingTopaz, setCapturingTopaz] = useState(false);
  const [topazNotice, setTopazNotice] = useState<string | null>(null);

  const latestValueRef = useRef(value);
  latestValueRef.current = value;
  const activeLookupTokenRef = useRef(0);
  const topazCleanupRef = useRef<(() => void) | null>(null);
  const topazConfirmedRef = useRef(false);
  const topazDetectCleanupRef = useRef<(() => void) | null>(null);

  const hasSignature = hasSignatureData(value);

  useEffect(() => {
    return () => {
      topazCleanupRef.current?.();
      topazCleanupRef.current = null;
      topazDetectCleanupRef.current?.();
      topazDetectCleanupRef.current = null;
    };
  }, []);

  // Verificación silenciosa de SigPlusExtLite cada 500 ms durante los primeros 4 s
  useEffect(() => {
    if (readOnly || !enableTopaz || topazConfirmedRef.current) return;

    let stopped = false;
    let intervalId: number | null = null;
    let timeoutId: number | null = null;
    let observer: MutationObserver | null = null;

    const stopPolling = () => {
      if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
        timeoutId = null;
      }
    };

    const stopAll = () => {
      stopped = true;
      stopPolling();
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      if (topazDetectCleanupRef.current === stopAll) {
        topazDetectCleanupRef.current = null;
      }
    };

    const markDetected = () => {
      if (stopped) return;
      topazConfirmedRef.current = true;
      setTopazNotice(null);
      stopAll();
    };

    if (isTopazExtensionDetected()) {
      markDetected();
      return;
    }

    // Observar cambios en atributos del <html> por si la extensión se inicializa más tarde
    if (typeof MutationObserver !== 'undefined' && document.documentElement) {
      observer = new MutationObserver(() => {
        if (isTopazExtensionDetected()) {
          markDetected();
        }
      });
      observer.observe(document.documentElement, {
        attributes: true,
        childList: false,
        subtree: false,
      });
    }

    const startedAt = Date.now();
    intervalId = window.setInterval(() => {
      if (stopped) return;
      if (topazConfirmedRef.current || isTopazExtensionDetected()) {
        markDetected();
        return;
      }
      if (Date.now() - startedAt >= TOPAZ_DETECT_TIMEOUT_MS) {
        stopPolling();
        if (!topazConfirmedRef.current) {
          setTopazNotice((prev) => prev || TOPAZ_NOT_DETECTED_MESSAGE);
        }
      }
    }, TOPAZ_DETECT_INTERVAL_MS);

    timeoutId = window.setTimeout(() => {
      if (stopped) return;
      stopPolling();
      if (topazConfirmedRef.current || isTopazExtensionDetected()) {
        markDetected();
      } else {
        setTopazNotice((prev) => prev || TOPAZ_NOT_DETECTED_MESSAGE);
      }
    }, TOPAZ_DETECT_TIMEOUT_MS);

    topazDetectCleanupRef.current = stopAll;
    return () => {
      stopAll();
    };
  }, [readOnly, enableTopaz]);

  // Combinar opciones base (si existen) con firmantes guardados en Firestore y Cloud SQL
  const mergedOptions = useMemo<MergedSignerOption[]>(() => {
    const byKey = new Map<string, MergedSignerOption>();

    for (const opt of signerOptions || []) {
      const key = normalizeSignerNameKey(opt.nombre);
      if (!key) continue;
      byKey.set(key, {
        nombreKey: key,
        nombre: opt.nombre.trim(),
        cargo: opt.cargo.trim(),
      });
    }

    for (const rec of firmantesDirectory) {
      if (rec.area !== area) continue;
      const key = normalizeSignerNameKey(rec.nombreKey || rec.nombre);
      if (!key) continue;
      const prev = byKey.get(key);
      byKey.set(key, {
        nombreKey: key,
        nombre: rec.nombre.trim() || prev?.nombre || key,
        cargo: rec.cargo.trim() || prev?.cargo || '',
        record: rec,
      });
    }

    for (const rec of firmantesDirectory) {
      const key = normalizeSignerNameKey(rec.nombreKey || rec.nombre);
      if (!key || byKey.has(key)) continue;
      byKey.set(key, {
        nombreKey: key,
        nombre: rec.nombre.trim() || key,
        cargo: rec.cargo.trim() || '',
        record: rec,
      });
    }

    return Array.from(byKey.values());
  }, [area, firmantesDirectory, signerOptions]);

  const currentNameKey = normalizeSignerNameKey(value.nombre);
  const matchedOption = useMemo(
    () => mergedOptions.find((opt) => opt.nombreKey === currentNameKey),
    [currentNameKey, mergedOptions]
  );

  const matchedAnyRecord = useMemo(() => {
    if (!currentNameKey) return undefined;
    return (
      matchedOption?.record ||
      firmantesDirectory.find(
        (rec) => normalizeSignerNameKey(rec.nombreKey || rec.nombre) === currentNameKey
      )
    );
  }, [currentNameKey, firmantesDirectory, matchedOption]);

  const selectedHasSavedSignature = hasSignatureData(matchedAnyRecord);

  // Si el usuario sale de modo personalizado al coincidir con la lista guardada
  useEffect(() => {
    if (matchedOption && customNameMode) {
      setCustomNameMode(false);
    }
  }, [matchedOption, customNameMode]);

  const handleClearSignature = (e: React.MouseEvent) => {
    e.stopPropagation();
    topazCleanupRef.current?.();
    topazCleanupRef.current = null;
    setCapturingTopaz(false);
    setTopazNotice(null);
    onClear?.();
    onChange({
      ...value,
      firmaImagen: '',
      firmaTexto: '',
    });
  };

  const handleTopazSign = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (readOnly || capturingTopaz) return;

    topazDetectCleanupRef.current?.();
    topazDetectCleanupRef.current = null;
    topazCleanupRef.current?.();
    topazCleanupRef.current = null;
    setTopazNotice(null);
    setCapturingTopaz(true);

    let finished = false;
    let timeoutId: number | null = null;
    let dataEl: HTMLElement | null = null;

    const cleanup = () => {
      document.removeEventListener('SignResponse', handleSignResponse, false);
      if (dataEl) {
        dataEl.removeEventListener('SignResponse', handleSignResponse, false);
      }

      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
        timeoutId = null;
      }
      if (dataEl && dataEl.parentNode) {
        dataEl.parentNode.removeChild(dataEl);
        dataEl = null;
      }
      if (topazCleanupRef.current === cleanup) {
        topazCleanupRef.current = null;
      }
    };

    const failTopaz = (message = TOPAZ_NOT_DETECTED_MESSAGE) => {
      if (finished) return;
      finished = true;
      cleanup();
      setCapturingTopaz(false);
      setTopazNotice(message);
      onNotify?.('info', message);
    };

    const cancelTopazQuietly = () => {
      if (finished) return;
      finished = true;
      cleanup();
      setCapturingTopaz(false);
      setTopazNotice(null);
    };

    const handleSignResponse = (respEvent: Event) => {
      if (finished) return;

      const detailRaw = (respEvent as CustomEvent<unknown>).detail;
      const targetEl = respEvent.target as Element | null;
      const attrRaw =
        targetEl?.getAttribute?.('msgAttribute') ||
        dataEl?.getAttribute?.('msgAttribute') ||
        document.querySelector('MyExtensionDataElement')?.getAttribute?.('msgAttribute') ||
        null;

      const rawSource = detailRaw !== undefined && detailRaw !== null ? detailRaw : attrRaw;
      let response: Record<string, unknown> | null = null;
      if (typeof rawSource === 'string') {
        try {
          const parsed = JSON.parse(rawSource) as unknown;
          if (parsed && typeof parsed === 'object') {
            response = parsed as Record<string, unknown>;
          }
        } catch {
          response = null;
        }
      } else if (rawSource && typeof rawSource === 'object') {
        response = rawSource as Record<string, unknown>;
      }

      if (!response) {
        const fallback = parseTopazResponseEvent(respEvent);
        if (fallback.rawResponse && typeof fallback.rawResponse === 'object') {
          response = fallback.rawResponse as Record<string, unknown>;
        } else if (fallback.payload) {
          response = fallback.payload as unknown as Record<string, unknown>;
        }
      }

      console.log('Respuesta Topaz:', response);

      const isSigned =
        response?.isSigned === true ||
        String(response?.isSigned ?? '').trim().toLowerCase() === 'true';
      const rawImageData =
        typeof response?.imageData === 'string' && response.imageData.trim()
          ? response.imageData.trim()
          : '';
      const rawImgDataFallback =
        typeof response?.imgData === 'string' && response.imgData.trim()
          ? response.imgData.trim()
          : '';
      const rawImage = rawImageData || rawImgDataFallback;

      if (isSigned && rawImage) {
        finished = true;
        topazConfirmedRef.current = true;
        cleanup();
        setCapturingTopaz(false);
        setTopazNotice(null);

        const dataUrl = /^data:image/i.test(rawImage)
          ? rawImage
          : `data:image/png;base64,${rawImage.replace(/\s+/g, '')}`;

        onChange({
          ...latestValueRef.current,
          firmaTipo: 'draw',
          firmaImagen: dataUrl,
          firmaTexto: '',
          fecha: formatDateTimeAmPm(),
        });
        onNotify?.('success', `Firma capturada con Topaz para ${title}.`);
        return;
      }

      const errorMsg = response ? extractTopazErrorMsg(response) : '';
      if (!isSigned && errorMsg && !isTopazCancelError(errorMsg)) {
        failTopaz(TOPAZ_NOT_DETECTED_MESSAGE);
        return;
      }

      // La extensión respondió (p. ej. usuario canceló): marcar como detectada y ocultar advertencia
      topazConfirmedRef.current = true;
      cancelTopazQuietly();
    };

    topazCleanupRef.current = cleanup;
    document.addEventListener('SignResponse', handleSignResponse, false);

    timeoutId = window.setTimeout(() => {
      failTopaz();
    }, TOPAZ_TIMEOUT_MS);

    try {
      const jsonMessage = JSON.stringify(TOPAZ_SIGN_CONFIG);
      dataEl = document.createElement('MyExtensionDataElement');
      dataEl.setAttribute('messageAttribute', jsonMessage);
      document.documentElement.appendChild(dataEl);
      dataEl.addEventListener('SignResponse', handleSignResponse, false);

      const signStartEvt = new CustomEvent('SignStartEvent', {
        bubbles: true,
        cancelable: false,
        detail: TOPAZ_SIGN_CONFIG,
      });
      dataEl.dispatchEvent(signStartEvt);
    } catch {
      failTopaz();

    }
  };

  const applyRecordToSignature = (
    baseValue: SignatureData,
    record: FirmanteRecord | null | undefined,
    fallbackCargo: string
  ): SignatureData => {
    if (record && hasSignatureData(record)) {
      return {
        ...baseValue,
        nombre: record.nombre.trim() || baseValue.nombre,
        cargo: record.cargo.trim() || fallbackCargo || baseValue.cargo,
        firmaTipo: record.firmaTipo === 'text' ? 'text' : 'draw',
        firmaImagen: record.firmaTipo === 'draw' ? record.firmaImagen : '',
        firmaTexto: record.firmaTipo === 'text' ? record.firmaTexto : '',
        fecha: formatDateTimeAmPm(),
      };
    }

    return {
      ...baseValue,
      cargo: record?.cargo?.trim() || fallbackCargo,
      firmaTipo: 'draw',
      firmaImagen: '',
      firmaTexto: '',
    };
  };

  const handleSelectSignerName = async (nextName: string) => {
    if (nextName === CUSTOM_SIGNER_OPTION) {
      setCustomNameMode(true);
      return;
    }

    setCustomNameMode(false);

    if (!nextName) {
      activeLookupTokenRef.current += 1;
      setLookingUpSigner(false);
      onChange({
        ...value,
        nombre: '',
        cargo: '',
        firmaImagen: '',
        firmaTexto: '',
      });
      return;
    }

    const nextKey = normalizeSignerNameKey(nextName);
    const localOption = mergedOptions.find((opt) => opt.nombreKey === nextKey);
    const localRecord =
      localOption?.record ||
      firmantesDirectory.find(
        (rec) => normalizeSignerNameKey(rec.nombreKey || rec.nombre) === nextKey
      );

    const immediateValue = applyRecordToSignature(
      {
        ...value,
        nombre: localOption?.nombre || nextName,
      },
      localRecord,
      localOption?.cargo || ''
    );
    latestValueRef.current = immediateValue;
    onChange(immediateValue);

    if (!onLookupSignerByName) return;

    const token = ++activeLookupTokenRef.current;
    setLookingUpSigner(true);
    try {
      const remoteRecord = await onLookupSignerByName(localOption?.nombre || nextName, area);
      if (activeLookupTokenRef.current !== token) return;
      if (normalizeSignerNameKey(latestValueRef.current.nombre) !== nextKey) return;

      if (remoteRecord) {
        const hydrated = applyRecordToSignature(
          latestValueRef.current,
          remoteRecord,
          localOption?.cargo || latestValueRef.current.cargo
        );
        latestValueRef.current = hydrated;
        onChange(hydrated);
      }
    } finally {
      if (activeLookupTokenRef.current === token) {
        setLookingUpSigner(false);
      }
    }
  };

  const handleApplySavedSignature = () => {
    if (!matchedAnyRecord || !hasSignatureData(matchedAnyRecord)) return;
    onChange({
      ...value,
      nombre: matchedAnyRecord.nombre.trim() || value.nombre,
      cargo: matchedAnyRecord.cargo.trim() || value.cargo,
      firmaTipo: matchedAnyRecord.firmaTipo === 'text' ? 'text' : 'draw',
      firmaImagen: matchedAnyRecord.firmaTipo === 'draw' ? matchedAnyRecord.firmaImagen : '',
      firmaTexto: matchedAnyRecord.firmaTipo === 'text' ? matchedAnyRecord.firmaTexto : '',
      fecha: formatDateTimeAmPm(),
    });
  };

  const handleQuickSaveDefault = async () => {
    if (!onSaveSignerDefault || !hasSignature || savingDefault) return;
    if (!value.nombre.trim()) {
      onNotify?.(
        'error',
        `Selecciona o escribe el NOMBRE del firmante de ${title} antes de guardar su firma predeterminada.`
      );
      return;
    }
    await onSaveSignerDefault({
      nombre: value.nombre.trim(),
      cargo: value.cargo.trim(),
      area,
      sig: {
        firmaTipo: value.firmaTipo,
        firmaImagen: value.firmaTipo === 'draw' ? value.firmaImagen : '',
        firmaTexto: value.firmaTipo === 'text' ? value.firmaTexto.trim() : '',
      },
    });
  };

  const selectNameValue = matchedOption
    ? matchedOption.nombre
    : value.nombre.trim();
  const hasUnlistedName = Boolean(selectNameValue && !matchedOption);

  return (
    <div className="flex flex-col border-r border-[#003366]/25 last:border-r-0">
      {/* Encabezado de columna en azul marino corporativo */}
      <div className="bg-[#003366] text-white text-center font-bold text-[11px] tracking-wide py-1.5 px-2 uppercase flex items-center justify-center gap-1.5">
        <span>{title}</span>
        {required && !readOnly && !hasSignature && (
          <span className="text-[9px] font-semibold text-amber-200 normal-case">
            (Firma obligatoria)
          </span>
        )}
      </div>

      {/* Cuerpo del bloque de firma */}
      <div className="p-2.5 flex flex-col gap-2 text-[10px] text-[#002244] bg-white flex-1">
        {/* Fecha y Hora */}
        <div className="flex items-center gap-2">
          <span className="font-bold uppercase w-14 shrink-0">FECHA :</span>
          <input
            type="text"
            value={value.fecha}
            readOnly={readOnly}
            onChange={(e) => onChange({ ...value, fecha: e.target.value })}
            placeholder="DD/MM/AAAA HH:MM AM/PM"
            className="flex-1 border-b border-[#0066B3]/35 focus:border-[#003366] focus:outline-none py-0.5 text-[9.5px] font-mono tabular-nums text-[#002244] bg-transparent"
          />
        </div>

        {/* Área de Firma */}
        <div className="flex items-start gap-2">
          <span className="font-bold uppercase w-14 shrink-0 pt-2">FIRMA:</span>
          <div className="flex-1 flex flex-col gap-1">
            <div
              onClick={() => !readOnly && setIsModalOpen(true)}
              role={readOnly ? undefined : 'button'}
              tabIndex={readOnly ? undefined : 0}
              onKeyDown={(e) => {
                if (!readOnly && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  setIsModalOpen(true);
                }
              }}
              className={`relative h-14 w-full border border-dashed rounded flex items-center justify-center overflow-hidden transition-colors ${
                readOnly
                  ? 'border-transparent bg-transparent'
                  : required && !hasSignature
                    ? 'border-amber-500/80 bg-amber-50/50 hover:bg-amber-50 cursor-pointer print:border-transparent print:bg-transparent'
                    : 'border-[#0066B3]/40 bg-[#EBF3FA]/40 hover:bg-[#EBF3FA] cursor-pointer print:border-transparent print:bg-transparent'
              }`}
              title={readOnly ? undefined : 'Clic para dibujar, subir imagen o escribir firma'}
            >
              {value.firmaTipo === 'draw' && value.firmaImagen ? (
                <img
                  src={value.firmaImagen}
                  alt={`Firma ${title}`}
                  crossOrigin={value.firmaImagen.startsWith('http') ? 'anonymous' : undefined}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              ) : value.firmaTipo === 'text' && value.firmaTexto.trim() ? (
                <span className="font-serif italic text-base font-semibold text-[#003366] px-2 truncate">
                  {value.firmaTexto}
                </span>
              ) : lookingUpSigner ? (
                <span className="no-print text-[10px] font-medium text-[#0066B3] flex items-center gap-1">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  Buscando firma...
                </span>
              ) : (
                <span
                  className={`no-print text-[10px] font-medium flex items-center gap-1 ${
                    required ? 'text-amber-800' : 'text-[#0066B3]'
                  }`}
                >
                  <PenTool className="w-3 h-3" />
                  {required ? 'Dibujar o subir firma *' : 'Firmar aquí'}
                </span>
              )}

              {!readOnly && hasSignature && (
                <button
                  type="button"
                  onClick={handleClearSignature}
                  className="no-print absolute top-1 right-1 p-0.5 rounded bg-white/90 text-slate-600 hover:text-red-700 border border-slate-200 shadow-xs cursor-pointer"
                  title="Limpiar firma"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {!readOnly && enableTopaz && (
              <div className="no-print flex flex-col gap-1.5 pt-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={capturingTopaz}
                    onClick={handleTopazSign}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-semibold text-white bg-[#003366] hover:bg-[#004488] disabled:opacity-65 rounded shadow-xs transition-colors cursor-pointer"
                    title="Capturar firma usando pad Topaz (SigPlusExtLite)"
                  >
                    {capturingTopaz ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <PenLine className="w-3 h-3" />
                    )}
                    {capturingTopaz ? 'Esperando Topaz...' : 'Firmar con Topaz'}
                  </button>
                  <button
                    type="button"
                    onClick={handleClearSignature}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded transition-colors cursor-pointer"
                    title="Limpiar firma de LOGISTICA PPC"
                  >
                    <Eraser className="w-3 h-3" />
                    Limpiar
                  </button>
                </div>

                {capturingTopaz && (
                  <p className="text-[10px] leading-snug text-[#0066B3] bg-[#EBF3FA] border border-[#0066B3]/30 rounded px-2 py-1.5 flex items-center gap-1.5 font-medium">
                    <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                    <span>Esperando firma en el pad Topaz...</span>
                  </p>
                )}

                {!capturingTopaz && topazNotice && (
                  <p
                    role="alert"
                    className="text-[10px] leading-snug text-amber-900 bg-amber-50 border border-amber-300 rounded px-2 py-1.5"
                  >
                    {topazNotice}
                  </p>
                )}
              </div>
            )}

            {!readOnly && canSaveDefault && (
              <div className="no-print flex flex-wrap items-center justify-end gap-2 text-[9.5px]">
                {selectedHasSavedSignature && !hasSignature && (
                  <button
                    type="button"
                    onClick={handleApplySavedSignature}
                    className="inline-flex items-center gap-1 text-[#0066B3] hover:text-[#003366] font-semibold cursor-pointer"
                  >
                    <RotateCcw className="w-2.5 h-2.5" />
                    Cargar firma guardada
                  </button>
                )}
                {hasSignature && onSaveSignerDefault && (
                  <button
                    type="button"
                    disabled={savingDefault}
                    onClick={handleQuickSaveDefault}
                    className="inline-flex items-center gap-1 text-[#003366] hover:text-[#0066B3] font-semibold disabled:opacity-50 cursor-pointer"
                    title="Guardar esta firma en la base de datos vinculada al nombre y cargo seleccionados"
                  >
                    {savingDefault ? (
                      <Loader2 className="w-2.5 h-2.5 animate-spin" />
                    ) : (
                      <BookmarkCheck className="w-2.5 h-2.5 text-[#0066B3]" />
                    )}
                    {savingDefault ? 'Guardando...' : 'Guardar como predeterminada'}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Nombre (Desplegable conectado a la nube + opción de nuevo firmante) */}
        <div className="flex items-center gap-2">
          <span className="font-bold uppercase w-14 shrink-0">NOMBRE:</span>
          {customNameMode && !readOnly ? (
            <div className="flex-1 min-w-0 flex items-center gap-1">
              <input
                type="text"
                value={value.nombre}
                onChange={(e) => onChange({ ...value, nombre: e.target.value })}
                placeholder="Escribir nombre completo"
                className="flex-1 min-w-0 border-b border-[#0066B3]/50 focus:border-[#003366] focus:outline-none py-0.5 text-[10px] font-semibold uppercase text-[#002244] bg-transparent"
              />
              <button
                type="button"
                onClick={() => setCustomNameMode(false)}
                className="no-print inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[9px] font-semibold text-[#0066B3] hover:text-[#003366] bg-[#EBF3FA] rounded cursor-pointer shrink-0"
                title="Volver al desplegable de firmantes"
              >
                <List className="w-2.5 h-2.5" />
                Lista
              </button>
            </div>
          ) : (
            <div className="flex-1 min-w-0 flex items-center gap-1">
              <select
                disabled={readOnly}
                value={selectNameValue}
                onChange={(e) => void handleSelectSignerName(e.target.value)}
                aria-label={`Nombre firmante ${title}`}
                className="flex-1 min-w-0 border-b border-[#0066B3]/35 focus:border-[#003366] focus:outline-none py-0.5 text-[10px] font-semibold uppercase text-[#002244] bg-white/80 cursor-pointer disabled:opacity-85 disabled:cursor-default"
              >
                <option value="">-- Seleccionar firmante --</option>
                {hasUnlistedName && (
                  <option value={selectNameValue}>{selectNameValue}</option>
                )}
                {mergedOptions.map((opt) => (
                  <option key={opt.nombreKey} value={opt.nombre}>
                    {opt.nombre}
                  </option>
                ))}
                {!readOnly && (
                  <option value={CUSTOM_SIGNER_OPTION}>+ Nuevo firmante...</option>
                )}
              </select>
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => setCustomNameMode(true)}
                  className="no-print p-1 text-[#0066B3] hover:text-[#003366] hover:bg-[#EBF3FA] rounded cursor-pointer shrink-0"
                  title="Escribir un nuevo nombre de firmante"
                  aria-label={`Agregar nuevo firmante en ${title}`}
                >
                  <UserPlus className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Cargo */}
        <div className="flex items-center gap-2">
          <span className="font-bold uppercase w-14 shrink-0">CARGO:</span>
          <input
            type="text"
            value={value.cargo}
            readOnly={readOnly}
            onChange={(e) => onChange({ ...value, cargo: e.target.value })}
            placeholder="Cargo / Puesto (automático o manual)"
            className="flex-1 min-w-0 border-b border-[#0066B3]/35 focus:border-[#003366] focus:outline-none py-0.5 text-[10px] font-semibold uppercase text-[#002244] bg-transparent"
          />
        </div>
      </div>

      {isModalOpen && (
        <SignaturePadModal
          title={title}
          initialValue={value}
          canSaveDefault={canSaveDefault && Boolean(onSaveSignerDefault)}
          saveDefaultLabel={
            value.nombre.trim()
              ? `Guardar también como firma predeterminada de ${value.nombre.trim()} (se cargará automáticamente al seleccionar su nombre)`
              : 'Guardar también como firma predeterminada para el firmante seleccionado'
          }
          onClose={() => setIsModalOpen(false)}
          onSave={async (updated, saveAsDefault) => {
            const stamp = hasSignatureData(updated) ? formatDateTimeAmPm() : updated.fecha;
            const stamped: SignatureData = {
              ...updated,
              fecha: stamp,
            };
            setTopazNotice(null);
            onChange(stamped);
            setIsModalOpen(false);
            if (saveAsDefault && onSaveSignerDefault && hasSignatureData(stamped)) {
              if (!stamped.nombre.trim()) {
                onNotify?.(
                  'error',
                  `La firma se aplicó al acta, pero selecciona o escribe el NOMBRE en ${title} para guardarla como predeterminada.`
                );
                return;
              }
              await onSaveSignerDefault({
                nombre: stamped.nombre.trim(),
                cargo: stamped.cargo.trim(),
                area,
                sig: {
                  firmaTipo: stamped.firmaTipo,
                  firmaImagen: stamped.firmaTipo === 'draw' ? stamped.firmaImagen : '',
                  firmaTexto: stamped.firmaTipo === 'text' ? stamped.firmaTexto.trim() : '',
                },
              });
            }
          }}
        />
      )}
    </div>
  );
}

export interface SignaturePadModalProps {
  title: string;
  initialValue: Pick<SignatureData, 'fecha' | 'firmaTipo' | 'firmaImagen' | 'firmaTexto' | 'nombre' | 'cargo'>;
  canSaveDefault?: boolean;
  defaultCheckedSaveDefault?: boolean;
  saveDefaultLabel?: string;
  confirmLabel?: string;
  onClose: () => void;
  onSave: (val: SignatureData, saveAsDefault?: boolean) => void | Promise<void>;
}

export function SignaturePadModal({
  title,
  initialValue,
  canSaveDefault = false,
  defaultCheckedSaveDefault = false,
  saveDefaultLabel = 'Guardar también como mi firma predeterminada (se cargará automáticamente en nuevas actas)',
  confirmLabel = 'Guardar Firma',
  onClose,
  onSave,
}: SignaturePadModalProps) {
  const [mode, setMode] = useState<'draw' | 'upload' | 'text'>(
    initialValue.firmaTipo === 'text' ? 'text' : 'draw'
  );
  const [typedText, setTypedText] = useState(initialValue.firmaTexto || '');
  const [uploadedImg, setUploadedImg] = useState(initialValue.firmaImagen || '');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [savingModal, setSavingModal] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveAsDefault, setSaveAsDefault] = useState(defaultCheckedSaveDefault);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const hasDrawnRef = useRef(Boolean(initialValue.firmaImagen));

  useEffect(() => {
    if (mode !== 'draw') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = '#002244';

    if (initialValue.firmaImagen) {
      const img = new Image();
      if (initialValue.firmaImagen.startsWith('http')) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => {
        const ratio = Math.min(rect.width / img.width, rect.height / img.height, 1);
        const drawW = img.width * ratio;
        const drawH = img.height * ratio;
        const offsetX = (rect.width - drawW) / 2;
        const offsetY = (rect.height - drawH) / 2;
        ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
      };
      img.src = initialValue.firmaImagen;
    }
  }, [mode, initialValue.firmaImagen]);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.setPointerCapture(e.pointerId);
    const { x, y } = getPoint(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    isDrawingRef.current = true;
    hasDrawnRef.current = true;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { x, y } = getPoint(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    const canvas = canvasRef.current;
    if (canvas && canvas.hasPointerCapture(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }
  };

  const handleClearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    hasDrawnRef.current = false;
  };

  const handleUploadSignatureFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    setUploadingFile(true);
    try {
      const res = await compressSignatureImageToDataUrl(file);
      setUploadedImg(res.dataUrl);
    } catch (err: unknown) {
      setUploadError(err instanceof Error ? err.message : 'No se pudo cargar la imagen de firma.');
    } finally {
      setUploadingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleConfirm = async () => {
    if (savingModal) return;
    setSaveError(null);
    setSavingModal(true);
    try {
      if (mode === 'draw') {
        const canvas = canvasRef.current;
        const rawDataUrl =
          canvas && hasDrawnRef.current ? canvas.toDataURL('image/png') : '';
        const finalImg = rawDataUrl
          ? await uploadSignatureDataUrlIfConfigured(rawDataUrl, 'firma_dibujada.png')
          : '';
        await onSave(
          {
            ...initialValue,
            firmaTipo: 'draw',
            firmaImagen: finalImg,
            firmaTexto: '',
          },
          saveAsDefault
        );
      } else if (mode === 'upload') {
        const finalImg = uploadedImg
          ? await uploadSignatureDataUrlIfConfigured(uploadedImg, 'firma_subida.png')
          : '';
        await onSave(
          {
            ...initialValue,
            firmaTipo: 'draw',
            firmaImagen: finalImg,
            firmaTexto: '',
          },
          saveAsDefault
        );
      } else {
        await onSave(
          {
            ...initialValue,
            firmaTipo: 'text',
            firmaImagen: '',
            firmaTexto: typedText.trim(),
          },
          saveAsDefault
        );
      }
    } catch (err: unknown) {
      setSaveError(
        err instanceof Error ? err.message : 'No se pudo procesar o subir la firma.'
      );
    } finally {
      setSavingModal(false);
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-lg shadow-xl border border-[#003366]/20 w-full max-w-md overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-[#003366] text-white px-4 py-3 flex items-center justify-between">
          <h3 className="text-sm font-bold tracking-wide uppercase truncate">
            Firma Digital — {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-white/80 hover:text-white p-1 rounded transition-colors cursor-pointer"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 flex flex-col gap-4">
          {/* Selector de modo */}
          <div className="grid grid-cols-3 gap-1 p-1 bg-[#EBF3FA] rounded-md border border-[#0066B3]/20">
            <button
              type="button"
              onClick={() => setMode('draw')}
              className={`flex items-center justify-center gap-1 py-1.5 px-1 text-[11px] font-semibold rounded transition-colors cursor-pointer ${
                mode === 'draw'
                  ? 'bg-[#003366] text-white shadow-xs'
                  : 'text-[#002244] hover:bg-white/60'
              }`}
            >
              <PenTool className="w-3.5 h-3.5 shrink-0" />
              <span>Dibujar</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('upload')}
              className={`flex items-center justify-center gap-1 py-1.5 px-1 text-[11px] font-semibold rounded transition-colors cursor-pointer ${
                mode === 'upload'
                  ? 'bg-[#003366] text-white shadow-xs'
                  : 'text-[#002244] hover:bg-white/60'
              }`}
            >
              <ImageUp className="w-3.5 h-3.5 shrink-0" />
              <span>Subir PNG/JPG</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('text')}
              className={`flex items-center justify-center gap-1 py-1.5 px-1 text-[11px] font-semibold rounded transition-colors cursor-pointer ${
                mode === 'text'
                  ? 'bg-[#003366] text-white shadow-xs'
                  : 'text-[#002244] hover:bg-white/60'
              }`}
            >
              <Type className="w-3.5 h-3.5 shrink-0" />
              <span>Escribir</span>
            </button>
          </div>

          {mode === 'draw' ? (
            <div className="flex flex-col gap-2">
              <div className="relative border-2 border-dashed border-[#0066B3]/40 rounded-md bg-[#F8FBFE] overflow-hidden">
                <canvas
                  ref={canvasRef}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  className="w-full h-44 touch-none cursor-crosshair block"
                />
                <span className="pointer-events-none absolute bottom-2 left-3 text-[11px] text-slate-400">
                  Dibuje su firma con el mouse o dedo
                </span>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleClearCanvas}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-[#003366] px-2.5 py-1 rounded border border-slate-200 hover:bg-slate-50 cursor-pointer"
                >
                  <Eraser className="w-3.5 h-3.5" />
                  Limpiar lienzo
                </button>
              </div>
            </div>
          ) : mode === 'upload' ? (
            <div className="flex flex-col gap-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleUploadSignatureFile}
                className="hidden"
              />
              <div className="h-40 rounded-md border-2 border-dashed border-[#0066B3]/40 bg-[#F8FBFE] flex flex-col items-center justify-center p-3 overflow-hidden">
                {uploadedImg ? (
                  <img
                    src={uploadedImg}
                    alt="Vista previa de firma cargada"
                    crossOrigin={uploadedImg.startsWith('http') ? 'anonymous' : undefined}
                    referrerPolicy="no-referrer"
                    className="max-h-32 max-w-full object-contain"
                  />
                ) : (
                  <p className="text-xs text-slate-500 text-center">
                    Suba una imagen de su firma (PNG transparente o JPG).
                  </p>
                )}
              </div>
              {uploadError && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-2.5 py-1.5">
                  {uploadError}
                </p>
              )}
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={uploadingFile}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0066B3] hover:bg-[#005599] disabled:opacity-60 rounded cursor-pointer"
                >
                  {uploadingFile ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ImageUp className="w-3.5 h-3.5" />
                  )}
                  {uploadingFile ? 'Procesando...' : uploadedImg ? 'Cambiar imagen' : 'Seleccionar imagen'}
                </button>
                {uploadedImg && (
                  <button
                    type="button"
                    onClick={() => setUploadedImg('')}
                    className="text-xs text-slate-600 hover:text-red-700 font-medium cursor-pointer"
                  >
                    Quitar
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <label className="text-xs font-semibold text-[#002244]">
                Escriba el nombre o rúbrica:
              </label>
              <input
                type="text"
                value={typedText}
                onChange={(e) => setTypedText(e.target.value)}
                placeholder="Ej. Luis Torres Vargas"
                className="w-full px-3 py-2 text-sm border border-[#0066B3]/40 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0066B3]/30 focus:border-[#003366]"
              />
              <div className="h-24 rounded-md border border-[#0066B3]/25 bg-[#F8FBFE] flex items-center justify-center px-4">
                {typedText.trim() ? (
                  <span className="font-serif italic text-2xl font-semibold text-[#003366]">
                    {typedText}
                  </span>
                ) : (
                  <span className="text-xs text-slate-400">Vista previa de firma</span>
                )}
              </div>
            </div>
          )}

          {canSaveDefault && (
            <label className="flex items-center gap-2 text-xs text-[#002244] bg-[#EBF3FA]/70 border border-[#0066B3]/25 rounded-md px-3 py-2 cursor-pointer">
              <input
                type="checkbox"
                checked={saveAsDefault}
                onChange={(e) => setSaveAsDefault(e.target.checked)}
                className="rounded border-slate-300 text-[#003366] focus:ring-[#0066B3]"
              />
              <span className="font-medium">{saveDefaultLabel}</span>
            </label>
          )}

          {saveError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-2.5 py-1.5">
              {saveError}
            </p>
          )}

          <p className="text-[11px] text-slate-500">
            Al guardar la firma se registrará automáticamente la fecha y hora exacta (DD/MM/AAAA HH:MM AM/PM).
          </p>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={savingModal}
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-md transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={savingModal}
              onClick={() => void handleConfirm()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#003366] hover:bg-[#004488] disabled:opacity-60 rounded-md transition-colors cursor-pointer"
            >
              {savingModal ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              {savingModal ? 'Subiendo firma...' : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
