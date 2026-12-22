import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calendar,
  ClipboardPaste,
  Copy,
  Download,
  Loader2,
  Lock,
  RefreshCw,
  Save,
  Upload,
  X,
} from 'lucide-react';
import {
  AP_FRONT_ID,
  CatalogItem,
  ContrataMeta,
  FRONT_CONFIGS,
  FrontType,
  getActiveFrontConfigs,
  getGroupSchema,
  isAutoSsamContrata,
  isDniRequiredForFront,
  isValidDni,
  matchesGroupCatalog,
  normalizeGroup,
  resolveStaffSsam,
  StaffSapDirectory,
  ToastMessage,
  TurnRow,
  UserGroupScope,
  UserSession,
} from '../types/operalog';
import {
  computeFrontVersions,
  getLastTurn,
  getStaffDirectory,
  getTodayIsoDate,
  getTurn,
  isPastIsoDate,
  saveTurn,
  SaveTurnConflictError,
} from '../services/gasClient';
import {
  downloadGeneralExcelTemplate,
  parseGeneralExcelWorkbook,
} from '../utils/excelTemplate';
import {
  downloadApExcelTemplate,
  parseApExcelWorkbook,
} from '../utils/apExcel';
import { FrontGridSection } from './FrontGridSection';
import { ApSquadsGrid } from './ApSquadsGrid';

interface OperationsTabProps {
  user: UserSession;
  catalogs: CatalogItem[];
  contratas?: string[];
  contratasMeta?: ContrataMeta[];
  initialFecha?: string;
  onToast: (toast: Omit<ToastMessage, 'id'>) => void;
  onRowsChange?: (rows: TurnRow[], fecha: string) => void;
}

interface OperationsCacheEntry {
  rows: TurnRow[];
  dirtyFronts: FrontType[];
  frontVersions: Partial<Record<FrontType, string>>;
}

interface ConflictState {
  message: string;
  conflictingFronts: FrontType[];
  serverRows: TurnRow[];
}

const contrataSessionCache = new Map<string, OperationsCacheEntry>();

export function clearOperationsCache(): void {
  contrataSessionCache.clear();
}

function getFrontLabel(frontId: FrontType): string {
  if (frontId === AP_FRONT_ID) return 'Cuadrillas AP';
  return FRONT_CONFIGS.find((f) => f.id === frontId)?.label ?? frontId;
}

export const OperationsTab: React.FC<OperationsTabProps> = ({
  user,
  catalogs,
  contratas = ['ALFA', 'BETA'],
  contratasMeta,
  initialFecha,
  onToast,
  onRowsChange,
}) => {
  const isAdmin = user.rol === 'ADMIN';
  const availableContratas = useMemo(
    () => (contratas.length > 0 ? contratas : ['ALFA', 'BETA']),
    [contratas],
  );

  const [fecha, setFecha] = useState<string>(() => initialFecha ?? getTodayIsoDate());
  const [contratista, setContratista] = useState<string>(() =>
    isAdmin ? availableContratas[0] : user.contratista,
  );
  const initialCacheKey = `${initialFecha ?? getTodayIsoDate()}__${
    isAdmin ? availableContratas[0] : user.contratista
  }`;
  const initialCached = contrataSessionCache.get(initialCacheKey);
  const [rows, setRows] = useState<TurnRow[]>(() => initialCached?.rows ?? []);
  const [dirtyFronts, setDirtyFronts] = useState<Set<FrontType>>(
    () => new Set(initialCached?.dirtyFronts ?? []),
  );
  const [frontVersions, setFrontVersions] = useState<Partial<Record<FrontType, string>>>(
    () => initialCached?.frontVersions ?? {},
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflictState, setConflictState] = useState<ConflictState | null>(null);
  const hydratedKeyRef = useRef<string | null>(
    contrataSessionCache.has(initialCacheKey) ? initialCacheKey : null,
  );
  const [loadingTurn, setLoadingTurn] = useState<boolean>(false);
  const [cloning, setCloning] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [staffSapDirectory, setStaffSapDirectory] = useState<StaffSapDirectory>({});
  const generalFileInputRef = useRef<HTMLInputElement | null>(null);
  const isPastDate = isPastIsoDate(fecha);

  const activeGroup: UserGroupScope = useMemo(() => {
    if (!isAdmin) {
      return normalizeGroup(user.grupo, 'BT');
    }
    return (
      contratasMeta?.find((c) => c.nombre === contratista)?.grupo ??
      normalizeGroup(user.grupo, 'BT')
    );
  }, [isAdmin, user.grupo, contratasMeta, contratista]);

  const groupCatalogs = useMemo(
    () => catalogs.filter((c) => matchesGroupCatalog(c.grupo, activeGroup)),
    [catalogs, activeGroup],
  );

  const activeFronts = useMemo(
    () => getActiveFrontConfigs(catalogs, activeGroup),
    [catalogs, activeGroup],
  );

  const isApSchema = getGroupSchema(activeGroup) === 'AP';

  useEffect(() => {
    let active = true;
    if (!isAutoSsamContrata(contratista)) {
      setStaffSapDirectory({});
      return;
    }
    void getStaffDirectory(contratista)
      .then((dir) => {
        if (active) setStaffSapDirectory(dir);
      })
      .catch(() => {
        if (active) setStaffSapDirectory({});
      });
    return () => {
      active = false;
    };
  }, [contratista]);

  const applyAutoSsam = useCallback(
    (targetRows: TurnRow[], dir: StaffSapDirectory): TurnRow[] => {
      if (!isAutoSsamContrata(contratista) || Object.keys(dir).length === 0) {
        return targetRows;
      }
      return targetRows.map((row) =>
        isDniRequiredForFront(contratista, row.frente)
          ? { ...row, usuario_ssam: resolveStaffSsam(row.dni, dir) }
          : row,
      );
    },
    [contratista],
  );

  // Keep non-admin locked to their contratista
  useEffect(() => {
    if (!isAdmin) {
      setContratista(user.contratista);
    } else if (!availableContratas.includes(contratista)) {
      setContratista(availableContratas[0]);
    }
  }, [isAdmin, user.contratista, availableContratas, contratista]);

  const loadTurn = useCallback(
    async (force = false) => {
      const cacheKey = `${fecha}__${contratista}`;
      if (!force && contrataSessionCache.has(cacheKey)) {
        const cached = contrataSessionCache.get(cacheKey)!;
        hydratedKeyRef.current = cacheKey;
        setRows(cached.rows);
        setDirtyFronts(new Set(cached.dirtyFronts));
        setFrontVersions(cached.frontVersions);
        setSaveError(null);
        setConflictState(null);
        return;
      }
      setLoadingTurn(true);
      try {
        const data = await getTurn(fecha, contratista, user.rol);
        const versions = computeFrontVersions(data);
        contrataSessionCache.set(cacheKey, {
          rows: data,
          dirtyFronts: [],
          frontVersions: versions,
        });
        hydratedKeyRef.current = cacheKey;
        setRows(data);
        setDirtyFronts(new Set());
        setFrontVersions(versions);
        setSaveError(null);
        setConflictState(null);
      } catch (err) {
        onToast({
          type: 'error',
          title: 'Error al cargar turno',
          description: err instanceof Error ? err.message : 'Intente nuevamente.',
        });
      } finally {
        setLoadingTurn(false);
      }
    },
    [fecha, contratista, user.rol, onToast],
  );

  useEffect(() => {
    void loadTurn(false);
  }, [loadTurn]);

  useEffect(() => {
    const cacheKey = `${fecha}__${contratista}`;
    if (hydratedKeyRef.current !== cacheKey) return;
    contrataSessionCache.set(cacheKey, {
      rows,
      dirtyFronts: Array.from(dirtyFronts),
      frontVersions,
    });
    onRowsChange?.(rows, fecha);
  }, [rows, dirtyFronts, frontVersions, fecha, contratista, onRowsChange]);

  useEffect(() => {
    if (dirtyFronts.size === 0 || isPastDate) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [dirtyFronts.size, isPastDate]);

  const rowsByFront = useMemo(() => {
    const grouped = new Map<FrontType, TurnRow[]>();
    for (const cfg of FRONT_CONFIGS) {
      grouped.set(cfg.id, []);
    }
    for (const row of rows) {
      const bucket = grouped.get(row.frente);
      if (bucket) {
        bucket.push(row);
      }
    }
    return grouped;
  }, [rows]);

  const handleFrontRowsChange = useCallback(
    (frontId: FrontType, updatedFrontRows: TurnRow[]) => {
      if (isPastDate) return;
      setRows((prev) => {
        const others = prev.filter((r) => r.frente !== frontId);
        return [...others, ...updatedFrontRows];
      });
      setDirtyFronts((prev) => {
        const next = new Set(prev);
        next.add(frontId);
        return next;
      });
      setSaveError(null);
      setConflictState(null);
    },
    [isPastDate],
  );

  const handleApRowsChange = useCallback(
    (updatedApRows: TurnRow[]) => {
      if (isPastDate) return;
      setRows(updatedApRows);
      setDirtyFronts((prev) => {
        const next = new Set(prev);
        next.add(AP_FRONT_ID);
        return next;
      });
      setSaveError(null);
      setConflictState(null);
    },
    [isPastDate],
  );

  const handleGeneralExcelUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    if (isPastDate) {
      e.target.value = '';
      return;
    }
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const buffer = await file.arrayBuffer();

      if (isApSchema) {
        const parsedAp = parseApExcelWorkbook(
          buffer,
          { fecha, contratista },
          groupCatalogs,
        );
        if (parsedAp.length === 0) {
          onToast({
            type: 'info',
            title: 'Sin datos AP',
            description:
              'El archivo Excel no contenía filas válidas de personal AP. La tabla actual no fue modificada.',
          });
          return;
        }
        handleApRowsChange(parsedAp);
        onToast({
          type: 'success',
          title: 'Excel AP cargado',
          description: `Se cargaron ${parsedAp.length} registros de personal AP.`,
        });
        return;
      }

      const parsedByFront = parseGeneralExcelWorkbook(
        buffer,
        { fecha, contratista },
        groupCatalogs,
        activeGroup,
      );
      const updatedFrontIds = Object.keys(parsedByFront) as FrontType[];

      if (updatedFrontIds.length === 0) {
        onToast({
          type: 'info',
          title: 'Sin tablas con datos',
          description:
            'Ninguna hoja del Excel contenía filas con datos. Las tablas actuales se mantuvieron sin cambios.',
        });
        return;
      }

      setRows((prev) => {
        const preserved = prev.filter((r) => !updatedFrontIds.includes(r.frente));
        const incoming = applyAutoSsam(
          updatedFrontIds.flatMap((frontId) => parsedByFront[frontId] ?? []),
          staffSapDirectory,
        );
        return [...preserved, ...incoming];
      });
      setDirtyFronts((prev) => {
        const next = new Set(prev);
        for (const frontId of updatedFrontIds) {
          next.add(frontId);
        }
        return next;
      });
      setSaveError(null);
      setConflictState(null);

      const summary = updatedFrontIds
        .map((id) => {
          const label = FRONT_CONFIGS.find((f) => f.id === id)?.label ?? id;
          return `${label} (${parsedByFront[id]?.length ?? 0})`;
        })
        .join(', ');

      onToast({
        type: 'success',
        title: 'Plantilla general cargada',
        description: `Se reemplazaron: ${summary}. Las hojas vacías no modificaron sus tablas.`,
      });
    } catch (err) {
      onToast({
        type: 'error',
        title: 'Error al cargar Excel general',
        description:
          err instanceof Error ? err.message : 'No se pudo leer el archivo.',
      });
    } finally {
      e.target.value = '';
    }
  };

  const handleCloneLastTurn = async () => {
    if (isPastDate) {
      onToast({
        type: 'error',
        title: 'Registro bloqueado',
        description: 'No se pueden modificar registros de días anteriores.',
      });
      return;
    }
    setCloning(true);
    try {
      const cloned = await getLastTurn(fecha, contratista);
      if (cloned.length === 0) {
        onToast({
          type: 'info',
          title: 'Sin turno previo',
          description: `No se encontró un turno anterior para ${contratista} antes del ${fecha}.`,
        });
        return;
      }
      setRows(applyAutoSsam(cloned, staffSapDirectory));
      setDirtyFronts((prev) => {
        const next = new Set(prev);
        for (const front of activeFronts) {
          next.add(front.id);
        }
        for (const r of cloned) {
          next.add(r.frente);
        }
        for (const r of rows) {
          next.add(r.frente);
        }
        return next;
      });
      setSaveError(null);
      setConflictState(null);
      onToast({
        type: 'success',
        title: 'Turno clonado',
        description: `Se cargaron ${cloned.length} registros del último turno de ${contratista}.`,
      });
    } catch (err) {
      onToast({
        type: 'error',
        title: 'Error al clonar turno',
        description: err instanceof Error ? err.message : 'Intente nuevamente.',
      });
    } finally {
      setCloning(false);
    }
  };

  const handleReloadClick = () => {
    if (
      dirtyFronts.size > 0 &&
      !window.confirm(
        'Tienes cambios sin guardar. ¿Deseas recargar desde Google Sheets y descartar tus cambios locales?',
      )
    ) {
      return;
    }
    if (isAutoSsamContrata(contratista)) {
      void getStaffDirectory(contratista, { forceRefresh: true })
        .then((dir) => setStaffSapDirectory(dir))
        .catch(() => setStaffSapDirectory({}));
    }
    void loadTurn(true);
  };

  const handleLoadServerChanges = () => {
    if (!conflictState) return;
    const serverRows = conflictState.serverRows;
    setRows(serverRows);
    setFrontVersions(computeFrontVersions(serverRows));
    setDirtyFronts(new Set());
    setConflictState(null);
    setSaveError(null);
    onToast({
      type: 'info',
      title: 'Cambios del servidor cargados',
      description: 'Se cargó la última versión guardada en Google Sheets.',
    });
  };

  const handleSaveTurn = async (options?: { forceOverwrite?: boolean }) => {
    if (isPastDate) {
      onToast({
        type: 'error',
        title: 'Registro bloqueado',
        description: 'No se pueden modificar ni guardar registros de días anteriores.',
      });
      return;
    }
    const nonEmptyRows = rows.filter((r) => {
      const cfg = FRONT_CONFIGS.find((c) => c.id === r.frente);
      const act = cfg?.fixedActivity && r.actividad === cfg.fixedActivity ? '' : r.actividad;
      return (
        r.nombres.trim() !== '' ||
        r.usuario_ssam.trim() !== '' ||
        r.celular.trim() !== '' ||
        act.trim() !== '' ||
        r.skill.trim() !== '' ||
        r.horario.trim() !== '' ||
        String(r.dni ?? '').trim() !== '' ||
        String(r.unidad ?? '').trim() !== ''
      );
    });

    for (const row of nonEmptyRows) {
      const cfg = FRONT_CONFIGS.find((c) => c.id === row.frente);
      if (row.horario.trim() === '') {
        const message = `Falta seleccionar Horario en ${cfg?.label ?? row.frente} (${row.nombres || 'fila sin nombre'}).`;
        setSaveError(message);
        setConflictState(null);
        onToast({
          type: 'error',
          title: 'Campos requeridos incompletos',
          description: message,
        });
        if (typeof document !== 'undefined') {
          const escapedId =
            typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
              ? CSS.escape(row.id)
              : row.id.replace(/"/g, '\\"');
          document
            .querySelector(`tr[data-row-id="${escapedId}"]`)
            ?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        }
        return;
      }
      if (isDniRequiredForFront(contratista, row.frente) && !isValidDni(row.dni)) {
        const cleanDni = String(row.dni ?? '').trim();
        const message =
          cleanDni === ''
            ? `Falta ingresar DNI en ${cfg?.label ?? row.frente} (${row.nombres || 'fila sin nombre'}).`
            : `DNI inválido en ${cfg?.label ?? row.frente} (${row.nombres || 'fila sin nombre'}): debe tener entre 8 y 12 caracteres.`;
        setSaveError(message);
        setConflictState(null);
        onToast({
          type: 'error',
          title: 'Campos requeridos incompletos',
          description: message,
        });
        if (typeof document !== 'undefined') {
          const escapedId =
            typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
              ? CSS.escape(row.id)
              : row.id.replace(/"/g, '\\"');
          document
            .querySelector(`tr[data-row-id="${escapedId}"]`)
            ?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        }
        return;
      }
    }

    setSaving(true);
    try {
      const normalized = applyAutoSsam(
        nonEmptyRows.map((row) => {
          const cfg = FRONT_CONFIGS.find((c) => c.id === row.frente);
          return {
            ...row,
            fecha,
            contratista,
            actividad: cfg?.fixedActivity ?? row.actividad,
            ...(row.dni !== undefined ? { dni: String(row.dni).trim() } : {}),
          };
        }),
        staffSapDirectory,
      );

      const scopedFronts = dirtyFronts.size > 0 ? Array.from(dirtyFronts) : undefined;
      const rowsToSend = scopedFronts
        ? normalized.filter((r) => dirtyFronts.has(r.frente))
        : normalized;

      let expectedFrontVersions: Partial<Record<FrontType, string>> | undefined;
      if (scopedFronts) {
        expectedFrontVersions = {};
        for (const f of scopedFronts) {
          expectedFrontVersions[f] = frontVersions[f] ?? '';
        }
      } else if (Object.keys(frontVersions).length > 0) {
        expectedFrontVersions = { ...frontVersions };
      }

      const res = await saveTurn({
        fecha,
        contratista,
        rows: rowsToSend,
        usuario: user.usuario,
        grupo: activeGroup === 'ALL' ? undefined : activeGroup,
        ...(scopedFronts ? { modifiedFronts: scopedFronts } : {}),
        ...(expectedFrontVersions && Object.keys(expectedFrontVersions).length > 0
          ? { expectedFrontVersions }
          : {}),
        ...(options?.forceOverwrite ? { forceOverwrite: true } : {}),
      });

      const nextRows = Array.isArray(res.rows) ? res.rows : normalized;
      const nextVersions = Array.isArray(res.rows)
        ? computeFrontVersions(res.rows)
        : frontVersions;

      setRows(nextRows);
      setFrontVersions(nextVersions);
      setDirtyFronts(new Set());
      setSaveError(null);
      setConflictState(null);
      onToast({
        type: 'success',
        title: 'Turno guardado',
        description: `${res.savedCount} registros guardados para ${contratista} (${fecha}).`,
      });
    } catch (err) {
      if (err instanceof SaveTurnConflictError) {
        setConflictState({
          message: err.message,
          conflictingFronts: err.conflictingFronts,
          serverRows: err.serverRows,
        });
        setSaveError(null);
        onToast({
          type: 'error',
          title: 'Conflicto al guardar turno',
          description: err.message,
        });
        return;
      }
      const message = err instanceof Error ? err.message : 'Intente nuevamente.';
      setSaveError(message);
      onToast({
        type: 'error',
        title: 'Error al guardar turno',
        description: message,
      });
    } finally {
      setSaving(false);
    }
  };

  const dirtyFrontLabels = useMemo(
    () => Array.from(dirtyFronts).map(getFrontLabel),
    [dirtyFronts],
  );

  const totalCount = rows.length;

  return (
    <div className="space-y-4">
      {/* Top Control Bar */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 shadow-xs"
        style={{
          backgroundColor: 'var(--pluz-surface)',
          borderColor: 'var(--pluz-border)',
        }}
      >
        <div className="flex flex-wrap items-center gap-3">
          {/* Date Picker */}
          <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
            <Calendar className="w-4 h-4 text-slate-400" />
            <span>Fecha:</span>
            <input
              type="date"
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#3C5A9F]/25 focus:border-[#3C5A9F]"
            />
          </label>

          {/* Contratista Selector */}
          <div className="flex items-center gap-2 text-sm font-medium text-slate-700">
            <Building2 className="w-4 h-4 text-slate-400" />
            <span>Contrata:</span>
            {isAdmin ? (
              <select
                aria-label="Seleccionar contratista"
                value={contratista}
                onChange={(e) => setContratista(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#3C5A9F]/25 focus:border-[#3C5A9F]"
              >
                {availableContratas.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            ) : (
              <span className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 px-3 py-1.5 text-sm font-semibold text-slate-700">
                {contratista}
              </span>
            )}
          </div>

          <span className="text-xs font-medium text-slate-500 tabular-nums">
            Total personal: <strong className="text-slate-800">{totalCount}</strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            ref={generalFileInputRef}
            type="file"
            accept={isApSchema ? '.xlsx,.xls,.csv' : '.xlsx,.xls'}
            aria-label="Cargar plantilla Excel general"
            disabled={isPastDate}
            onChange={handleGeneralExcelUpload}
            className="hidden"
          />

          <button
            type="button"
            onClick={() =>
              void (isApSchema
                ? downloadApExcelTemplate(groupCatalogs)
                : downloadGeneralExcelTemplate(groupCatalogs, activeGroup, contratista))
            }
            disabled={loadingTurn || saving}
            className="tactile-btn inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            title={
              isApSchema
                ? 'Descargar plantilla Excel AP con desplegables'
                : 'Descargar plantilla Excel general con todos los frentes activos y desplegables'
            }
          >
            <Download className="w-4 h-4 text-slate-500" />
            <span>{isApSchema ? 'Plantilla AP' : 'Plantilla general'}</span>
          </button>

          <button
            type="button"
            onClick={() => generalFileInputRef.current?.click()}
            disabled={loadingTurn || saving || isPastDate}
            className="tactile-btn inline-flex items-center gap-1.5 rounded-lg border border-emerald-600/30 bg-emerald-50/70 px-3 py-2 text-sm font-semibold text-emerald-700 hover:bg-emerald-100/70 disabled:opacity-50 disabled:cursor-not-allowed"
            title={
              isPastDate
                ? 'Bloqueado para días anteriores'
                : 'Cargar plantilla Excel general (solo reemplaza las hojas con datos)'
            }
          >
            <Upload className="w-4 h-4" />
            <span>Cargar Excel</span>
          </button>

          <button
            type="button"
            onClick={handleReloadClick}
            disabled={loadingTurn || saving}
            className="tactile-btn inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            title="Recargar datos desde Google Sheets"
          >
            <RefreshCw className={`w-4 h-4 ${loadingTurn ? 'animate-spin' : ''}`} />
            <span>Recargar</span>
          </button>

          <button
            type="button"
            onClick={handleCloneLastTurn}
            disabled={cloning || loadingTurn || saving || isPastDate}
            className="tactile-btn inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
            title={isPastDate ? 'Bloqueado para días anteriores' : undefined}
          >
            {cloning ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Copy className="w-4 h-4 text-slate-500" />
            )}
            Clonar último turno
          </button>

          <button
            type="button"
            onClick={() => void handleSaveTurn()}
            disabled={saving || loadingTurn || cloning || isPastDate}
            style={{ backgroundColor: 'var(--pluz-primary)' }}
            className="tactile-btn inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-50 disabled:cursor-not-allowed shadow-xs"
            title={isPastDate ? 'Bloqueado para días anteriores' : undefined}
          >
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            {saving ? 'Guardando...' : 'Guardar Turno'}
          </button>
        </div>
      </div>

      {/* Unsaved Changes Banner */}
      {!isPastDate && dirtyFronts.size > 0 && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs sm:text-sm text-amber-900"
        >
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-700" />
          <p>
            <strong>Cambios sin guardar en:</strong> {dirtyFrontLabels.join(', ')}. Presiona &quot;Guardar Turno&quot; para persistirlos en Google Sheets.
          </p>
        </div>
      )}

      {/* Conflict Banner */}
      {conflictState && (
        <div
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs sm:text-sm text-red-900"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-red-700" />
            <div>
              <p className="font-semibold">
                Conflicto detectado en:{' '}
                {conflictState.conflictingFronts.map(getFrontLabel).join(', ')}
              </p>
              <p className="text-red-800 mt-0.5">{conflictState.message}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleLoadServerChanges}
              disabled={saving}
              className="tactile-btn rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100/60 disabled:opacity-50"
            >
              Cargar cambios del servidor
            </button>
            <button
              type="button"
              onClick={() => void handleSaveTurn({ forceOverwrite: true })}
              disabled={saving}
              className="tactile-btn rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
            >
              Forzar mi guardado
            </button>
          </div>
        </div>
      )}

      {/* Persistent Save / Validation Error Banner */}
      {saveError && !conflictState && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs sm:text-sm text-red-900"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-red-700" />
            <p>{saveError}</p>
          </div>
          <button
            type="button"
            onClick={() => setSaveError(null)}
            aria-label="Cerrar alerta de error"
            className="rounded p-1 text-red-700 hover:bg-red-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Read-only Past Date Banner or Excel Paste Tip Banner */}
      {isPastDate ? (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs sm:text-sm text-amber-900"
        >
          <Lock className="w-4 h-4 mt-0.5 shrink-0 text-amber-700" />
          <p>
            <strong>Registro bloqueado (solo lectura):</strong> No se pueden modificar, importar ni guardar registros de días anteriores ({fecha}).
          </p>
        </div>
      ) : (
        <div
          className="flex items-start gap-3 rounded-xl border px-4 py-3 text-xs sm:text-sm"
          style={{
            backgroundColor: '#EEF2FF',
            borderColor: '#C7D2FE',
            color: '#1E3A8A',
          }}
        >
          <ClipboardPaste className="w-4 h-4 mt-0.5 shrink-0 text-[#3C5A9F]" />
          <p>
            <strong>Pegado rápido desde Excel:</strong> Copia tus filas en Excel y presiona{' '}
            <kbd className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-xs font-semibold border border-indigo-200">
              Ctrl+V
            </kbd>{' '}
            directamente sobre el campo <strong>Nombres</strong> de cualquier bloque para importar múltiples técnicos automáticamente.
          </p>
        </div>
      )}

      {/* Grid Sections: AP unified squad grid vs Standard 7 fronts */}
      {loadingTurn ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border bg-white py-12 text-sm text-slate-500" style={{ borderColor: 'var(--pluz-border)' }}>
          <Loader2 className="w-4 h-4 animate-spin text-[#3C5A9F]" />
          Cargando turno de {contratista} ({fecha})...
        </div>
      ) : isApSchema ? (
        <ApSquadsGrid
          rows={rows}
          fecha={fecha}
          contratista={contratista}
          catalogs={groupCatalogs}
          readOnly={isPastDate}
          hasUnsavedChanges={dirtyFronts.has(AP_FRONT_ID)}
          onChangeRows={handleApRowsChange}
          onExcelImportSuccess={(count) =>
            onToast({
              type: 'success',
              title: 'Excel AP cargado',
              description: `Se cargaron ${count} registros de personal AP.`,
            })
          }
          onExcelImportError={(message) =>
            onToast({
              type: 'error',
              title: 'Error al cargar Excel AP',
              description: message,
            })
          }
        />
      ) : (
        <div className="space-y-4">
          {activeFronts.map((front) => (
            <FrontGridSection
              key={front.id}
              front={front}
              rows={rowsByFront.get(front.id) ?? []}
              fecha={fecha}
              contratista={contratista}
              catalogs={groupCatalogs}
              readOnly={isPastDate}
              hasUnsavedChanges={dirtyFronts.has(front.id)}
              staffSapDirectory={staffSapDirectory}
              onChangeRows={handleFrontRowsChange}
              onPasteSuccess={(count, frontLabel) =>
                onToast({
                  type: 'info',
                  title: 'Filas importadas desde Excel',
                  description: `Se agregaron ${count} registros en ${frontLabel}.`,
                })
              }
              onExcelImportSuccess={(count, frontLabel) =>
                onToast({
                  type: 'success',
                  title: 'Plantilla Excel cargada',
                  description: `Se cargaron ${count} registros en ${frontLabel}.`,
                })
              }
              onExcelImportError={(message, frontLabel) =>
                onToast({
                  type: 'error',
                  title: `Error al cargar Excel (${frontLabel})`,
                  description: message,
                })
              }
            />
          ))}
        </div>
      )}
    </div>
  );
};

export default OperationsTab;
