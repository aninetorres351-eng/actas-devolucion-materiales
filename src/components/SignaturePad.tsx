import React, { useEffect, useRef, useState } from 'react';
import { Eraser, PenTool, Type, Check, X } from 'lucide-react';
import type { SignatureData } from '../types/acta';

interface SignaturePadProps {
  title: string;
  value: SignatureData;
  onChange: (next: SignatureData) => void;
  readOnly?: boolean;
}

export function SignatureBlock({ title, value, onChange, readOnly = false }: SignaturePadProps) {
  const [isModalOpen, setIsModalOpen] = useState(false);

  const hasSignature =
    (value.firmaTipo === 'draw' && Boolean(value.firmaImagen)) ||
    (value.firmaTipo === 'text' && Boolean(value.firmaTexto.trim()));

  const handleClearSignature = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange({
      ...value,
      firmaImagen: '',
      firmaTexto: '',
    });
  };

  return (
    <div className="flex flex-col border-r border-[#003366]/25 last:border-r-0">
      {/* Encabezado de columna en azul marino corporativo */}
      <div className="bg-[#003366] text-white text-center font-bold text-[11px] tracking-wide py-1.5 px-2 uppercase">
        {title}
      </div>

      {/* Cuerpo del bloque de firma */}
      <div className="p-2.5 flex flex-col gap-2 text-[10px] text-[#002244] bg-white flex-1">
        {/* Fecha */}
        <div className="flex items-center gap-2">
          <span className="font-bold uppercase w-14 shrink-0">FECHA :</span>
          <input
            type="text"
            value={value.fecha}
            readOnly={readOnly}
            onChange={(e) => onChange({ ...value, fecha: e.target.value })}
            placeholder="DD/MM/AAAA"
            className="flex-1 border-b border-[#0066B3]/35 focus:border-[#003366] focus:outline-none py-0.5 text-[10px] font-mono tabular-nums text-[#002244] bg-transparent"
          />
        </div>

        {/* Área de Firma */}
        <div className="flex items-start gap-2">
          <span className="font-bold uppercase w-14 shrink-0 pt-2">FIRMA:</span>
          <div className="flex-1">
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
                  : 'border-[#0066B3]/40 bg-[#EBF3FA]/40 hover:bg-[#EBF3FA] cursor-pointer print:border-transparent print:bg-transparent'
              }`}
              title={readOnly ? undefined : 'Clic para dibujar o escribir firma'}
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
                <span className="no-print text-[10px] text-[#0066B3] font-medium flex items-center gap-1">
                  <PenTool className="w-3 h-3" />
                  Firmar aquí
                </span>
              )}

              {!readOnly && hasSignature && (
                <button
                  type="button"
                  onClick={handleClearSignature}
                  className="no-print absolute top-1 right-1 p-0.5 rounded bg-white/90 text-slate-600 hover:text-red-700 border border-slate-200 shadow-xs"
                  title="Limpiar firma"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Nombre */}
        <div className="flex items-center gap-2">
          <span className="font-bold uppercase w-14 shrink-0">NOMBRE:</span>
          <input
            type="text"
            value={value.nombre}
            readOnly={readOnly}
            onChange={(e) => onChange({ ...value, nombre: e.target.value.toUpperCase() })}
            placeholder="Nombre completo"
            className="flex-1 border-b border-[#0066B3]/35 focus:border-[#003366] focus:outline-none py-0.5 text-[10px] font-semibold uppercase text-[#002244] bg-transparent"
          />
        </div>

        {/* Cargo */}
        <div className="flex items-center gap-2">
          <span className="font-bold uppercase w-14 shrink-0">CARGO:</span>
          <input
            type="text"
            value={value.cargo}
            readOnly={readOnly}
            onChange={(e) => onChange({ ...value, cargo: e.target.value.toUpperCase() })}
            placeholder="Cargo / Puesto"
            className="flex-1 border-b border-[#0066B3]/35 focus:border-[#003366] focus:outline-none py-0.5 text-[10px] font-semibold uppercase text-[#002244] bg-transparent"
          />
        </div>
      </div>

      {isModalOpen && (
        <SignaturePadModal
          title={title}
          initialValue={value}
          onClose={() => setIsModalOpen(false)}
          onSave={(updated) => {
            onChange(updated);
            setIsModalOpen(false);
          }}
        />
      )}
    </div>
  );
}

interface SignaturePadModalProps {
  title: string;
  initialValue: SignatureData;
  onClose: () => void;
  onSave: (val: SignatureData) => void;
}

function SignaturePadModal({ title, initialValue, onClose, onSave }: SignaturePadModalProps) {
  const [mode, setMode] = useState<'draw' | 'text'>(initialValue.firmaTipo || 'draw');
  const [typedText, setTypedText] = useState(initialValue.firmaTexto || '');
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
        ctx.drawImage(img, 0, 0, rect.width, rect.height);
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

  const handleConfirm = () => {
    if (mode === 'draw') {
      const canvas = canvasRef.current;
      const dataUrl = canvas && hasDrawnRef.current ? canvas.toDataURL('image/png') : '';
      onSave({
        ...initialValue,
        firmaTipo: 'draw',
        firmaImagen: dataUrl,
      });
    } else {
      onSave({
        ...initialValue,
        firmaTipo: 'text',
        firmaTexto: typedText.trim(),
      });
    }
  };

  return (
    <div className="no-print fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="bg-white rounded-lg shadow-xl border border-[#003366]/20 w-full max-w-md overflow-hidden">
        <div className="bg-[#003366] text-white px-4 py-3 flex items-center justify-between">
          <h3 className="text-sm font-bold tracking-wide uppercase">
            Firma Digital — {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-white/80 hover:text-white p-1 rounded transition-colors"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 flex flex-col gap-4">
          {/* Selector de modo */}
          <div className="flex items-center gap-1 p-1 bg-[#EBF3FA] rounded-md border border-[#0066B3]/20">
            <button
              type="button"
              onClick={() => setMode('draw')}
              className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs font-semibold rounded transition-colors ${
                mode === 'draw'
                  ? 'bg-[#003366] text-white shadow-xs'
                  : 'text-[#002244] hover:bg-white/60'
              }`}
            >
              <PenTool className="w-3.5 h-3.5" />
              Dibujar Firma
            </button>
            <button
              type="button"
              onClick={() => setMode('text')}
              className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs font-semibold rounded transition-colors ${
                mode === 'text'
                  ? 'bg-[#003366] text-white shadow-xs'
                  : 'text-[#002244] hover:bg-white/60'
              }`}
            >
              <Type className="w-3.5 h-3.5" />
              Escribir Nombre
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
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-[#003366] px-2.5 py-1 rounded border border-slate-200 hover:bg-slate-50"
                >
                  <Eraser className="w-3.5 h-3.5" />
                  Limpiar lienzo
                </button>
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
                placeholder="Ej. Carlos Gutiérrez"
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

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#003366] hover:bg-[#004488] rounded-md transition-colors"
            >
              <Check className="w-3.5 h-3.5" />
              Guardar Firma
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
