import React, { useMemo, useState } from 'react';
import { Check, Loader2, Pencil, X } from 'lucide-react';
import {
  groupApRowsByCuadrilla,
  inferTurnoFromHorario,
  matchesGroupCatalog,
  type CatalogItem,
  type EditableTurnField,
  type TurnRow,
} from '../types/operalog';

export interface AdminApTurnsTableProps {
  rows: TurnRow[];
  canEditToday?: boolean;
  catalogs?: CatalogItem[];
  onUpdateCell?: (
    row: TurnRow,
    changes: Partial<Record<EditableTurnField, string>>,
  ) => Promise<void>;
}

type ApEditableField =
  | 'dni'
  | 'nombres'
  | 'cargo'
  | 'celular'
  | 'unidad'
  | 'actividad'
  | 'horario'
  | 'turno'
  | 'observacion';

const SHARED_AP_FIELDS = new Set<ApEditableField>([
  'celular',
  'unidad',
  'actividad',
  'horario',
  'turno',
]);

const AP_FIELD_LABELS: Record<ApEditableField, string> = {
  dni: 'DNI',
  nombres: 'Apellidos y Nombres',
  cargo: 'Cargo',
  celular: 'Celular',
  unidad: 'Unidad',
  actividad: 'Actividad',
  horario: 'Horario',
  turno: 'Turno',
  observacion: 'Observación',
};

export const AdminApTurnsTable: React.FC<AdminApTurnsTableProps> = ({
  rows,
  canEditToday = false,
  catalogs = [],
  onUpdateCell,
}) => {
  const [editingCell, setEditingCell] = useState<{
    rowId: string;
    field: ApEditableField;
  } | null>(null);
  const [draftValue, setDraftValue] = useState<string>('');
  const [savingCell, setSavingCell] = useState<boolean>(false);

  const isEditable = Boolean(canEditToday && onUpdateCell);

  const cargoOptions = useMemo(
    () =>
      catalogs
        .filter((c) => c.activo && c.tipo === 'CARGO' && matchesGroupCatalog(c.grupo, 'AP'))
        .sort((a, b) => a.orden - b.orden)
        .map((c) => c.valor),
    [catalogs],
  );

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

  // Group by contratista first, then by cuadrilla_id
  const groupedByContrata = useMemo(() => {
    const byContrata = new Map<string, TurnRow[]>();
    for (const row of rows) {
      const key = row.contratista || 'SIN CONTRATA';
      let bucket = byContrata.get(key);
      if (!bucket) {
        bucket = [];
        byContrata.set(key, bucket);
      }
      bucket.push(row);
    }
    return Array.from(byContrata.entries()).map(([contratista, cRows]) => ({
      contratista,
      groups: groupApRowsByCuadrilla(cRows),
    }));
  }, [rows]);

  const startEditing = (row: TurnRow, field: ApEditableField) => {
    if (!isEditable || savingCell) return;
    setEditingCell({ rowId: row.id, field });
    setDraftValue(String(row[field] ?? ''));
  };

  const cancelEditing = () => {
    if (savingCell) return;
    setEditingCell(null);
    setDraftValue('');
  };

  const commitEditing = async (row: TurnRow, field: ApEditableField) => {
    if (!onUpdateCell || savingCell) return;
    const trimmed = draftValue.trim();
    const current = String(row[field] ?? '').trim();
    if (trimmed === current) {
      setEditingCell(null);
      return;
    }

    const changes: Partial<Record<EditableTurnField, string>> = { [field]: trimmed };
    if (field === 'horario') {
      const inferred = inferTurnoFromHorario(trimmed);
      if (inferred) {
        changes.turno = inferred;
      }
    }

    setSavingCell(true);
    try {
      const squadId = String(row.cuadrilla_id ?? '').trim();
      const targetRows =
        squadId && SHARED_AP_FIELDS.has(field)
          ? rows.filter(
              (r) =>
                String(r.cuadrilla_id ?? '').trim() === squadId &&
                r.contratista === row.contratista &&
                r.fecha === row.fecha,
            )
          : [row];

      for (const target of targetRows) {
        await onUpdateCell(target, changes);
      }
      setEditingCell(null);
    } finally {
      setSavingCell(false);
    }
  };

  const getSelectOptions = (row: TurnRow, field: ApEditableField): string[] | null => {
    if (field === 'cargo' && cargoOptions.length > 0) {
      const curr = String(row.cargo ?? '');
      return curr && !cargoOptions.includes(curr) ? [...cargoOptions, curr] : cargoOptions;
    }
    if (field === 'actividad' && actividadOptions.length > 0) {
      const curr = String(row.actividad ?? '');
      return curr && !actividadOptions.includes(curr) ? [...actividadOptions, curr] : actividadOptions;
    }
    if (field === 'horario' && horarioOptions.length > 0) {
      const curr = String(row.horario ?? '');
      return curr && !horarioOptions.includes(curr) ? [...horarioOptions, curr] : horarioOptions;
    }
    if (field === 'turno') {
      return ['DIA', 'NOCHE'];
    }
    return null;
  };

  const renderCell = (
    row: TurnRow,
    field: ApEditableField,
    tdClassName: string,
    displayContent: React.ReactNode,
    rowSpan?: number,
  ) => {
    const isEditing = editingCell?.rowId === row.id && editingCell?.field === field;
    const isEditedToday = Boolean(canEditToday && row.admin_edited_fields?.includes(field));
    const label = AP_FIELD_LABELS[field];
    const options = isEditing ? getSelectOptions(row, field) : null;

    return (
      <td
        rowSpan={rowSpan}
        data-admin-edited={isEditedToday ? 'true' : undefined}
        title={
          isEditedToday
            ? `Editado por ${row.updated_by || 'ADMIN'}${isEditable ? ' (clic para editar)' : ''}`
            : isEditable
              ? `Clic para editar ${label}`
              : undefined
        }
        onClick={isEditable && !isEditing ? () => startEditing(row, field) : undefined}
        className={`${tdClassName} ${
          isEditable && !isEditing ? 'group/cell cursor-pointer hover:bg-amber-50/70 transition-colors' : ''
        }`}
        style={isEditedToday ? { backgroundColor: 'rgba(254, 240, 138, 0.72)' } : undefined}
      >
        {isEditing ? (
          <div className="flex items-center gap-1 min-w-[110px]" onClick={(e) => e.stopPropagation()}>
            {options ? (
              <select
                aria-label={`Editar ${label}`}
                autoFocus
                disabled={savingCell}
                value={draftValue}
                onChange={(e) => setDraftValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void commitEditing(row, field);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    cancelEditing();
                  }
                }}
                className="w-full px-1.5 py-1 text-xs rounded border bg-white outline-none"
                style={{ borderColor: 'var(--pluz-primary)', color: 'var(--pluz-ink)' }}
              >
                <option value="">—</option>
                {options.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                aria-label={`Editar ${label}`}
                autoFocus
                disabled={savingCell}
                value={draftValue}
                onChange={(e) => setDraftValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void commitEditing(row, field);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    cancelEditing();
                  }
                }}
                className="w-full px-1.5 py-1 text-xs rounded border bg-white outline-none"
                style={{ borderColor: 'var(--pluz-primary)', color: 'var(--pluz-ink)' }}
              />
            )}
            <button
              type="button"
              aria-label={`Guardar ${label}`}
              disabled={savingCell}
              onClick={() => void commitEditing(row, field)}
              className="p-1 rounded bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {savingCell ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
            </button>
            <button
              type="button"
              aria-label={`Cancelar edición de ${label}`}
              disabled={savingCell}
              onClick={cancelEditing}
              className="p-1 rounded border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-1">
            <div className="min-w-0">{displayContent}</div>
            {isEditable && (
              <Pencil className="w-3 h-3 text-slate-400 opacity-0 group-hover/cell:opacity-100 shrink-0 transition-opacity" />
            )}
          </div>
        )}
      </td>
    );
  };

  let itemCounter = 0;

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left border-collapse text-xs">
        <thead>
          <tr
            className="border-b text-[11px] font-semibold uppercase tracking-wider"
            style={{
              backgroundColor: 'var(--pluz-bg)',
              borderColor: 'var(--pluz-border)',
              color: 'var(--pluz-muted)',
            }}
          >
            <th className="py-2.5 px-2.5">Contratista</th>
            <th className="py-2.5 px-2">Ítem</th>
            <th className="py-2.5 px-2.5">DNI</th>
            <th className="py-2.5 px-2.5">Apellidos y Nombres</th>
            <th className="py-2.5 px-2.5">Cargo</th>
            <th className="py-2.5 px-2.5">Celular</th>
            <th className="py-2.5 px-2.5">Unidad</th>
            <th className="py-2.5 px-2.5">Actividad</th>
            <th className="py-2.5 px-2.5">Horario</th>
            <th className="py-2.5 px-2.5">Turno</th>
            <th className="py-2.5 px-2.5">Observación</th>
          </tr>
        </thead>
        <tbody>
          {groupedByContrata.map(({ contratista, groups }) =>
            groups.map((group, groupIdx) => {
              const isSquad = group.cuadrillaId !== null;
              const rowSpan = isSquad ? group.allRows.length : 1;
              const tintBg = isSquad
                ? groupIdx % 2 === 0
                  ? 'bg-white'
                  : 'bg-slate-50/50'
                : 'bg-amber-50/25';

              return group.allRows.map((row, idxInGroup) => {
                itemCounter += 1;
                const isFirst = idxInGroup === 0;
                const isLast = idxInGroup === group.allRows.length - 1;
                const turnoVal = row.turno || inferTurnoFromHorario(row.horario || '');

                return (
                  <tr
                    key={row.id}
                    className={`${tintBg} ${
                      isLast ? 'border-b-2 border-slate-200' : 'border-b border-slate-100'
                    }`}
                  >
                    <td
                      className={`py-2 px-2.5 font-semibold ${
                        isSquad ? 'border-l-4 border-l-[#3C5A9F]/70' : 'border-l-4 border-l-amber-400/80'
                      }`}
                      style={{ color: 'var(--pluz-primary)' }}
                    >
                      {contratista}
                    </td>

                    <td className="py-2 px-2 tabular-nums text-slate-500">
                      <div className="flex items-center gap-1">
                        <span>{itemCounter}</span>
                        {isSquad && isFirst && (
                          <span className="rounded bg-[#3C5A9F]/10 px-1 py-0.5 text-[10px] font-bold text-[#3C5A9F]">
                            {group.cuadrillaId}
                          </span>
                        )}
                      </div>
                    </td>

                    {renderCell(
                      row,
                      'dni',
                      'py-2 px-2.5 font-mono',
                      <span style={{ color: 'var(--pluz-muted)' }}>{row.dni || '—'}</span>,
                    )}

                    {renderCell(
                      row,
                      'nombres',
                      `py-2 px-2.5 ${isSquad && isFirst ? 'font-semibold' : 'font-medium'}`,
                      <span style={{ color: 'var(--pluz-ink)' }}>{row.nombres || '—'}</span>,
                    )}

                    {renderCell(
                      row,
                      'cargo',
                      'py-2 px-2.5',
                      <span
                        className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                          isSquad && isFirst
                            ? 'bg-indigo-50 text-[#3C5A9F]'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {row.cargo || '—'}
                      </span>,
                    )}

                    {(!isSquad || isFirst) && (
                      <>
                        {renderCell(
                          row,
                          'celular',
                          'py-2 px-2.5 font-mono align-middle border-l border-slate-100',
                          <span style={{ color: 'var(--pluz-muted)' }}>{row.celular || '—'}</span>,
                          rowSpan,
                        )}

                        {renderCell(
                          row,
                          'unidad',
                          'py-2 px-2.5 font-mono font-semibold align-middle',
                          <span style={{ color: 'var(--pluz-ink)' }}>{row.unidad || '—'}</span>,
                          rowSpan,
                        )}

                        {renderCell(
                          row,
                          'actividad',
                          'py-2 px-2.5 align-middle font-medium',
                          <span style={{ color: 'var(--pluz-ink)' }}>{row.actividad || '—'}</span>,
                          rowSpan,
                        )}

                        {renderCell(
                          row,
                          'horario',
                          'py-2 px-2.5 align-middle',
                          row.horario ? (
                            <span
                              className="inline-block px-2 py-0.5 rounded text-xs font-medium"
                              style={{
                                backgroundColor: 'rgba(60, 90, 159, 0.08)',
                                color: 'var(--pluz-primary)',
                              }}
                            >
                              {row.horario}
                            </span>
                          ) : (
                            <span className="font-semibold text-[#E63946]">Sin horario</span>
                          ),
                          rowSpan,
                        )}

                        {renderCell(
                          row,
                          'turno',
                          'py-2 px-2.5 align-middle border-r border-slate-100',
                          turnoVal ? (
                            <span
                              className={`inline-block px-2 py-0.5 rounded text-[11px] font-bold ${
                                turnoVal === 'NOCHE'
                                  ? 'bg-indigo-900 text-white'
                                  : 'bg-amber-100 text-amber-900'
                              }`}
                            >
                              {turnoVal}
                            </span>
                          ) : (
                            <span>—</span>
                          ),
                          rowSpan,
                        )}
                      </>
                    )}

                    {renderCell(
                      row,
                      'observacion',
                      'py-2 px-2.5',
                      <span style={{ color: 'var(--pluz-muted)' }}>{row.observacion || '—'}</span>,
                    )}
                  </tr>
                );
              });
            }),
          )}
        </tbody>
      </table>
    </div>
  );
};

export default AdminApTurnsTable;
