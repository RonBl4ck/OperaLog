import React, { useMemo, useRef } from 'react';
import { Download, Plus, Trash2, Upload, UserPlus, Users } from 'lucide-react';
import {
  groupApRowsByCuadrilla,
  inferTurnoFromHorario,
  matchesGroupCatalog,
  type CatalogItem,
  type TurnRow,
} from '../types/operalog';
import { createEmptyApTurnRow } from '../services/gasClient';
import { downloadApExcelTemplate, parseApExcelWorkbook } from '../utils/apExcel';

export interface ApSquadsGridProps {
  rows: TurnRow[];
  fecha: string;
  contratista: string;
  catalogs: CatalogItem[];
  readOnly?: boolean;
  hasUnsavedChanges?: boolean;
  onChangeRows: (updatedRows: TurnRow[]) => void;
  onExcelImportSuccess?: (count: number) => void;
  onExcelImportError?: (message: string) => void;
}

const DEFAULT_CARGOS = [
  'JEFE DE CUADRILLA',
  'OPERARIO',
  'AYUDANTE',
  'CHOFER AYUDANTE',
  'SUPERVISOR',
  'COORDINADOR',
  'DESPACHO',
];

const SHARED_SQUAD_FIELDS = new Set<keyof TurnRow>([
  'celular',
  'unidad',
  'actividad',
  'horario',
  'turno',
]);

function nextCuadrillaId(rows: TurnRow[]): string {
  let maxNum = 0;
  for (const r of rows) {
    const match = /^C(\d+)$/i.exec(String(r.cuadrilla_id ?? '').trim());
    if (match) {
      maxNum = Math.max(maxNum, Number(match[1]));
    }
  }
  return `C${maxNum + 1}`;
}

export const ApSquadsGrid: React.FC<ApSquadsGridProps> = ({
  rows,
  fecha,
  contratista,
  catalogs,
  readOnly = false,
  hasUnsavedChanges = false,
  onChangeRows,
  onExcelImportSuccess,
  onExcelImportError,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const cargoOptions = useMemo(() => {
    const fromCat = catalogs
      .filter((c) => c.activo && c.tipo === 'CARGO' && matchesGroupCatalog(c.grupo, 'AP'))
      .sort((a, b) => a.orden - b.orden)
      .map((c) => c.valor);
    return fromCat.length > 0 ? fromCat : DEFAULT_CARGOS;
  }, [catalogs]);

  const actividadOptions = useMemo(
    () =>
      catalogs
        .filter((c) => c.activo && c.tipo === 'ACTIVIDAD' && matchesGroupCatalog(c.grupo, 'AP'))
        .sort((a, b) => a.orden - b.orden)
        .map((c) => c.valor),
    [catalogs],
  );

  const horarioOptions = useMemo(
    () =>
      catalogs
        .filter((c) => c.activo && c.tipo === 'HORARIO' && matchesGroupCatalog(c.grupo, 'AP'))
        .sort((a, b) => a.orden - b.orden)
        .map((c) => c.valor),
    [catalogs],
  );

  const groups = useMemo(() => groupApRowsByCuadrilla(rows), [rows]);
  const squadCount = useMemo(
    () => groups.filter((g) => g.cuadrillaId !== null).length,
    [groups],
  );

  const handleAddCuadrilla = () => {
    if (readOnly) return;
    const squadId = nextCuadrillaId(rows);
    const defaultHorario = horarioOptions[0] ?? '07:00 - 23:00';
    const defaultTurno = inferTurnoFromHorario(defaultHorario) || 'DIA';
    const defaultActividad = actividadOptions[0] ?? '';

    const shared = {
      cuadrilla_id: squadId,
      actividad: defaultActividad,
      horario: defaultHorario,
      turno: defaultTurno,
    };

    const newRows: TurnRow[] = [
      createEmptyApTurnRow(fecha, contratista, { ...shared, cargo: 'JEFE DE CUADRILLA' }),
      createEmptyApTurnRow(fecha, contratista, { ...shared, cargo: 'OPERARIO' }),
      createEmptyApTurnRow(fecha, contratista, { ...shared, cargo: 'CHOFER AYUDANTE' }),
    ];
    onChangeRows([...rows, ...newRows]);
  };

  const handleAddIndividual = () => {
    if (readOnly) return;
    const defaultHorario = horarioOptions[0] ?? '07:00 - 17:00';
    const newRow = createEmptyApTurnRow(fecha, contratista, {
      cargo: 'SUPERVISOR',
      horario: defaultHorario,
      turno: inferTurnoFromHorario(defaultHorario) || 'DIA',
      cuadrilla_id: '',
    });
    onChangeRows([...rows, newRow]);
  };

  const handleAddMemberToSquad = (squadId: string, leader: TurnRow) => {
    if (readOnly) return;
    const newMember = createEmptyApTurnRow(fecha, contratista, {
      cuadrilla_id: squadId,
      cargo: 'OPERARIO',
      celular: leader.celular,
      unidad: leader.unidad,
      actividad: leader.actividad,
      horario: leader.horario,
      turno: leader.turno,
    });
    // Insert right after the last row of this squad
    let lastIdx = -1;
    rows.forEach((r, idx) => {
      if (r.cuadrilla_id === squadId) lastIdx = idx;
    });
    if (lastIdx === -1) {
      onChangeRows([...rows, newMember]);
      return;
    }
    const next = [...rows];
    next.splice(lastIdx + 1, 0, newMember);
    onChangeRows(next);
  };

  const handleDeleteRow = (rowId: string) => {
    if (readOnly) return;
    onChangeRows(rows.filter((r) => r.id !== rowId));
  };

  const handleFieldChange = (
    row: TurnRow,
    field: keyof Pick<
      TurnRow,
      'dni' | 'nombres' | 'cargo' | 'celular' | 'unidad' | 'actividad' | 'horario' | 'turno' | 'observacion'
    >,
    value: string,
  ) => {
    if (readOnly) return;
    const squadId = String(row.cuadrilla_id ?? '').trim();
    const shouldPropagate = squadId.length > 0 && SHARED_SQUAD_FIELDS.has(field);
    const inferredTurno = field === 'horario' ? inferTurnoFromHorario(value) : null;

    const updated = rows.map((r) => {
      const isTarget = shouldPropagate ? r.cuadrilla_id === squadId : r.id === row.id;
      if (!isTarget) return r;
      return {
        ...r,
        [field]: value,
        ...(inferredTurno !== null && inferredTurno !== '' ? { turno: inferredTurno } : {}),
      };
    });
    onChangeRows(updated);
  };

  const handleExcelFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (readOnly) {
      e.target.value = '';
      return;
    }
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const buffer = await file.arrayBuffer();
      const parsed = parseApExcelWorkbook(buffer, { fecha, contratista }, catalogs);
      if (parsed.length === 0) {
        onExcelImportError?.(
          'No se encontraron registros válidos en el archivo Excel. La tabla actual no fue modificada.',
        );
        return;
      }
      onChangeRows(parsed);
      onExcelImportSuccess?.(parsed.length);
    } catch (err) {
      onExcelImportError?.(
        err instanceof Error ? err.message : 'No se pudo leer el archivo Excel.',
      );
    } finally {
      e.target.value = '';
    }
  };

  const inputBaseClass =
    'w-full rounded border bg-white px-2 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#3C5A9F]/25 focus:border-[#3C5A9F] disabled:bg-slate-50 disabled:text-slate-600 disabled:cursor-not-allowed';

  let itemCounter = 0;

  return (
    <section
      className="rounded-xl border shadow-xs overflow-hidden"
      style={{
        backgroundColor: 'var(--pluz-surface)',
        borderColor: 'var(--pluz-border)',
      }}
    >
      {/* Header */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b bg-slate-50/70"
        style={{ borderColor: 'var(--pluz-border)' }}
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <Users className="w-4 h-4 text-[#3C5A9F]" />
          <h3 className="text-sm font-semibold tracking-tight" style={{ color: 'var(--pluz-ink)' }}>
            Personal y Cuadrillas AP
          </h3>
          <span
            className="inline-flex items-center justify-center rounded-full px-2.5 py-0.5 text-xs font-semibold text-white"
            style={{ backgroundColor: 'var(--pluz-primary)' }}
          >
            {squadCount} cuadrillas · {rows.length} personas
          </span>
          {hasUnsavedChanges && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 border border-amber-300">
              Sin guardar
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            aria-label="Cargar archivo Excel AP"
            disabled={readOnly}
            onChange={handleExcelFileChange}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => void downloadApExcelTemplate(catalogs)}
            className="tactile-btn inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            Plantilla AP
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={readOnly}
            className="tactile-btn inline-flex items-center gap-1 rounded-lg border border-emerald-600/30 bg-emerald-50/70 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100/70 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Upload className="w-3.5 h-3.5" />
            Cargar Excel
          </button>

          <button
            type="button"
            onClick={handleAddCuadrilla}
            disabled={readOnly}
            className="tactile-btn inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold text-[#3C5A9F] border-[#3C5A9F]/30 bg-white hover:bg-[#3C5A9F]/5 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Plus className="w-3.5 h-3.5" />
            Cuadrilla
          </button>

          <button
            type="button"
            onClick={handleAddIndividual}
            disabled={readOnly}
            className="tactile-btn inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <UserPlus className="w-3.5 h-3.5 text-slate-500" />
            Personal individual
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="overflow-x-auto">
        {rows.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs" style={{ color: 'var(--pluz-muted)' }}>
            {readOnly ? (
              <>Sin personal AP registrado para esta fecha.</>
            ) : (
              <>
                Sin personal registrado. Usa <strong>+ Cuadrilla</strong>,{' '}
                <strong>+ Personal individual</strong> o carga directamente tu archivo Excel AP.
              </>
            )}
          </div>
        ) : (
          <table className="w-full border-collapse text-left">
            <thead>
              <tr
                className="border-b bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500"
                style={{ borderColor: 'var(--pluz-border)' }}
              >
                <th className="py-2 pl-3 pr-2 w-12">Ítem</th>
                <th className="py-2 px-2 min-w-[105px]">DNI</th>
                <th className="py-2 px-2 min-w-[210px]">Apellidos y Nombres</th>
                <th className="py-2 px-2 min-w-[155px]">Cargo</th>
                <th className="py-2 px-2 min-w-[120px]">Celular</th>
                <th className="py-2 px-2 min-w-[135px]">Unidad</th>
                <th className="py-2 px-2 min-w-[165px]">Actividad</th>
                <th className="py-2 px-2 min-w-[135px]">
                  Horario <span className="text-[#E63946]">*</span>
                </th>
                <th className="py-2 px-2 min-w-[92px]">Turno</th>
                <th className="py-2 px-2 min-w-[150px]">Observación</th>
                <th className="py-2 pl-2 pr-3 w-16 text-right">Acción</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((group, groupIdx) => {
                const isSquad = group.cuadrillaId !== null;
                const rowSpan = isSquad ? group.allRows.length : 1;
                const tintBg = isSquad
                  ? groupIdx % 2 === 0
                    ? 'bg-white'
                    : 'bg-slate-50/50'
                  : 'bg-amber-50/25';

                return group.allRows.map((row, idxInGroup) => {
                  itemCounter += 1;
                  const isFirstOfGroup = idxInGroup === 0;
                  const isLastOfGroup = idxInGroup === group.allRows.length - 1;
                  const missingHorario = row.horario.trim() === '';

                  return (
                    <tr
                      key={row.id}
                      data-row-id={row.id}
                      className={`${tintBg} ${
                        isLastOfGroup ? 'border-b-2 border-slate-200' : 'border-b border-slate-100'
                      }`}
                    >
                      <td
                        className={`py-1.5 pl-3 pr-2 text-xs font-medium tabular-nums text-slate-500 ${
                          isSquad ? 'border-l-4 border-l-[#3C5A9F]/70' : 'border-l-4 border-l-amber-400/80'
                        }`}
                      >
                        <div className="flex flex-col items-start">
                          <span>{itemCounter}</span>
                          {isSquad && isFirstOfGroup && (
                            <span className="text-[10px] font-bold text-[#3C5A9F]">
                              {group.cuadrillaId}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          value={row.dni ?? ''}
                          disabled={readOnly}
                          placeholder="DNI"
                          onChange={(e) => handleFieldChange(row, 'dni', e.target.value)}
                          className={`${inputBaseClass} border-slate-200 tabular-nums`}
                        />
                      </td>

                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          value={row.nombres}
                          disabled={readOnly}
                          placeholder="Apellidos y Nombres"
                          onChange={(e) => handleFieldChange(row, 'nombres', e.target.value)}
                          className={`${inputBaseClass} border-slate-200 ${
                            isSquad && isFirstOfGroup ? 'font-semibold' : ''
                          }`}
                        />
                      </td>

                      <td className="py-1.5 px-2">
                        <select
                          value={row.cargo ?? ''}
                          disabled={readOnly}
                          onChange={(e) => handleFieldChange(row, 'cargo', e.target.value)}
                          className={`${inputBaseClass} border-slate-200`}
                        >
                          <option value="">Seleccionar...</option>
                          {cargoOptions.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                          {row.cargo && !cargoOptions.includes(row.cargo) && (
                            <option value={row.cargo}>{row.cargo}</option>
                          )}
                        </select>
                      </td>

                      {/* Shared cuadrilla columns merged visually via rowSpan */}
                      {(!isSquad || isFirstOfGroup) && (
                        <>
                          <td
                            rowSpan={rowSpan}
                            className="py-1.5 px-2 align-middle border-l border-slate-100"
                          >
                            <input
                              type="text"
                              value={row.celular}
                              disabled={readOnly}
                              placeholder="999 999 999"
                              onChange={(e) => handleFieldChange(row, 'celular', e.target.value)}
                              className={`${inputBaseClass} border-slate-200 tabular-nums`}
                            />
                          </td>

                          <td rowSpan={rowSpan} className="py-1.5 px-2 align-middle">
                            <input
                              type="text"
                              value={row.unidad ?? ''}
                              disabled={readOnly}
                              placeholder="Ej. BUB-795"
                              onChange={(e) => handleFieldChange(row, 'unidad', e.target.value)}
                              className={`${inputBaseClass} border-slate-200 uppercase`}
                            />
                          </td>

                          <td rowSpan={rowSpan} className="py-1.5 px-2 align-middle">
                            <select
                              value={row.actividad}
                              disabled={readOnly}
                              onChange={(e) => handleFieldChange(row, 'actividad', e.target.value)}
                              className={`${inputBaseClass} border-slate-200`}
                            >
                              <option value="">Seleccionar...</option>
                              {actividadOptions.map((act) => (
                                <option key={act} value={act}>
                                  {act}
                                </option>
                              ))}
                              {row.actividad && !actividadOptions.includes(row.actividad) && (
                                <option value={row.actividad}>{row.actividad}</option>
                              )}
                            </select>
                          </td>

                          <td rowSpan={rowSpan} className="py-1.5 px-2 align-middle">
                            <select
                              value={row.horario}
                              disabled={readOnly}
                              aria-invalid={missingHorario}
                              onChange={(e) => handleFieldChange(row, 'horario', e.target.value)}
                              className={`${inputBaseClass} ${
                                missingHorario
                                  ? 'border-[#E63946]/70 bg-red-50/30'
                                  : 'border-slate-200'
                              }`}
                            >
                              <option value="">Seleccionar...</option>
                              {horarioOptions.map((h) => (
                                <option key={h} value={h}>
                                  {h}
                                </option>
                              ))}
                              {row.horario && !horarioOptions.includes(row.horario) && (
                                <option value={row.horario}>{row.horario}</option>
                              )}
                            </select>
                          </td>

                          <td
                            rowSpan={rowSpan}
                            className="py-1.5 px-2 align-middle border-r border-slate-100"
                          >
                            <select
                              value={row.turno ?? ''}
                              disabled={readOnly}
                              onChange={(e) => handleFieldChange(row, 'turno', e.target.value)}
                              className={`${inputBaseClass} border-slate-200`}
                            >
                              <option value="">--</option>
                              <option value="DIA">DIA</option>
                              <option value="NOCHE">NOCHE</option>
                              {row.turno &&
                                row.turno !== 'DIA' &&
                                row.turno !== 'NOCHE' && (
                                  <option value={row.turno}>{row.turno}</option>
                                )}
                            </select>
                          </td>
                        </>
                      )}

                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          value={row.observacion ?? ''}
                          disabled={readOnly}
                          placeholder="Observación"
                          onChange={(e) => handleFieldChange(row, 'observacion', e.target.value)}
                          className={`${inputBaseClass} border-slate-200`}
                        />
                      </td>

                      <td className="py-1.5 pl-1 pr-3 text-right">
                        <div className="inline-flex items-center gap-0.5">
                          {isSquad && isFirstOfGroup && !readOnly && (
                            <button
                              type="button"
                              onClick={() => handleAddMemberToSquad(group.cuadrillaId!, group.leader)}
                              title={`Agregar integrante a cuadrilla ${group.cuadrillaId}`}
                              aria-label={`Agregar integrante a cuadrilla ${group.cuadrillaId}`}
                              className="inline-flex items-center justify-center rounded-md p-1.5 text-[#3C5A9F] hover:bg-[#3C5A9F]/10"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteRow(row.id)}
                            disabled={readOnly}
                            aria-label={`Eliminar fila ${itemCounter}`}
                            className="inline-flex items-center justify-center rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-[#E63946] disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                });
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
};

export default ApSquadsGrid;
