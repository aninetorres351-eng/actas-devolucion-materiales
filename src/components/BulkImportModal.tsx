import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertCircle,
  Check,
  Download,
  FileSpreadsheet,
  TableProperties,
  Upload,
  X,
} from 'lucide-react';
import type { ActaItem } from '../types/acta';

interface BulkImportModalProps {
  defaultOc: string;
  defaultProveedor: string;
  onClose: () => void;
  onImport: (items: Omit<ActaItem, 'id' | 'item'>[], mode: 'append' | 'replace') => void;
}

const EXPECTED_HEADERS = [
  'CODIGO SISTEMA',
  'CODIGO PPC',
  'DESCRIPCION',
  'UND/MED',
  'CANTIDAD DEVUELTA',
  'OC',
  'PROVEEDOR',
  'TAG',
  'COLADA',
  'SERIE',
  'UBICACIÓN',
  'OBSERVACIONES',
];

function parseDelimitedText(text: string): string[][] {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return [];

  const lines = normalized.split('\n').filter((line) => line.trim().length > 0);
  if (lines.length === 0) return [];

  // Detectar delimitador: prioridad Tabulación (Excel), luego punto y coma, luego coma
  const sample = lines[0];
  let delimiter = '\t';
  if (!sample.includes('\t')) {
    const semiCount = (sample.match(/;/g) || []).length;
    const commaCount = (sample.match(/,/g) || []).length;
    delimiter = semiCount >= commaCount && semiCount > 0 ? ';' : ',';
  }

  const rows: string[][] = [];
  for (const line of lines) {
    if (delimiter === '\t') {
      rows.push(line.split('\t').map((c) => c.trim()));
    } else {
      // Parser CSV respetando comillas dobles
      const cells: string[] = [];
      let current = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (inQuotes && line[i + 1] === '"') {
            current += '"';
            i++;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (ch === delimiter && !inQuotes) {
          cells.push(current.trim());
          current = '';
        } else {
          current += ch;
        }
      }
      cells.push(current.trim());
      rows.push(cells);
    }
  }

  return rows.filter((cells) => cells.some((c) => c.trim() !== ''));
}

function looksLikeHeaderRow(row: string[]): boolean {
  const joined = row.join(' ').toUpperCase();
  return (
    joined.includes('CODIGO') ||
    joined.includes('DESCRIPCION') ||
    joined.includes('DESCRIPCIÓN') ||
    joined.includes('CANTIDAD') ||
    joined.includes('UND')
  );
}

export function BulkImportModal({
  defaultOc,
  defaultProveedor,
  onClose,
  onImport,
}: BulkImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [rawText, setRawText] = useState('');
  const [uploadedRows, setUploadedRows] = useState<string[][] | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [skipHeader, setSkipHeader] = useState(false);
  const [hasLeadingItemCol, setHasLeadingItemCol] = useState(false);
  const [importMode, setImportMode] = useState<'append' | 'replace'>('append');
  const [parseError, setParseError] = useState<string | null>(null);

  const rawRows = useMemo(() => {
    if (uploadedRows) return uploadedRows;
    return parseDelimitedText(rawText);
  }, [uploadedRows, rawText]);

  const parsedItems = useMemo(() => {
    if (rawRows.length === 0) return [];
    const nonEmptyRows = rawRows.filter((cols) =>
      cols.some((c) => String(c ?? '').trim() !== '')
    );
    if (nonEmptyRows.length === 0) return [];

    const dataRows = skipHeader ? nonEmptyRows.slice(1) : nonEmptyRows;
    const offset = hasLeadingItemCol ? 1 : 0;

    return dataRows
      .filter((cols) =>
        cols.slice(offset).some((c) => String(c ?? '').trim() !== '')
      )
      .map((cols) => {
        const get = (idx: number) => String(cols[idx + offset] ?? '').trim();

        return {
          codigo_sistema: get(0).toUpperCase(),
          codigo_ppc: get(1).toUpperCase(),
          descripcion: get(2).toUpperCase(),
          und_med: get(3) || 'Und',
          cantidad_devuelta: get(4) || '1.00',
          oc: get(5).toUpperCase() || defaultOc.toUpperCase(),
          proveedor: get(6).toUpperCase() || defaultProveedor.toUpperCase(),
          tag: get(7).toUpperCase() || '-',
          colada: get(8).toUpperCase() || '-',
          serie: get(9).toUpperCase() || '-',
          ubicacion: get(10).toUpperCase() || 'ALMACEN',
          observaciones: get(11).toUpperCase(),
        };
      });
  }, [rawRows, skipHeader, hasLeadingItemCol, defaultOc, defaultProveedor]);

  const handlePasteTextChange = (value: string) => {
    setUploadedRows(null);
    setUploadedFileName(null);
    setParseError(null);
    setRawText(value);
    const rows = parseDelimitedText(value);
    setSkipHeader(rows.length > 0 && looksLikeHeaderRow(rows[0]));
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParseError(null);

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        throw new Error('El archivo no contiene hojas de cálculo.');
      }
      const sheet = workbook.Sheets[firstSheetName];
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        defval: '',
        blankrows: false,
      });

      const stringRows = matrix
        .map((row) =>
          Array.isArray(row) ? row.map((cell) => String(cell ?? '').trim()) : []
        )
        .filter((row) => row.some((cell) => cell !== ''));

      if (stringRows.length === 0) {
        throw new Error('El archivo no contiene filas con datos.');
      }

      setUploadedRows(stringRows);
      setUploadedFileName(file.name);
      setRawText('');
      setSkipHeader(looksLikeHeaderRow(stringRows[0]));
    } catch (err: unknown) {
      setParseError(
        err instanceof Error ? err.message : 'No se pudo leer el archivo Excel/CSV.'
      );
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDownloadTemplate = () => {
    const sampleRows = [
      EXPECTED_HEADERS,
      [
        'S000-1492',
        'PPC-4504-0007',
        'MONITOR DE GAS S5000, CONFIGURADO',
        'Und',
        '1.00',
        defaultOc || '3100144103',
        defaultProveedor || 'PPC',
        '-AIT-59501',
        '-',
        '903F001A30199',
        'ALMACEN',
        'DEVOLUCION',
      ],
    ];
    const ws = XLSX.utils.aoa_to_sheet(sampleRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Materiales');
    XLSX.writeFile(wb, 'Plantilla_Carga_Masiva_Ltorres_ADB.xlsx');
  };

  const handleConfirmImport = () => {
    if (parsedItems.length === 0) return;
    onImport(parsedItems, importMode);
  };

  return (
    <div className="no-print fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="bg-white rounded-lg shadow-xl border border-[#003366]/20 w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="bg-[#003366] text-white px-5 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-5 h-5 text-[#EBF3FA]" />
            <div>
              <h3 className="text-sm font-bold uppercase tracking-wide">
                Carga Masiva de Materiales (Excel / CSV)
              </h3>
              <p className="text-[11px] text-[#EBF3FA]/80">
                Importa 10, 25, 50 o más ítems sin límite pegando celdas desde Excel o subiendo un archivo .xlsx / .csv
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/80 hover:text-white p-1 rounded cursor-pointer"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex flex-col gap-4 text-xs text-[#002244]">
          {/* Orden de columnas + Descarga plantilla + Subir archivo */}
          <div className="bg-[#EBF3FA] border border-[#0066B3]/25 rounded-md p-3 flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-[#003366]">
                Orden de columnas esperado (12 columnas):
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold bg-white text-[#003366] hover:bg-slate-50 border border-[#0066B3]/30 rounded cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#0066B3]" />
                  Descargar Plantilla Excel (.xlsx)
                </button>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold bg-[#0066B3] hover:bg-[#005599] text-white rounded cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Subir Archivo .xlsx / .csv
                </button>
              </div>
            </div>

            <div className="font-mono text-[10px] bg-white/85 px-2.5 py-1.5 rounded border border-[#0066B3]/20 text-[#002244] overflow-x-auto whitespace-nowrap">
              {EXPECTED_HEADERS.join('  |  ')}
            </div>
          </div>

          {parseError && (
            <div className="flex items-start gap-2 p-3 rounded bg-red-50 border border-red-200 text-red-800">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{parseError}</span>
            </div>
          )}

          {/* Área de pegado desde Excel / CSV */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="bulk-paste-area" className="font-bold text-[#003366]">
                Pegar filas directamente desde Excel (Ctrl+V) o CSV:
              </label>
              {uploadedFileName && (
                <div className="flex items-center gap-2 text-[11px] font-semibold text-[#0066B3]">
                  <span>Archivo cargado: {uploadedFileName}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setUploadedRows(null);
                      setUploadedFileName(null);
                    }}
                    className="text-red-700 hover:underline cursor-pointer"
                  >
                    Quitar archivo
                  </button>
                </div>
              )}
            </div>
            <textarea
              id="bulk-paste-area"
              rows={5}
              value={rawText}
              onChange={(e) => handlePasteTextChange(e.target.value)}
              placeholder={`Copia las celdas en Excel y pégalas aquí (separadas por tabulación o coma)...\nEjemplo:\nS000-1492\tPPC-4504-0007\tMONITOR DE GAS S5000\tUnd\t1.00\t3100144103\tPPC\t-AIT-59501\t-\t903F001A30199\tALMACEN\tDEVOLUCION`}
              className="w-full font-mono text-[11px] p-3 border border-[#0066B3]/35 rounded-md bg-[#F8FBFE] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0066B3]/25 focus:border-[#003366]"
            />
          </div>

          {/* Opciones de importación */}
          <div className="flex flex-wrap items-center justify-between gap-4 bg-slate-50 border border-slate-200 rounded-md px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
                <input
                  type="checkbox"
                  checked={skipHeader}
                  onChange={(e) => setSkipHeader(e.target.checked)}
                  className="rounded border-slate-300 text-[#003366] focus:ring-[#0066B3]"
                />
                Omitir primera fila (es encabezado)
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
                <input
                  type="checkbox"
                  checked={hasLeadingItemCol}
                  onChange={(e) => setHasLeadingItemCol(e.target.checked)}
                  className="rounded border-slate-300 text-[#003366] focus:ring-[#0066B3]"
                />
                Omitir primera columna (si incluye N° de ITEM)
              </label>
            </div>

            <div className="flex items-center gap-3">
              <span className="font-bold text-[#003366]">Destino:</span>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="importMode"
                  checked={importMode === 'append'}
                  onChange={() => setImportMode('append')}
                />
                <span>Agregar al final</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="importMode"
                  checked={importMode === 'replace'}
                  onChange={() => setImportMode('replace')}
                />
                <span>Reemplazar tabla actual</span>
              </label>
            </div>
          </div>

          {/* Vista previa de filas detectadas */}
          <div className="border border-[#003366]/20 rounded-md overflow-hidden">
            <div className="bg-[#F4F7FA] px-3 py-2 border-b border-[#003366]/15 flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-bold text-[#003366]">
                <TableProperties className="w-4 h-4 text-[#0066B3]" />
                <span>Vista previa ({parsedItems.length} ítem(s) detectados)</span>
              </div>
              {parsedItems.length > 0 && (
                <span className="text-[11px] text-slate-600 tabular-nums">
                  Se imprimirán en{' '}
                  <strong className="text-[#003366]">
                    {Math.max(1, Math.ceil(parsedItems.length / 10))}
                  </strong>{' '}
                  hoja(s) A4 horizontal (10 ítems/hoja)
                </span>
              )}
            </div>

            {parsedItems.length > 0 ? (
              <div className="max-h-52 overflow-auto">
                <table className="w-full border-collapse text-[10px]">
                  <thead className="bg-[#003366] text-white sticky top-0">
                    <tr>
                      <th className="py-1.5 px-2 text-center">#</th>
                      <th className="py-1.5 px-2 text-left">COD. SISTEMA</th>
                      <th className="py-1.5 px-2 text-left">COD. PPC</th>
                      <th className="py-1.5 px-2 text-left">DESCRIPCION</th>
                      <th className="py-1.5 px-2 text-center">UND</th>
                      <th className="py-1.5 px-2 text-center">CANT.</th>
                      <th className="py-1.5 px-2 text-center">OC</th>
                      <th className="py-1.5 px-2 text-center">PROV.</th>
                      <th className="py-1.5 px-2 text-center">TAG</th>
                      <th className="py-1.5 px-2 text-center">SERIE</th>
                      <th className="py-1.5 px-2 text-left">UBICACIÓN</th>
                      <th className="py-1.5 px-2 text-left">OBS.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {parsedItems.map((row, idx) => (
                      <tr key={idx} className={idx % 2 === 1 ? 'bg-[#F8FBFE]' : 'bg-white'}>
                        <td className="py-1 px-2 text-center font-mono tabular-nums font-bold text-[#003366]">
                          {idx + 1}
                        </td>
                        <td className="py-1 px-2 font-mono">{row.codigo_sistema}</td>
                        <td className="py-1 px-2 font-mono">{row.codigo_ppc}</td>
                        <td className="py-1 px-2 font-semibold max-w-[200px] truncate">
                          {row.descripcion}
                        </td>
                        <td className="py-1 px-2 text-center">{row.und_med}</td>
                        <td className="py-1 px-2 text-center font-mono tabular-nums font-bold">
                          {row.cantidad_devuelta}
                        </td>
                        <td className="py-1 px-2 text-center font-mono">{row.oc}</td>
                        <td className="py-1 px-2 text-center">{row.proveedor}</td>
                        <td className="py-1 px-2 text-center font-mono">{row.tag}</td>
                        <td className="py-1 px-2 text-center font-mono">{row.serie}</td>
                        <td className="py-1 px-2">{row.ubicacion}</td>
                        <td className="py-1 px-2 text-[#B91C1C] font-semibold">
                          {row.observaciones}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="py-6 text-center text-slate-500">
                Pegue filas desde Excel/CSV o seleccione un archivo para previsualizar los materiales.
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <span className="text-[11px] text-slate-600">
            Consejo: Si la tabla actual solo tiene filas vacías iniciales, puedes elegir &ldquo;Reemplazar tabla actual&rdquo;.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirmImport}
              disabled={parsedItems.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#003366] hover:bg-[#004488] disabled:opacity-50 rounded-md cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              Importar {parsedItems.length} Ítem(s)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
