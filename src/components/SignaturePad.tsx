import React, { useEffect, useRef, useState } from 'react';
import {
  BookmarkCheck,
  Check,
  Eraser,
  ImageUp,
  Loader2,
  PenTool,
  RotateCcw,
  Type,
  X,
} from 'lucide-react';
import {
  type AlmacenSignerOption,
  type DefaultSignature,
  findAlmacenSignerByCargo,
  findAlmacenSignerByName,
  formatDateTimeAmPm,
  hasSignatureData,
  type SignatureData,
} from '../types/acta';
import { compressSignatureImageToDataUrl } from '../lib/attachmentHelpers';

interface SignaturePadProps {
  title: string;
  value: SignatureData;
  onChange: (next: SignatureData) => void;
  readOnly?: boolean;
  signerOptions?: AlmacenSignerOption[];
  required?: boolean;
  canSaveDefault?: boolean;
  hasDefaultSignature?: boolean;
  savingDefault?: boolean;
  onSaveAsDefault?: (sig: DefaultSignature) => Promise<void> | void;
  onApplyDefault?: () => void;
  onClear?: () => void;
}

export function SignatureBlock({
  title,
  value,
  onChange,
  readOnly = false,
  signerOptions,
  required = false,
  canSaveDefault = false,
  hasDefaultSignature = false,
  savingDefault = false,
  onSaveAsDefault,
  onApplyDefault,
  onClear,
}: SignaturePadProps) {
  const [isModalOpen, setIsModalOpen] = useState(false);

  const hasSignature = hasSignatureData(value);

  const handleClearSignature = (e: React.MouseEvent) => {
    e.stopPropagation();
    onClear?.();
    onChange({
      ...value,
      firmaImagen: '',
      firmaTexto: '',
    });
  };

  const handleQuickSaveDefault = async () => {
    if (!onSaveAsDefault || !hasSignature || savingDefault) return;
    await onSaveAsDefault({
      firmaTipo: value.firmaTipo,
      firmaImagen: value.firmaTipo === 'draw' ? value.firmaImagen : '',
      firmaTexto: value.firmaTipo === 'text' ? value.firmaTexto.trim() : '',
    });
  };

  // Resolver valores para <select> de firmantes (insensible a mayúsculas)
  const matchedByName = signerOptions ? findAlmacenSignerByName(value.nombre) : undefined;
  const matchedByCargo = signerOptions ? findAlmacenSignerByCargo(value.cargo) : undefined;
  const selectNameValue = matchedByName ? matchedByName.nombre : value.nombre.trim();
  const selectCargoValue = matchedByCargo ? matchedByCargo.cargo : value.cargo.trim();
  const hasLegacyName = Boolean(signerOptions && selectNameValue && !matchedByName);
  const hasLegacyCargo = Boolean(signerOptions && selectCargoValue && !matchedByCargo);

  const handleSelectSignerName = (nextName: string) => {
    if (!nextName) {
      onChange({ ...value, nombre: '', cargo: '' });
      return;
    }
    const found = signerOptions?.find(
      (opt) => opt.nombre.toLowerCase() === nextName.toLowerCase()
    );
    if (found) {
      onChange({ ...value, nombre: found.nombre, cargo: found.cargo });
    } else {
      onChange({ ...value, nombre: nextName });
    }
  };

  const handleSelectSignerCargo = (nextCargo: string) => {
    if (!nextCargo) {
      onChange({ ...value, cargo: '' });
      return;
    }
    const found = signerOptions?.find(
      (opt) => opt.cargo.toLowerCase() === nextCargo.toLowerCase()
    );
    if (found) {
      onChange({ ...value, nombre: found.nombre, cargo: found.cargo });
    } else {
      onChange({ ...value, cargo: nextCargo });
    }
  };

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
                  className="max-h-12 max-w-full object-contain"
                />
              ) : value.firmaTipo === 'text' && value.firmaTexto.trim() ? (
                <span className="font-serif italic text-base font-semibold text-[#003366] px-2 truncate">
                  {value.firmaTexto}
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

            {!readOnly && canSaveDefault && (
              <div className="no-print flex flex-wrap items-center justify-end gap-2 text-[9.5px]">
                {hasDefaultSignature && !hasSignature && onApplyDefault && (
                  <button
                    type="button"
                    onClick={onApplyDefault}
                    className="inline-flex items-center gap-1 text-[#0066B3] hover:text-[#003366] font-semibold cursor-pointer"
                  >
                    <RotateCcw className="w-2.5 h-2.5" />
                    Cargar mi firma
                  </button>
                )}
                {hasSignature && onSaveAsDefault && (
                  <button
                    type="button"
                    disabled={savingDefault}
                    onClick={handleQuickSaveDefault}
                    className="inline-flex items-center gap-1 text-[#003366] hover:text-[#0066B3] font-semibold disabled:opacity-50 cursor-pointer"
                    title="Guardar esta firma en mi perfil de administrador para cargarla automáticamente en nuevas actas"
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

        {/* Nombre */}
        <div className="flex items-center gap-2">
          <span className="font-bold uppercase w-14 shrink-0">NOMBRE:</span>
          {signerOptions ? (
            <select
              disabled={readOnly}
              value={selectNameValue}
              onChange={(e) => handleSelectSignerName(e.target.value)}
              aria-label={`Nombre firmante ${title}`}
              className="flex-1 min-w-0 border-b border-[#0066B3]/35 focus:border-[#003366] focus:outline-none py-0.5 text-[10px] font-semibold uppercase text-[#002244] bg-white/80 cursor-pointer disabled:opacity-85 disabled:cursor-default"
            >
              <option value="">-- Seleccionar firmante --</option>
              {hasLegacyName && (
                <option value={selectNameValue}>{selectNameValue}</option>
              )}
              {signerOptions.map((opt) => (
                <option key={opt.nombre} value={opt.nombre}>
                  {opt.nombre}
                </option>
              ))}
            </select>
          ) : (
            <input
              type="text"
              value={value.nombre}
              readOnly={readOnly}
              onChange={(e) => onChange({ ...value, nombre: e.target.value.toUpperCase() })}
              placeholder="Nombre completo"
              className="flex-1 border-b border-[#0066B3]/35 focus:border-[#003366] focus:outline-none py-0.5 text-[10px] font-semibold uppercase text-[#002244] bg-transparent"
            />
          )}
        </div>

        {/* Cargo */}
        <div className="flex items-center gap-2">
          <span className="font-bold uppercase w-14 shrink-0">CARGO:</span>
          {signerOptions ? (
            <select
              disabled={readOnly}
              value={selectCargoValue}
              onChange={(e) => handleSelectSignerCargo(e.target.value)}
              aria-label={`Cargo firmante ${title}`}
              className="flex-1 min-w-0 border-b border-[#0066B3]/35 focus:border-[#003366] focus:outline-none py-0.5 text-[10px] font-semibold uppercase text-[#002244] bg-white/80 cursor-pointer disabled:opacity-85 disabled:cursor-default"
            >
              <option value="">-- Cargo automático --</option>
              {hasLegacyCargo && (
                <option value={selectCargoValue}>{selectCargoValue}</option>
              )}
              {signerOptions.map((opt) => (
                <option key={opt.cargo} value={opt.cargo}>
                  {opt.cargo}
                </option>
              ))}
            </select>
          ) : (
            <input
              type="text"
              value={value.cargo}
              readOnly={readOnly}
              onChange={(e) => onChange({ ...value, cargo: e.target.value.toUpperCase() })}
              placeholder="Cargo / Puesto"
              className="flex-1 border-b border-[#0066B3]/35 focus:border-[#003366] focus:outline-none py-0.5 text-[10px] font-semibold uppercase text-[#002244] bg-transparent"
            />
          )}
        </div>
      </div>

      {isModalOpen && (
        <SignaturePadModal
          title={title}
          initialValue={value}
          canSaveDefault={canSaveDefault && Boolean(onSaveAsDefault)}
          onClose={() => setIsModalOpen(false)}
          onSave={async (updated, saveAsDefault) => {
            const stamp = hasSignatureData(updated) ? formatDateTimeAmPm() : updated.fecha;
            const stamped: SignatureData = {
              ...updated,
              fecha: stamp,
            };
            onChange(stamped);
            setIsModalOpen(false);
            if (saveAsDefault && onSaveAsDefault && hasSignatureData(stamped)) {
              await onSaveAsDefault({
                firmaTipo: stamped.firmaTipo,
                firmaImagen: stamped.firmaTipo === 'draw' ? stamped.firmaImagen : '',
                firmaTexto: stamped.firmaTipo === 'text' ? stamped.firmaTexto.trim() : '',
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
  confirmLabel?: string;
  onClose: () => void;
  onSave: (val: SignatureData, saveAsDefault?: boolean) => void | Promise<void>;
}

export function SignaturePadModal({
  title,
  initialValue,
  canSaveDefault = false,
  defaultCheckedSaveDefault = false,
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

  const handleConfirm = () => {
    if (mode === 'draw') {
      const canvas = canvasRef.current;
      const dataUrl = canvas && hasDrawnRef.current ? canvas.toDataURL('image/png') : '';
      void onSave(
        {
          ...initialValue,
          firmaTipo: 'draw',
          firmaImagen: dataUrl,
          firmaTexto: '',
        },
        saveAsDefault
      );
    } else if (mode === 'upload') {
      void onSave(
        {
          ...initialValue,
          firmaTipo: 'draw',
          firmaImagen: uploadedImg,
          firmaTexto: '',
        },
        saveAsDefault
      );
    } else {
      void onSave(
        {
          ...initialValue,
          firmaTipo: 'text',
          firmaImagen: '',
          firmaTexto: typedText.trim(),
        },
        saveAsDefault
      );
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
              <span className="font-medium">
                Guardar también como mi firma predeterminada (se cargará automáticamente en nuevas actas)
              </span>
            </label>
          )}

          <p className="text-[11px] text-slate-500">
            Al guardar la firma se registrará automáticamente la fecha y hora exacta (DD/MM/AAAA HH:MM AM/PM).
          </p>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#003366] hover:bg-[#004488] rounded-md transition-colors cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
