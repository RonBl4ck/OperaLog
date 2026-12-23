/**
 * OperaLog - Backend Google Apps Script para Google Sheets
 * Hojas requeridas: Turnos_Capacidad, Catalogos, Usuarios_Contratas, Auditoria_Cambios
 * Hoja histórica (auto-creada al archivar): Turnos_Historico
 */

const SHEETS = {
  TURNOS: 'Turnos_Capacidad',
  HISTORICO: 'Turnos_Historico',
  CATALOGOS: 'Catalogos',
  USUARIOS: 'Usuarios_Contratas',
  AUDITORIA: 'Auditoria_Cambios',
  SUP_PERFILES: 'Sup_Perfiles',
  SUP_PROGRAMACION: 'Sup_Programacion',
  SUP_GUARDIAS: 'Sup_Guardias',
  SUP_CONFIG: 'Sup_Config',
  MAESTRO_PERSONAL: 'Maestro_Personal',
};

const SUP_PERFILES_HEADERS = [
  'id',
  'nombre',
  'nombre_completo',
  'codigo_sap',
  'celular',
  'grupo',
  'roles',
  'empresas',
  'orden',
  'activo',
  'updated_at',
];

const SUP_PROGRAMACION_HEADERS = [
  'mes',
  'grupo',
  'supervisor_id',
  'turnos_json',
  'updated_at',
  'updated_by',
];

const SUP_GUARDIAS_HEADERS = [
  'fecha',
  'grupo',
  'referible_ids',
  'referible_horario',
  'coordinacion_ids',
  'coordinacion_horario',
  'updated_at',
  'updated_by',
];

const SUP_CONFIG_HEADERS = ['clave', 'valor', 'descripcion'];
const SUP_CONFIG_DEFAULT_ROWS = [
  ['SUP_VIEW_PASSWORD', 'ver2026', 'Clave nivel 1: Ver mes completo y exportar RRHH'],
  ['SUP_PLANNER_PASSWORD', 'plan2026', 'Clave nivel 2: Planificador editable y gestion de perfiles'],
];

const ARCHIVE_RETENTION_DAYS = 7;
const ARCHIVE_CHUNK_SIZE = 45000;
const ARCHIVE_BASE_HEADERS = [
  'fecha',
  'contratista',
  'grupo',
  'total_filas',
  'headers_json',
  'archived_at',
  'payload_json',
  'payload_json_2',
];

const EDITABLE_TURN_FIELDS = [
  'frente',
  'nombres',
  'usuario_ssam',
  'celular',
  'actividad',
  'skill',
  'horario',
  'dni',
  'cargo',
  'unidad',
  'turno',
  'observacion',
];

const EXTRA_AP_COLUMNS = [
  'dni',
  'cargo',
  'unidad',
  'turno',
  'observacion',
  'cuadrilla_id',
];

function parseAdminEditedFieldsList(raw) {
  const tokens = String(raw || '')
    .split(/[,;|]+/)
    .map(t => t.trim().toLowerCase())
    .filter(t => EDITABLE_TURN_FIELDS.indexOf(t) !== -1);
  const unique = [];
  tokens.forEach(t => {
    if (unique.indexOf(t) === -1) {
      unique.push(t);
    }
  });
  return unique;
}

function jsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function getSheet(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(name);
  if (!sheet) throw new Error('Hoja no encontrada: ' + name);
  return sheet;
}

function getOrCreateSheet(name, headers) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    if (headers && headers.length > 0) {
      const range = sheet.getRange(1, 1, 1, headers.length);
      range.setValues([headers]);
      if (typeof range.setFontWeight === 'function') {
        range.setFontWeight('bold');
      }
    }
  } else {
    const isEmpty = typeof sheet.getLastRow === 'function'
      ? sheet.getLastRow() === 0
      : sheet.getDataRange().getValues().length === 0;
    if (isEmpty && headers && headers.length > 0) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    }
  }
  return sheet;
}

function getOrCreateSupConfigSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEETS.SUP_CONFIG);
  if (!sheet) {
    sheet = ss.insertSheet(SHEETS.SUP_CONFIG);
    const initialRows = [SUP_CONFIG_HEADERS].concat(SUP_CONFIG_DEFAULT_ROWS);
    sheet.getRange(1, 1, initialRows.length, SUP_CONFIG_HEADERS.length).setValues(initialRows);
  } else {
    const existing = sheet.getDataRange().getValues();
    if (existing.length === 0) {
      const initialRows = [SUP_CONFIG_HEADERS].concat(SUP_CONFIG_DEFAULT_ROWS);
      sheet.getRange(1, 1, initialRows.length, SUP_CONFIG_HEADERS.length).setValues(initialRows);
    }
  }
  return sheet;
}

function getSupConfigPasswords() {
  getOrCreateSupConfigSheet();
  const rows = sheetToObjects(SHEETS.SUP_CONFIG);
  const configMap = {};
  rows.forEach(r => {
    const key = String(r.clave || '').trim().toUpperCase();
    const val = String(r.valor || '').trim();
    if (key) configMap[key] = val;
  });

  let props = null;
  if (typeof PropertiesService !== 'undefined' && PropertiesService && typeof PropertiesService.getScriptProperties === 'function') {
    props = PropertiesService.getScriptProperties();
  }

  const plannerPwd =
    configMap.SUP_PLANNER_PASSWORD ||
    (props ? String(props.getProperty('SUP_PLANNER_PASSWORD') || '').trim() : '');
  const viewPwd =
    configMap.SUP_VIEW_PASSWORD ||
    (props ? String(props.getProperty('SUP_VIEW_PASSWORD') || '').trim() : '');

  return {
    plannerPassword: plannerPwd,
    viewPassword: viewPwd,
  };
}

function resolveSupAccessLevel(password) {
  const clean = String(password || '').trim();
  if (!clean) return null;
  const passwords = getSupConfigPasswords();
  if (passwords.plannerPassword && clean === passwords.plannerPassword) return 'PLANNER';
  if (passwords.viewPassword && clean === passwords.viewPassword) return 'VIEW_MONTH';
  return null;
}

function parseCsvList(raw) {
  if (Array.isArray(raw)) {
    return raw.map(v => String(v || '').trim()).filter(Boolean);
  }
  return String(raw || '')
    .split(/[,;|]+/)
    .map(v => v.trim())
    .filter(Boolean);
}

function mapSupProfileRow(row) {
  const roles = parseCsvList(row.roles).map(r => r.toUpperCase());
  return {
    id: String(row.id || '').trim(),
    nombre: String(row.nombre || '').trim(),
    nombre_completo: String(row.nombre_completo || row.nombre || '').trim(),
    codigo_sap: String(row.codigo_sap || '').trim(),
    celular: String(row.celular || '').trim(),
    grupo: normalizeGroup(row.grupo, 'BT'),
    roles: roles.length > 0 ? roles : ['INSPECTOR'],
    empresas: parseCsvList(row.empresas),
    orden: Number(row.orden) || 1,
    activo: String(row.activo || 'TRUE').trim().toUpperCase() === 'TRUE',
    updated_at: String(row.updated_at || '').trim(),
  };
}

function listMonthKeysBetween(startIso, endIso) {
  const months = [];
  if (!startIso || !endIso) return months;
  const sParts = startIso.split('-').map(Number);
  const eParts = endIso.split('-').map(Number);
  let y = sParts[0];
  let m = sParts[1];
  const endY = eParts[0];
  const endM = eParts[1];
  let guard = 0;
  while ((y < endY || (y === endY && m <= endM)) && guard < 24) {
    months.push(y + '-' + (m < 10 ? '0' + m : String(m)));
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
    guard++;
  }
  return months;
}

function loadSupScheduleForRange(fechaInicio, fechaFin, targetGrupo) {
  getOrCreateSheet(SHEETS.SUP_PERFILES, SUP_PERFILES_HEADERS);
  getOrCreateSheet(SHEETS.SUP_PROGRAMACION, SUP_PROGRAMACION_HEADERS);
  getOrCreateSheet(SHEETS.SUP_GUARDIAS, SUP_GUARDIAS_HEADERS);

  const allProfiles = sheetToObjects(SHEETS.SUP_PERFILES)
    .map(mapSupProfileRow)
    .filter(p => p.id && matchesGroup(p.grupo, targetGrupo))
    .sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre));

  const monthKeys = listMonthKeysBetween(fechaInicio, fechaFin);
  const progRows = sheetToObjects(SHEETS.SUP_PROGRAMACION).filter(r => {
    const rowMes = String(r.mes || '').trim();
    const rowGrupo = normalizeGroup(r.grupo, 'BT');
    return monthKeys.indexOf(rowMes) !== -1 && matchesGroup(rowGrupo, targetGrupo);
  });

  const entriesBySupDate = {};
  progRows.forEach(r => {
    const supId = String(r.supervisor_id || '').trim();
    if (!supId) return;
    let parsed = {};
    try {
      parsed = JSON.parse(r.turnos_json || '{}') || {};
    } catch (_) {
      parsed = {};
    }
    Object.keys(parsed).forEach(dateIso => {
      if (dateIso < fechaInicio || dateIso > fechaFin) return;
      const val = parsed[dateIso];
      if (typeof val === 'string') {
        entriesBySupDate[supId + '__' + dateIso] = { shift: val };
      } else if (val && typeof val === 'object') {
        entriesBySupDate[supId + '__' + dateIso] = {
          shift: String(val.shift || '').trim(),
          ...(Array.isArray(val.empresas) ? { empresas: val.empresas } : {}),
        };
      }
    });
  });

  const guardiasByDate = {};
  sheetToObjects(SHEETS.SUP_GUARDIAS).forEach(r => {
    const f = normalizeDateValue(r.fecha);
    const g = normalizeGroup(r.grupo, 'BT');
    if (!f || f < fechaInicio || f > fechaFin) return;
    if (!matchesGroup(g, targetGrupo)) return;
    guardiasByDate[f] = {
      fecha: f,
      grupo: g,
      referible_ids: parseCsvList(r.referible_ids),
      referible_horario: String(r.referible_horario || '19:00 - 07:00').trim(),
      coordinacion_ids: parseCsvList(r.coordinacion_ids),
      coordinacion_horario: String(r.coordinacion_horario || '07:00 - 19:00').trim(),
      updated_at: String(r.updated_at || '').trim(),
      updated_by: String(r.updated_by || '').trim(),
    };
  });

  return {
    profiles: allProfiles,
    entriesBySupDate: entriesBySupDate,
    guardiasByDate: guardiasByDate,
  };
}

function getOptionalSheet(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss ? ss.getSheetByName(name) : null;
}

function normalizeStaffDniKey(raw) {
  const clean = String(raw || '').trim().toUpperCase();
  if (!clean) return '';
  if (/^\d+$/.test(clean) && clean.length < 8) {
    return '00000000'.slice(clean.length) + clean;
  }
  return clean;
}

function stripNumericLeadingZeros(raw) {
  const clean = String(raw || '').trim();
  if (/^\d+$/.test(clean)) {
    return clean.replace(/^0+/, '') || '0';
  }
  return '';
}

function lookupStaffSap(dni, staffLookup) {
  const clean = String(dni || '').trim().toUpperCase();
  if (!clean || !staffLookup) return '';
  const map = staffLookup.map || {};
  if (Object.prototype.hasOwnProperty.call(map, clean) && map[clean]) {
    return map[clean];
  }
  if (/^\d+$/.test(clean)) {
    const canonical = normalizeStaffDniKey(clean);
    if (canonical && Object.prototype.hasOwnProperty.call(map, canonical) && map[canonical]) {
      return map[canonical];
    }
    const stripped = stripNumericLeadingZeros(clean);
    const numericMap = staffLookup.numericMap || {};
    if (stripped && Object.prototype.hasOwnProperty.call(numericMap, stripped) && numericMap[stripped]) {
      return numericMap[stripped];
    }
  }
  return '';
}

function loadStaffSapMap(contratista) {
  const sheet = getOptionalSheet(SHEETS.MAESTRO_PERSONAL);
  if (!sheet) {
    return { exists: false, map: {}, numericMap: {} };
  }
  const range = sheet.getDataRange();
  const data = range.getValues();
  if (!data || data.length < 2) {
    return { exists: true, map: {}, numericMap: {} };
  }
  const displayData = typeof range.getDisplayValues === 'function'
    ? range.getDisplayValues()
    : null;
  const headers = data[0].map(h => String(h || '').trim().toLowerCase().replace(/\s+/g, '_'));
  const dniIdx = headers.indexOf('dni');
  const sapIdx = headers.indexOf('usuario_sap') !== -1
    ? headers.indexOf('usuario_sap')
    : headers.indexOf('usuario_ssam');
  const contrataIdx = headers.indexOf('contratista');
  const activoIdx = headers.indexOf('activo');

  if (dniIdx === -1 || sapIdx === -1) {
    return { exists: true, map: {}, numericMap: {} };
  }

  const targetContrata = String(contratista || '').trim().toUpperCase();
  const map = {};
  const numericMap = {};
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (activoIdx !== -1 && String(row[activoIdx] || '').trim().toUpperCase() === 'FALSE') {
      continue;
    }
    if (contrataIdx !== -1 && targetContrata) {
      const rowContrata = String(row[contrataIdx] || '').trim().toUpperCase();
      if (rowContrata && rowContrata !== targetContrata) {
        continue;
      }
    }
    const displayDni = displayData && displayData[i] ? String(displayData[i][dniIdx] || '').trim() : '';
    const rawDni = displayDni || String(row[dniIdx] || '').trim();
    const canonicalDni = normalizeStaffDniKey(rawDni);
    const cleanSap = String(row[sapIdx] || '').trim();
    if (canonicalDni && cleanSap && !Object.prototype.hasOwnProperty.call(map, canonicalDni)) {
      map[canonicalDni] = cleanSap;
    }
    const stripped = stripNumericLeadingZeros(rawDni);
    if (stripped && cleanSap && !Object.prototype.hasOwnProperty.call(numericMap, stripped)) {
      numericMap[stripped] = cleanSap;
    }
  }
  return { exists: true, map, numericMap };
}

function getOrCreateArchiveSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEETS.HISTORICO);
  if (!sheet) {
    sheet = ss.insertSheet(SHEETS.HISTORICO);
    sheet.getRange(1, 1, 1, ARCHIVE_BASE_HEADERS.length).setValues([ARCHIVE_BASE_HEADERS]);
  }
  return sheet;
}

function getCutoffDateIso(retentionDays) {
  const days = typeof retentionDays === 'number' && retentionDays >= 1
    ? Math.floor(retentionDays)
    : ARCHIVE_RETENTION_DAYS;
  const cutoff = new Date(Date.now() - days * 86400000);
  return Utilities.formatDate(cutoff, getEffectiveTimeZone(), 'yyyy-MM-dd');
}

function splitIntoChunks(text, chunkSize) {
  const str = String(text || '');
  const size = typeof chunkSize === 'number' && chunkSize >= 100
    ? Math.floor(chunkSize)
    : ARCHIVE_CHUNK_SIZE;
  if (str.length === 0) return [''];
  const chunks = [];
  for (let i = 0; i < str.length; i += size) {
    chunks.push(str.slice(i, i + size));
  }
  return chunks;
}

function getArchivePayloadColIndices(archiveHeaders) {
  const cols = [];
  archiveHeaders.forEach((h, idx) => {
    const name = String(h || '').trim();
    if (name === 'payload_json') {
      cols.push({ order: 1, idx });
    } else if (/^payload_json_(\d+)$/.test(name)) {
      const m = /^payload_json_(\d+)$/.exec(name);
      cols.push({ order: Number(m[1]), idx });
    }
  });
  cols.sort((a, b) => a.order - b.order);
  return cols.map(c => c.idx);
}

function serializeTurnRowsCompact(rawRows, headers) {
  const compactHeaders = headers.filter(h => h !== 'fecha' && h !== 'contratista');
  const headerIndices = compactHeaders.map(h => headers.indexOf(h));
  const compactRows = rawRows.map(row => {
    const arr = headerIndices.map(colIdx => {
      const val = colIdx !== -1 && colIdx < row.length ? row[colIdx] : '';
      if (val instanceof Date) {
        return val.toISOString();
      }
      return val !== undefined && val !== null ? String(val).trim() : '';
    });
    while (arr.length > 0 && arr[arr.length - 1] === '') {
      arr.pop();
    }
    return arr;
  });
  return {
    compactHeaders,
    payload: JSON.stringify(compactRows),
  };
}

function deserializeArchiveRow(archiveRow, archiveHeaders, contrataGroupMap) {
  const fechaColIdx = archiveHeaders.indexOf('fecha');
  const contrataColIdx = archiveHeaders.indexOf('contratista');
  const grupoColIdx = archiveHeaders.indexOf('grupo');
  const headersJsonColIdx = archiveHeaders.indexOf('headers_json');
  const payloadColIndices = getArchivePayloadColIndices(archiveHeaders);

  const fecha = fechaColIdx !== -1 ? normalizeDateValue(archiveRow[fechaColIdx]) : '';
  const contratista = contrataColIdx !== -1 ? String(archiveRow[contrataColIdx] || '').trim() : '';
  const rowGrupo = grupoColIdx !== -1 ? String(archiveRow[grupoColIdx] || '').trim() : '';
  const headersRaw = headersJsonColIdx !== -1 ? String(archiveRow[headersJsonColIdx] || '').trim() : '[]';
  const payloadStr = payloadColIndices
    .map(idx => (idx < archiveRow.length && archiveRow[idx] !== undefined && archiveRow[idx] !== null
      ? String(archiveRow[idx])
      : ''))
    .join('');

  if (!payloadStr) return [];

  const compactHeaders = JSON.parse(headersRaw);
  const compactRows = JSON.parse(payloadStr);
  if (!Array.isArray(compactHeaders) || !Array.isArray(compactRows)) return [];

  return compactRows.map(arr => {
    const obj = {
      fecha: fecha,
      contratista: contratista,
    };
    compactHeaders.forEach((h, i) => {
      const val = Array.isArray(arr) && i < arr.length && arr[i] !== undefined && arr[i] !== null
        ? String(arr[i]).trim()
        : '';
      obj[h] = val;
    });
    obj.grupo = normalizeGroup(obj.grupo || rowGrupo, contrataGroupMap[contratista] || 'BT');
    obj.admin_edited_fields = parseAdminEditedFieldsList(obj.admin_edited_fields);
    return obj;
  });
}

function readArchivedTurns(filterOpts, contrataGroupMap, skipKeys) {
  const archiveSheet = getOptionalSheet(SHEETS.HISTORICO);
  if (!archiveSheet) return [];
  const data = archiveSheet.getDataRange().getValues();
  if (data.length < 2) return [];

  const archiveHeaders = data[0].map(h => String(h || '').trim());
  const fechaColIdx = archiveHeaders.indexOf('fecha');
  const contrataColIdx = archiveHeaders.indexOf('contratista');
  const grupoColIdx = archiveHeaders.indexOf('grupo');
  if (fechaColIdx === -1 || contrataColIdx === -1) return [];

  const fechaExact = filterOpts.fecha || '';
  const fechaInicio = filterOpts.fechaInicio || '';
  const fechaFin = filterOpts.fechaFin || '';
  const fechaBefore = filterOpts.fechaBefore || '';
  const contratista = filterOpts.contratista || '';
  const rol = filterOpts.rol || 'CONTRATA';
  const targetGrupo = filterOpts.targetGrupo || 'ALL';

  const result = [];
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    const rowFecha = normalizeDateValue(row[fechaColIdx]);
    const rowContrata = String(row[contrataColIdx] || '').trim();
    if (!rowFecha || !rowContrata) continue;

    if (skipKeys && skipKeys[rowFecha + '||' + rowContrata]) continue;
    if (fechaExact && rowFecha !== fechaExact) continue;
    if (fechaInicio && rowFecha < fechaInicio) continue;
    if (fechaFin && rowFecha > fechaFin) continue;
    if (fechaBefore && rowFecha >= fechaBefore) continue;
    if (!(rol === 'ADMIN' && (contratista === 'ALL' || !contratista))) {
      if (rowContrata !== contratista) continue;
    }

    const rowGrupo = grupoColIdx !== -1
      ? normalizeGroup(row[grupoColIdx], contrataGroupMap[rowContrata] || 'BT')
      : normalizeGroup('', contrataGroupMap[rowContrata] || 'BT');
    if (targetGrupo !== 'ALL' && !matchesGroup(rowGrupo, targetGrupo)) continue;

    const deserialized = deserializeArchiveRow(row, archiveHeaders, contrataGroupMap);
    deserialized.forEach(item => {
      if (targetGrupo === 'ALL' || matchesGroup(item.grupo, targetGrupo)) {
        result.push(item);
      }
    });
  }
  return result;
}

function getEffectiveTimeZone() {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (ss && typeof ss.getSpreadsheetTimeZone === 'function') {
      const tz = ss.getSpreadsheetTimeZone();
      if (tz) return tz;
    }
  } catch (e) {
    // Fallback a Script TimeZone
  }
  return Session.getScriptTimeZone();
}

function normalizeDateValue(val) {
  if (val instanceof Date) {
    return Utilities.formatDate(val, getEffectiveTimeZone(), 'yyyy-MM-dd');
  }
  return val !== undefined && val !== null ? String(val).trim() : '';
}

function normalizeUpdatedAt(val) {
  if (val instanceof Date) {
    return val.toISOString();
  }
  return val !== undefined && val !== null ? String(val).trim() : '';
}

function rawRowToTurnObject(row, headers, contrataGroupMap) {
  const obj = {};
  headers.forEach((h, i) => {
    const val = row[i];
    if (val instanceof Date) {
      obj[h] = h === 'fecha'
        ? Utilities.formatDate(val, getEffectiveTimeZone(), 'yyyy-MM-dd')
        : val.toISOString();
    } else {
      obj[h] = val !== undefined && val !== null ? String(val).trim() : '';
    }
  });
  obj.fecha = normalizeDateValue(obj.fecha);
  obj.grupo = normalizeGroup(obj.grupo, contrataGroupMap[obj.contratista] || 'BT');
  obj.admin_edited_fields = parseAdminEditedFieldsList(obj.admin_edited_fields);
  return obj;
}

function parseGroups(raw, fallback) {
  const upper = String(raw || '').trim().toUpperCase();
  if (!upper) {
    return fallback === 'ALL' ? ['ALL'] : [fallback || 'BT'];
  }
  const tokens = upper
    .split(/[,;|]+/)
    .map(t => t.trim())
    .filter(Boolean);
  if (tokens.indexOf('ALL') !== -1) {
    return ['ALL'];
  }
  const valid = [];
  tokens.forEach(t => {
    if (valid.indexOf(t) === -1) {
      valid.push(t);
    }
  });
  if (valid.length > 0) return valid;
  return fallback === 'ALL' ? ['ALL'] : [fallback || 'BT'];
}

function normalizeGroup(raw, fallback) {
  const upper = String(raw || '').trim().toUpperCase();
  return upper.length > 0 ? upper : (fallback || 'BT');
}

function matchesGroup(itemGrupo, targetGrupo) {
  if (!targetGrupo || targetGrupo === 'ALL') return true;
  const normalizedItem = normalizeGroup(itemGrupo, 'BT');
  if (normalizedItem === 'ALL') return true;
  const allowed = parseGroups(targetGrupo, 'ALL');
  if (allowed.indexOf('ALL') !== -1) return true;
  return allowed.indexOf(normalizedItem) !== -1;
}

function buildContrataGroupMap(users) {
  const map = {};
  users.forEach(u => {
    if (u.rol === 'CONTRATA' && u.contratista) {
      map[u.contratista] = normalizeGroup(u.grupo, 'BT');
    }
  });
  return map;
}

function mapCatalogRow(c) {
  const tipo = String(c.tipo || '').trim().toUpperCase();
  return {
    tipo: tipo,
    frente: c.frente,
    valor: c.valor,
    orden: Number(c.orden) || 1,
    activo: String(c.activo).toUpperCase() === 'TRUE',
    grupo: normalizeGroup(c.grupo, tipo === 'HORARIO' ? 'ALL' : 'BT'),
  };
}

function sheetToObjects(sheetName) {
  const sheet = getSheet(sheetName);
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  const headers = values[0].map(h => String(h).trim());
  return values.slice(1).map(row => {
    const obj = {};
    headers.forEach((h, i) => {
      const val = row[i];
      if (val instanceof Date) {
        obj[h] = h === 'fecha'
          ? Utilities.formatDate(val, getEffectiveTimeZone(), 'yyyy-MM-dd')
          : val.toISOString();
      } else {
        obj[h] = val !== undefined && val !== null ? String(val).trim() : '';
      }
    });
    return obj;
  });
}

function doGet(e) {
  let lock = null;
  let hasLock = false;
  try {
    const action = (e.parameter.action || '').trim();

    if (action === 'getTurn' || action === 'getTurnsRange' || action === 'getLastTurn') {
      lock = LockService.getScriptLock();
      hasLock = lock.tryLock(5000);
    }

    if (action === 'listUsers') {
      const users = sheetToObjects(SHEETS.USUARIOS)
        .filter(u => String(u.activo).toUpperCase() === 'TRUE')
        .map(u => {
          const allowed = parseGroups(u.grupo, u.rol === 'ADMIN' ? 'ALL' : 'BT');
          const grupoValue = u.rol === 'ADMIN'
            ? (allowed.indexOf('ALL') !== -1 ? 'ALL' : allowed.join(','))
            : allowed[0];
          return {
            usuario: u.usuario,
            rol: u.rol,
            contratista: u.contratista,
            nombre_mostrar: u.nombre_mostrar,
            grupo: grupoValue,
            ver_historico: String(u.ver_historico || '').trim().toUpperCase() === 'TRUE',
          };
        });
      return jsonResponse({ ok: true, users });
    }

    if (action === 'getCatalogs') {
      const targetGrupo = e.parameter.grupo ? normalizeGroup(e.parameter.grupo, 'ALL') : 'ALL';
      const catalogs = sheetToObjects(SHEETS.CATALOGOS)
        .map(mapCatalogRow)
        .filter(c => c.activo && matchesGroup(c.grupo, targetGrupo));
      return jsonResponse({ ok: true, catalogs });
    }

    if (action === 'getContratas') {
      const targetGrupo = e.parameter.grupo ? normalizeGroup(e.parameter.grupo, 'ALL') : 'ALL';
      const users = sheetToObjects(SHEETS.USUARIOS)
        .filter(u => u.rol === 'CONTRATA' && String(u.activo).toUpperCase() === 'TRUE');
      const contrataGroupMap = buildContrataGroupMap(users);
      const allMeta = Object.keys(contrataGroupMap).map(nombre => ({
        nombre: nombre,
        grupo: contrataGroupMap[nombre],
      }));
      const contratasMeta = targetGrupo === 'ALL'
        ? allMeta
        : allMeta.filter(m => m.grupo === targetGrupo);
      const contratas = contratasMeta.map(m => m.nombre);
      return jsonResponse({ ok: true, contratas, contratasMeta });
    }

    if (action === 'login') {
      const usuario = (e.parameter.usuario || '').trim().toLowerCase();
      const pin = (e.parameter.pin || '').trim();
      const users = sheetToObjects(SHEETS.USUARIOS);
      const found = users.find(
        u => u.usuario.toLowerCase() === usuario && u.pin === pin && u.activo.toUpperCase() === 'TRUE'
      );
      if (!found) {
        return jsonResponse({ ok: false, error: 'Credenciales inválidas o usuario inactivo.' });
      }
      const allowedGroups = parseGroups(found.grupo, found.rol === 'ADMIN' ? 'ALL' : 'BT');
      const isAllAdmin = allowedGroups.indexOf('ALL') !== -1;
      const userGrupo = found.rol === 'ADMIN'
        ? (isAllAdmin ? 'ALL' : allowedGroups.join(','))
        : allowedGroups[0];
      const allCatalogs = sheetToObjects(SHEETS.CATALOGOS).map(mapCatalogRow);
      const catalogs = found.rol === 'ADMIN'
        ? (userGrupo === 'ALL' ? allCatalogs : allCatalogs.filter(c => matchesGroup(c.grupo, userGrupo)))
        : allCatalogs.filter(c => c.activo && matchesGroup(c.grupo, userGrupo));

      const activeContratas = users.filter(
        u => u.rol === 'CONTRATA' && String(u.activo).toUpperCase() === 'TRUE'
      );
      const contrataGroupMap = buildContrataGroupMap(activeContratas);
      const allMeta = Object.keys(contrataGroupMap).map(nombre => ({
        nombre: nombre,
        grupo: contrataGroupMap[nombre],
      }));
      const contratasMeta = userGrupo === 'ALL'
        ? allMeta
        : allMeta.filter(m => allowedGroups.indexOf(m.grupo) !== -1);
      const contratas = contratasMeta.map(m => m.nombre);

      return jsonResponse({
        ok: true,
        user: {
          usuario: found.usuario,
          rol: found.rol,
          contratista: found.contratista,
          nombre_mostrar: found.nombre_mostrar,
          grupo: userGrupo,
          ver_historico: String(found.ver_historico || '').trim().toUpperCase() === 'TRUE',
        },
        catalogs,
        contratas,
        contratasMeta,
      });
    }

    if (action === 'getStaffDirectory') {
      const contratista = String(e.parameter.contratista || '').trim().toUpperCase();
      const { map } = loadStaffSapMap(contratista);
      return jsonResponse({ ok: true, directory: map });
    }

    if (action === 'getAllCatalogs') {
      const targetGrupo = e.parameter.grupo ? normalizeGroup(e.parameter.grupo, 'ALL') : 'ALL';
      const catalogs = sheetToObjects(SHEETS.CATALOGOS)
        .map(mapCatalogRow)
        .filter(c => matchesGroup(c.grupo, targetGrupo));
      return jsonResponse({ ok: true, catalogs });
    }

    if (action === 'getTurn') {
      const fecha = (e.parameter.fecha || '').trim();
      const contratista = (e.parameter.contratista || '').trim();
      const rol = (e.parameter.rol || 'CONTRATA').trim();
      const targetGrupo = e.parameter.grupo ? normalizeGroup(e.parameter.grupo, 'ALL') : 'ALL';
      const contrataGroupMap = buildContrataGroupMap(sheetToObjects(SHEETS.USUARIOS));
      const allRows = sheetToObjects(SHEETS.TURNOS).map(r => ({
        ...r,
        grupo: normalizeGroup(r.grupo, contrataGroupMap[r.contratista] || 'BT'),
        admin_edited_fields: parseAdminEditedFieldsList(r.admin_edited_fields),
      }));
      const filtered = allRows.filter(r => {
        if (r.fecha !== fecha) return false;
        if (targetGrupo !== 'ALL' && !matchesGroup(r.grupo, targetGrupo)) return false;
        if (rol === 'ADMIN' && (contratista === 'ALL' || !contratista)) return true;
        return r.contratista === contratista;
      });
      const activeKeys = {};
      filtered.forEach(r => {
        activeKeys[r.fecha + '||' + r.contratista] = true;
      });
      const archived = readArchivedTurns(
        { fecha, contratista, rol, targetGrupo },
        contrataGroupMap,
        activeKeys
      );
      return jsonResponse({ ok: true, rows: archived.concat(filtered) });
    }

    if (action === 'getTurnsRange') {
      const fechaInicio = (e.parameter.fechaInicio || '').trim();
      const fechaFin = (e.parameter.fechaFin || '').trim();
      const contratista = (e.parameter.contratista || '').trim();
      const rol = (e.parameter.rol || 'CONTRATA').trim();
      const targetGrupo = e.parameter.grupo ? normalizeGroup(e.parameter.grupo, 'ALL') : 'ALL';
      const contrataGroupMap = buildContrataGroupMap(sheetToObjects(SHEETS.USUARIOS));
      const allRows = sheetToObjects(SHEETS.TURNOS).map(r => ({
        ...r,
        grupo: normalizeGroup(r.grupo, contrataGroupMap[r.contratista] || 'BT'),
        admin_edited_fields: parseAdminEditedFieldsList(r.admin_edited_fields),
      }));
      const filtered = allRows.filter(r => {
        if (!r.fecha) return false;
        if (fechaInicio && r.fecha < fechaInicio) return false;
        if (fechaFin && r.fecha > fechaFin) return false;
        if (targetGrupo !== 'ALL' && !matchesGroup(r.grupo, targetGrupo)) return false;
        if (rol === 'ADMIN' && (contratista === 'ALL' || !contratista)) return true;
        return r.contratista === contratista;
      });
      const activeKeys = {};
      filtered.forEach(r => {
        activeKeys[r.fecha + '||' + r.contratista] = true;
      });
      const archived = readArchivedTurns(
        { fechaInicio, fechaFin, contratista, rol, targetGrupo },
        contrataGroupMap,
        activeKeys
      );
      return jsonResponse({ ok: true, rows: archived.concat(filtered) });
    }

    if (action === 'getLastTurn') {
      const fecha = (e.parameter.fecha || '').trim();
      const contratista = (e.parameter.contratista || '').trim();
      const contrataGroupMap = buildContrataGroupMap(sheetToObjects(SHEETS.USUARIOS));
      const allRows = sheetToObjects(SHEETS.TURNOS).filter(
        r => r.contratista === contratista && r.fecha < fecha
      );
      let lastActiveDate = null;
      if (allRows.length > 0) {
        const dates = [...new Set(allRows.map(r => r.fecha))].sort();
        lastActiveDate = dates[dates.length - 1];
      }

      let lastArchivedDate = null;
      const archiveSheet = getOptionalSheet(SHEETS.HISTORICO);
      if (archiveSheet) {
        const archiveData = archiveSheet.getDataRange().getValues();
        if (archiveData.length >= 2) {
          const archiveHeaders = archiveData[0].map(h => String(h || '').trim());
          const aFechaIdx = archiveHeaders.indexOf('fecha');
          const aContrataIdx = archiveHeaders.indexOf('contratista');
          if (aFechaIdx !== -1 && aContrataIdx !== -1) {
            for (let i = 1; i < archiveData.length; i++) {
              const rFecha = normalizeDateValue(archiveData[i][aFechaIdx]);
              const rContrata = String(archiveData[i][aContrataIdx] || '').trim();
              if (rContrata === contratista && rFecha && rFecha < fecha) {
                if (!lastArchivedDate || rFecha > lastArchivedDate) {
                  lastArchivedDate = rFecha;
                }
              }
            }
          }
        }
      }

      if (!lastActiveDate && !lastArchivedDate) {
        return jsonResponse({ ok: true, rows: [], sourceDate: null });
      }
      if (lastActiveDate && (!lastArchivedDate || lastActiveDate >= lastArchivedDate)) {
        const rows = allRows.filter(r => r.fecha === lastActiveDate);
        return jsonResponse({ ok: true, rows, sourceDate: lastActiveDate });
      }
      const archivedRows = readArchivedTurns(
        { fecha: lastArchivedDate, contratista, rol: 'CONTRATA', targetGrupo: 'ALL' },
        contrataGroupMap
      );
      return jsonResponse({ ok: true, rows: archivedRows, sourceDate: lastArchivedDate });
    }

    if (action === 'getSupDaySchedule') {
      const fecha = normalizeDateValue(e.parameter.fecha || '');
      if (!fecha) {
        return jsonResponse({ ok: false, error: 'Fecha requerida para getSupDaySchedule.' });
      }
      const targetGrupo = e.parameter.grupo ? normalizeGroup(e.parameter.grupo, 'BT') : 'BT';
      const loaded = loadSupScheduleForRange(fecha, fecha, targetGrupo);
      const guardia = loaded.guardiasByDate[fecha] || {
        fecha: fecha,
        grupo: targetGrupo,
        referible_ids: [],
        referible_horario: '19:00 - 07:00',
        coordinacion_ids: [],
        coordinacion_horario: '07:00 - 19:00',
      };
      return jsonResponse({
        ok: true,
        profiles: loaded.profiles,
        entriesBySupDate: loaded.entriesBySupDate,
        guardia: guardia,
      });
    }

    if (action === 'getSupRangeSchedule') {
      const rol = String(e.parameter.rol || '').trim().toUpperCase();
      const level = resolveSupAccessLevel(e.parameter.supPassword || '');
      if (rol !== 'ADMIN' && !level) {
        return jsonResponse({ ok: false, error: 'Solo perfil ADMIN puede consultar rangos de programación.' });
      }
      const fechaInicio = normalizeDateValue(e.parameter.fechaInicio || '');
      const fechaFin = normalizeDateValue(e.parameter.fechaFin || '');
      if (!fechaInicio || !fechaFin) {
        return jsonResponse({ ok: false, error: 'fechaInicio y fechaFin son requeridos.' });
      }
      const targetGrupo = e.parameter.grupo ? normalizeGroup(e.parameter.grupo, 'BT') : 'BT';
      const loaded = loadSupScheduleForRange(fechaInicio, fechaFin, targetGrupo);
      return jsonResponse({
        ok: true,
        level: level || 'VIEW_MONTH',
        profiles: loaded.profiles,
        entriesBySupDate: loaded.entriesBySupDate,
        guardiasByDate: loaded.guardiasByDate,
      });
    }

    return jsonResponse({ ok: false, error: 'Acción GET no soportada: ' + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message });
  } finally {
    if (hasLock && lock) {
      lock.releaseLock();
    }
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
    const body = JSON.parse(e.postData.contents);
    const action = body.action;

    if (action === 'saveTurn') {
      if (body.rol === 'ADMIN') {
        return jsonResponse({
          ok: false,
          error: 'El perfil ADMIN es solo de lectura y no puede modificar turnos de contratistas.',
        });
      }
      const { usuario, contratista, fecha, rows } = body;
      if (!fecha || !contratista || !Array.isArray(rows)) {
        return jsonResponse({ ok: false, error: 'Payload inválido para saveTurn.' });
      }
      const normalizedFecha = normalizeDateValue(fecha);
      const today = Utilities.formatDate(new Date(), getEffectiveTimeZone(), 'yyyy-MM-dd');
      if (normalizedFecha < today) {
        return jsonResponse({
          ok: false,
          error: 'No se pueden modificar ni guardar registros de días anteriores (' + normalizedFecha + ').',
        });
      }

      const sheet = getSheet(SHEETS.TURNOS);
      const data = sheet.getDataRange().getValues();
      const rawHeaders = data.length > 0
        ? data[0].map(h => String(h || '').trim())
        : [];
      const headers = rawHeaders.length > 0
        ? [...rawHeaders]
        : ['id', 'fecha', 'contratista', 'frente', 'nombres', 'usuario_ssam', 'celular', 'actividad', 'skill', 'horario', 'updated_at', 'updated_by'];
      if (headers.indexOf('grupo') === -1) {
        headers.push('grupo');
      }
      const idColIdx = headers.indexOf('id') !== -1 ? headers.indexOf('id') : 0;
      const fechaColIdx = headers.indexOf('fecha') !== -1 ? headers.indexOf('fecha') : 1;
      const contrataColIdx = headers.indexOf('contratista') !== -1 ? headers.indexOf('contratista') : 2;
      const frenteColIdx = headers.indexOf('frente') !== -1 ? headers.indexOf('frente') : 3;
      const updatedAtColIdx = headers.indexOf('updated_at');
      const grupoColIdx = headers.indexOf('grupo');
      const adminEditedColIdx = headers.indexOf('admin_edited_fields');

      const contrataGroupMap = buildContrataGroupMap(sheetToObjects(SHEETS.USUARIOS));
      const defaultTurnGrupo = normalizeGroup(body.grupo, contrataGroupMap[contratista] || 'BT');
      const nowIso = new Date().toISOString();

      const hasApFields = defaultTurnGrupo === 'AP' || rows.some(item =>
        EXTRA_AP_COLUMNS.some(col => item && item[col] !== undefined && String(item[col]).trim() !== '')
      );
      if (hasApFields) {
        EXTRA_AP_COLUMNS.forEach(col => {
          if (headers.indexOf(col) === -1) {
            headers.push(col);
          }
        });
      }

      const rawModifiedFronts = Array.isArray(body.modifiedFronts)
        ? body.modifiedFronts
            .map(f => String(f || '').trim().toUpperCase())
            .filter(Boolean)
        : [];
      const scopedFronts = rawModifiedFronts.length > 0
        ? [...new Set(rawModifiedFronts)]
        : null;

      const dataRows = data.slice(1);
      const existingTurnRows = dataRows.filter(r => {
        const rowFecha = normalizeDateValue(r[fechaColIdx]);
        const rowContrata = String(r[contrataColIdx] || '').trim();
        return rowFecha === normalizedFecha && rowContrata === contratista;
      });

      const currentFrontVersions = {};
      existingTurnRows.forEach(r => {
        const f = String(r[frenteColIdx] || '').trim().toUpperCase();
        if (!f) return;
        const ver = updatedAtColIdx !== -1 ? normalizeUpdatedAt(r[updatedAtColIdx]) : '';
        if (!Object.prototype.hasOwnProperty.call(currentFrontVersions, f) || ver > currentFrontVersions[f]) {
          currentFrontVersions[f] = ver;
        }
      });

      if (!body.forceOverwrite && body.expectedFrontVersions && typeof body.expectedFrontVersions === 'object') {
        const normalizedExpected = {};
        Object.keys(body.expectedFrontVersions).forEach(k => {
          const upperKey = String(k || '').trim().toUpperCase();
          if (upperKey) {
            normalizedExpected[upperKey] = String(body.expectedFrontVersions[k] || '').trim();
          }
        });
        const frontsToCheck = scopedFronts
          ? scopedFronts
          : Object.keys(normalizedExpected);
        const conflictingFronts = [];
        frontsToCheck.forEach(f => {
          if (!Object.prototype.hasOwnProperty.call(normalizedExpected, f)) return;
          const currentVer = currentFrontVersions[f] || '';
          const expectedVer = normalizedExpected[f];
          if (currentVer !== expectedVer) {
            conflictingFronts.push(f);
          }
        });
        if (conflictingFronts.length > 0) {
          const serverRows = existingTurnRows.map(r => rawRowToTurnObject(r, headers, contrataGroupMap));
          return jsonResponse({
            ok: false,
            code: 'CONFLICT',
            error: 'Otro usuario modificó ' + conflictingFronts.join(', ') + ' después de tu última carga.',
            conflictingFronts,
            serverRows,
          });
        }
      }

      const existingAdminEditedById = {};
      if (adminEditedColIdx !== -1) {
        existingTurnRows.forEach(r => {
          const rowId = String(r[idColIdx] || '').trim();
          const editedVal = r[adminEditedColIdx] !== undefined && r[adminEditedColIdx] !== null
            ? String(r[adminEditedColIdx]).trim()
            : '';
          if (rowId && editedVal) {
            existingAdminEditedById[rowId] = editedVal;
          }
        });
      }

      const keptRows = dataRows
        .filter(r => {
          const rowFecha = normalizeDateValue(r[fechaColIdx]);
          const rowContrata = String(r[contrataColIdx] || '').trim();
          const isSameTurn = rowFecha === normalizedFecha && rowContrata === contratista;
          if (!isSameTurn) return true;
          if (!scopedFronts) return false;
          const rowFrente = String(r[frenteColIdx] || '').trim().toUpperCase();
          return scopedFronts.indexOf(rowFrente) === -1;
        })
        .map(r => {
          const normalized = r.slice(0, headers.length);
          while (normalized.length < headers.length) {
            normalized.push('');
          }
          return normalized;
        });

      const rowsToWrite = scopedFronts
        ? rows.filter(item => scopedFronts.indexOf(String(item.frente || '').trim().toUpperCase()) !== -1)
        : rows;

      const staffLookup = String(contratista || '').trim().toUpperCase() === 'ALFACO'
        ? loadStaffSapMap('ALFACO')
        : null;

      const newRows = rowsToWrite.map((item, idx) => {
        const rowId = item.id || `${normalizedFecha}_${contratista}_${item.frente}_${idx + 1}`;
        const cleanDni = String(item.dni || '').trim();
        const resolvedSsam = staffLookup && staffLookup.exists
          ? lookupStaffSap(cleanDni, staffLookup)
          : (item.usuario_ssam || '');
        const fieldMap = {
          id: rowId,
          fecha: normalizedFecha,
          contratista: contratista,
          frente: item.frente || '',
          nombres: item.nombres || '',
          usuario_ssam: resolvedSsam,
          celular: item.celular || '',
          actividad: item.actividad || '',
          skill: item.skill || '',
          horario: item.horario || '',
          updated_at: nowIso,
          updated_by: usuario || '',
          grupo: normalizeGroup(item.grupo, defaultTurnGrupo),
          admin_edited_fields: existingAdminEditedById[String(rowId).trim()] || '',
        };
        EXTRA_AP_COLUMNS.forEach(col => {
          fieldMap[col] = item[col] !== undefined && item[col] !== null ? String(item[col]).trim() : '';
        });
        return headers.map(h =>
          Object.prototype.hasOwnProperty.call(fieldMap, h) ? fieldMap[h] : ''
        );
      });

      const finalData = [headers, ...keptRows, ...newRows];
      const dniColIdx = headers.indexOf('dni');
      const celularColIdx = headers.indexOf('celular');
      if (finalData.length > 1) {
        if (fechaColIdx !== -1) {
          sheet.getRange(2, fechaColIdx + 1, finalData.length - 1, 1).setNumberFormat('@');
        }
        if (celularColIdx !== -1) {
          sheet.getRange(2, celularColIdx + 1, finalData.length - 1, 1).setNumberFormat('@');
        }
        if (dniColIdx !== -1) {
          sheet.getRange(2, dniColIdx + 1, finalData.length - 1, 1).setNumberFormat('@');
        }
      }
      sheet.getRange(1, 1, finalData.length, headers.length).setValues(finalData);
      if (data.length > finalData.length) {
        const maxCols = Math.max(data[0] ? data[0].length : headers.length, headers.length);
        sheet.getRange(finalData.length + 1, 1, data.length - finalData.length, maxCols).clearContent();
      }
      SpreadsheetApp.flush();

      const mergedTurnRawRows = finalData.slice(1).filter(r => {
        const rowFecha = normalizeDateValue(r[fechaColIdx]);
        const rowContrata = String(r[contrataColIdx] || '').trim();
        return rowFecha === normalizedFecha && rowContrata === contratista;
      });
      const frontCounts = {};
      mergedTurnRawRows.forEach(r => {
        const f = String(r[frenteColIdx] || '').trim().toUpperCase() || 'SIN_FRENTE';
        frontCounts[f] = (frontCounts[f] || 0) + 1;
      });
      const sortedFronts = Object.keys(frontCounts).sort();
      const breakdown = sortedFronts.length > 0
        ? sortedFronts.map(f => f + ':' + frontCounts[f]).join(', ')
        : 'sin filas';

      const auditSheet = getSheet(SHEETS.AUDITORIA);
      auditSheet.appendRow([
        nowIso,
        usuario,
        contratista,
        normalizedFecha,
        'SAVE_TURN',
        mergedTurnRawRows.length + ' (' + breakdown + ')',
      ]);

      const mergedTurnObjects = mergedTurnRawRows.map(r => rawRowToTurnObject(r, headers, contrataGroupMap));

      return jsonResponse({
        ok: true,
        savedCount: newRows.length,
        totalCount: mergedTurnObjects.length,
        rows: mergedTurnObjects,
        updatedAt: nowIso,
      });
    }

    if (action === 'updateTurnRow') {
      const usuario = String(body.usuario || '').trim().toLowerCase();
      const id = String(body.id || '').trim();
      const contratista = String(body.contratista || '').trim();
      const normalizedFecha = normalizeDateValue(body.fecha);
      const changes = body.changes && typeof body.changes === 'object' ? body.changes : null;

      if (!usuario || !id || !contratista || !normalizedFecha || !changes) {
        return jsonResponse({ ok: false, error: 'Payload inválido para updateTurnRow.' });
      }

      const users = sheetToObjects(SHEETS.USUARIOS);
      const adminUser = users.find(
        u =>
          String(u.usuario || '').trim().toLowerCase() === usuario &&
          String(u.activo || '').trim().toUpperCase() === 'TRUE' &&
          String(u.rol || '').trim().toUpperCase() === 'ADMIN'
      );
      if (!adminUser) {
        return jsonResponse({
          ok: false,
          error: 'Solo usuarios activos con rol ADMIN pueden editar registros.',
        });
      }

      const today = Utilities.formatDate(new Date(), getEffectiveTimeZone(), 'yyyy-MM-dd');
      if (normalizedFecha !== today) {
        return jsonResponse({
          ok: false,
          error: 'Solo se pueden editar registros del día de hoy (' + today + ').',
        });
      }

      const allowedGroups = parseGroups(adminUser.grupo, 'ALL');
      const adminUserGrupo = allowedGroups.indexOf('ALL') !== -1 ? 'ALL' : allowedGroups.join(',');

      const sheet = getSheet(SHEETS.TURNOS);
      const data = sheet.getDataRange().getValues();
      if (data.length < 2) {
        return jsonResponse({ ok: false, error: 'No existen registros en Turnos_Capacidad.' });
      }

      const headers = data[0].map(h => String(h || '').trim());
      let headersChanged = false;
      if (headers.indexOf('grupo') === -1) {
        headers.push('grupo');
        headersChanged = true;
      }
      if (headers.indexOf('admin_edited_fields') === -1) {
        headers.push('admin_edited_fields');
        headersChanged = true;
      }
      EXTRA_AP_COLUMNS.forEach(col => {
        if (Object.prototype.hasOwnProperty.call(changes, col) && headers.indexOf(col) === -1) {
          headers.push(col);
          headersChanged = true;
        }
      });
      if (headersChanged) {
        sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      }

      const idColIdx = headers.indexOf('id');
      const fechaColIdx = headers.indexOf('fecha');
      const contrataColIdx = headers.indexOf('contratista');
      const grupoColIdx = headers.indexOf('grupo');
      const updatedAtColIdx = headers.indexOf('updated_at');
      const updatedByColIdx = headers.indexOf('updated_by');
      const adminEditedColIdx = headers.indexOf('admin_edited_fields');

      let targetIndex = -1;
      for (let i = 1; i < data.length; i++) {
        const rowId = String(data[i][idColIdx] || '').trim();
        const rowFecha = normalizeDateValue(data[i][fechaColIdx]);
        const rowContrata = String(data[i][contrataColIdx] || '').trim();
        if (rowId === id && rowFecha === normalizedFecha && rowContrata === contratista) {
          targetIndex = i;
          break;
        }
      }

      if (targetIndex === -1) {
        return jsonResponse({ ok: false, error: 'No se encontró el registro especificado.' });
      }

      const contrataGroupMap = buildContrataGroupMap(users);
      const existingRow = data[targetIndex].slice(0, headers.length);
      while (existingRow.length < headers.length) {
        existingRow.push('');
      }

      const rowGrupo = normalizeGroup(
        existingRow[grupoColIdx],
        contrataGroupMap[contratista] || 'BT'
      );
      if (!matchesGroup(rowGrupo, adminUserGrupo)) {
        return jsonResponse({
          ok: false,
          error: 'No tienes permiso para editar registros del grupo ' + rowGrupo + '.',
        });
      }

      const changedFields = [];
      const diffParts = [];
      EDITABLE_TURN_FIELDS.forEach(field => {
        if (!Object.prototype.hasOwnProperty.call(changes, field)) return;
        const colIdx = headers.indexOf(field);
        if (colIdx === -1) return;
        const prevVal = String(existingRow[colIdx] !== undefined && existingRow[colIdx] !== null ? existingRow[colIdx] : '').trim();
        const nextVal = String(changes[field] !== undefined && changes[field] !== null ? changes[field] : '').trim();
        if (prevVal !== nextVal) {
          existingRow[colIdx] = nextVal;
          changedFields.push(field);
          diffParts.push(field + ': ' + (prevVal || '(vacío)') + ' -> ' + (nextVal || '(vacío)'));
        }
      });

      const existingEdited = parseAdminEditedFieldsList(existingRow[adminEditedColIdx]);
      const nowIso = new Date().toISOString();

      if (changedFields.length > 0) {
        const mergedEdited = parseAdminEditedFieldsList(
          existingEdited.concat(changedFields).join(',')
        );
        existingRow[grupoColIdx] = rowGrupo;
        existingRow[adminEditedColIdx] = mergedEdited.join(',');
        if (updatedAtColIdx !== -1) existingRow[updatedAtColIdx] = nowIso;
        if (updatedByColIdx !== -1) existingRow[updatedByColIdx] = adminUser.usuario;

        const targetRowNumber = targetIndex + 1;
        const celularColIdx = headers.indexOf('celular');
        if (celularColIdx !== -1 && changedFields.indexOf('celular') !== -1) {
          sheet.getRange(targetRowNumber, celularColIdx + 1).setNumberFormat('@');
        }
        const dniColIdx = headers.indexOf('dni');
        if (dniColIdx !== -1 && changedFields.indexOf('dni') !== -1) {
          sheet.getRange(targetRowNumber, dniColIdx + 1).setNumberFormat('@');
        }
        sheet.getRange(targetRowNumber, 1, 1, headers.length).setValues([existingRow]);

        try {
          const auditSheet = getSheet(SHEETS.AUDITORIA);
          auditSheet.appendRow([
            nowIso,
            adminUser.usuario,
            contratista,
            normalizedFecha,
            'ADMIN_EDIT_ROW',
            'id=' + id + ' | ' + diffParts.join('; '),
          ]);
        } catch (auditErr) {
          // No bloquear la actualización si falla la hoja de auditoría
        }
      }

      const updatedObj = {};
      headers.forEach((h, idx) => {
        if (h === 'fecha') {
          updatedObj[h] = normalizedFecha;
        } else if (h === 'grupo') {
          updatedObj[h] = rowGrupo;
        } else if (h === 'admin_edited_fields') {
          updatedObj[h] = parseAdminEditedFieldsList(existingRow[idx]);
        } else if (existingRow[idx] instanceof Date) {
          updatedObj[h] = existingRow[idx].toISOString();
        } else {
          updatedObj[h] = existingRow[idx] !== undefined && existingRow[idx] !== null ? String(existingRow[idx]).trim() : '';
        }
      });

      return jsonResponse({
        ok: true,
        row: updatedObj,
        changedFields: changedFields,
      });
    }

    if (action === 'saveCatalog') {
      if (body.rol !== 'ADMIN') {
        return jsonResponse({ ok: false, error: 'Solo ADMIN puede modificar catálogos.' });
      }
      const sheet = getSheet(SHEETS.CATALOGOS);
      const headers = ['tipo', 'frente', 'valor', 'orden', 'activo', 'grupo'];
      const targetGrupoRaw = String(body.grupo || '').trim().toUpperCase();
      const isScopedGroup = targetGrupoRaw.length > 0 && targetGrupoRaw !== 'ALL';

      const sanitizedItems = (Array.isArray(body.items) ? body.items : [])
        .map((c, idx) => {
          const tipo = String(c.tipo || '').trim().toUpperCase();
          const defaultItemGrupo = isScopedGroup ? targetGrupoRaw : (tipo === 'HORARIO' ? 'ALL' : 'BT');
          return {
            tipo: tipo,
            frente: String(c.frente || 'ALL').trim().toUpperCase(),
            valor: String(c.valor || '').trim(),
            orden: Number(c.orden) || (idx + 1),
            activo: c.activo === true || String(c.activo).toUpperCase() === 'TRUE',
            grupo: normalizeGroup(c.grupo, defaultItemGrupo),
          };
        })
        .filter(c => c.tipo && c.valor);

      let finalItems = sanitizedItems;
      if (isScopedGroup) {
        const incomingIncludesAll = sanitizedItems.some(c => c.grupo === 'ALL');
        const existingOtherGroups = sheetToObjects(SHEETS.CATALOGOS)
          .map(mapCatalogRow)
          .filter(c => {
            if (!c.tipo || !c.valor) return false;
            if (c.grupo === targetGrupoRaw) return false;
            if (incomingIncludesAll && c.grupo === 'ALL') return false;
            return true;
          });
        finalItems = [...existingOtherGroups, ...sanitizedItems];
      }

      const newRows = finalItems.map(c => [
        c.tipo,
        c.frente,
        c.valor,
        c.orden,
        c.activo ? 'TRUE' : 'FALSE',
        c.grupo,
      ]);

      sheet.clearContents();
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      if (newRows.length > 0) {
        sheet.getRange(2, 1, newRows.length, 1).setNumberFormat('@');
        sheet.getRange(2, 2, newRows.length, 1).setNumberFormat('@');
        sheet.getRange(2, 3, newRows.length, 1).setNumberFormat('@');
        sheet.getRange(2, 6, newRows.length, 1).setNumberFormat('@');
        sheet.getRange(2, 1, newRows.length, headers.length).setValues(newRows);
      }

      try {
        const auditSheet = getSheet(SHEETS.AUDITORIA);
        auditSheet.appendRow([
          new Date().toISOString(),
          body.usuario || 'ADMIN',
          'ALL',
          '',
          'SAVE_CATALOG',
          sanitizedItems.length,
        ]);
      } catch (auditErr) {
        // No bloquear el guardado si falla la hoja de auditoría
      }

      return jsonResponse({ ok: true, items: finalItems, savedCount: sanitizedItems.length });
    }

    if (action === 'unlockSupAccess') {
      const level = resolveSupAccessLevel(body.password || '');
      if (!level) {
        return jsonResponse({ ok: false, error: 'Contraseña incorrecta.' });
      }
      return jsonResponse({ ok: true, level: level });
    }

    if (action === 'saveSupProfile') {
      if (resolveSupAccessLevel(body.supPassword || '') !== 'PLANNER') {
        return jsonResponse({ ok: false, error: 'Se requiere clave de Planificador para editar perfiles.' });
      }
      const p = body.profile || {};
      const nombre = String(p.nombre || '').trim();
      if (!nombre) {
        return jsonResponse({ ok: false, error: 'El nombre del perfil es obligatorio.' });
      }
      const id = String(p.id || ('sup-' + new Date().getTime())).trim();
      const nowIso = new Date().toISOString();
      const normalized = {
        id: id,
        nombre: nombre,
        nombre_completo: String(p.nombre_completo || nombre).trim(),
        codigo_sap: String(p.codigo_sap || '').trim(),
        celular: String(p.celular || '').trim(),
        grupo: normalizeGroup(p.grupo, 'BT'),
        roles: parseCsvList(p.roles).map(r => r.toUpperCase()),
        empresas: parseCsvList(p.empresas),
        orden: Number(p.orden) || 1,
        activo: p.activo !== false,
        updated_at: nowIso,
      };
      if (normalized.roles.length === 0) normalized.roles = ['INSPECTOR'];

      const sheet = getOrCreateSheet(SHEETS.SUP_PERFILES, SUP_PERFILES_HEADERS);
      const data = sheet.getDataRange().getValues();
      const rowValues = [
        normalized.id,
        normalized.nombre,
        normalized.nombre_completo,
        normalized.codigo_sap,
        normalized.celular,
        normalized.grupo,
        normalized.roles.join(','),
        normalized.empresas.join(','),
        normalized.orden,
        normalized.activo ? 'TRUE' : 'FALSE',
        normalized.updated_at,
      ];

      let targetRow = -1;
      for (let i = 1; i < data.length; i++) {
        if (String(data[i][0] || '').trim() === id) {
          targetRow = i + 1;
          break;
        }
      }
      if (targetRow !== -1) {
        sheet.getRange(targetRow, 4, 1, 2).setNumberFormat('@');
        sheet.getRange(targetRow, 1, 1, SUP_PERFILES_HEADERS.length).setValues([rowValues]);
      } else {
        const nextRow = (typeof sheet.getLastRow === 'function' ? sheet.getLastRow() : data.length) + 1;
        sheet.getRange(nextRow, 4, 1, 2).setNumberFormat('@');
        sheet.getRange(nextRow, 1, 1, SUP_PERFILES_HEADERS.length).setValues([rowValues]);
      }

      try {
        getSheet(SHEETS.AUDITORIA).appendRow([
          nowIso,
          body.usuario || 'ADMIN',
          'PLUZ',
          '',
          'SAVE_SUP_PROFILE',
          normalized.id + ' (' + normalized.nombre + ')',
        ]);
      } catch (_) {}

      return jsonResponse({ ok: true, profile: normalized });
    }

    if (action === 'deactivateSupProfile') {
      if (resolveSupAccessLevel(body.supPassword || '') !== 'PLANNER') {
        return jsonResponse({ ok: false, error: 'Se requiere clave de Planificador para quitar perfiles.' });
      }
      const id = String(body.id || '').trim();
      if (!id) {
        return jsonResponse({ ok: false, error: 'ID de perfil requerido.' });
      }
      const sheet = getOrCreateSheet(SHEETS.SUP_PERFILES, SUP_PERFILES_HEADERS);
      const data = sheet.getDataRange().getValues();
      const nowIso = new Date().toISOString();
      let found = false;
      for (let i = 1; i < data.length; i++) {
        if (String(data[i][0] || '').trim() === id) {
          sheet.getRange(i + 1, 10, 1, 2).setValues([['FALSE', nowIso]]);
          found = true;
          break;
        }
      }
      if (!found) {
        return jsonResponse({ ok: false, error: 'Perfil no encontrado.' });
      }
      try {
        getSheet(SHEETS.AUDITORIA).appendRow([
          nowIso,
          body.usuario || 'ADMIN',
          'PLUZ',
          '',
          'DEACTIVATE_SUP_PROFILE',
          id,
        ]);
      } catch (_) {}
      return jsonResponse({ ok: true });
    }

    if (action === 'saveSupRangeSchedule') {
      if (resolveSupAccessLevel(body.supPassword || '') !== 'PLANNER') {
        return jsonResponse({ ok: false, error: 'Se requiere clave de Planificador para guardar la programación.' });
      }
      const grupo = normalizeGroup(body.grupo, 'BT');
      const entriesBySupDate = body.entriesBySupDate && typeof body.entriesBySupDate === 'object' ? body.entriesBySupDate : {};
      const guardiasByDate = body.guardiasByDate && typeof body.guardiasByDate === 'object' ? body.guardiasByDate : {};
      const usuario = String(body.usuario || 'ADMIN').trim();
      const nowIso = new Date().toISOString();

      // 1. Merge Sup_Programacion by (mes, grupo, supervisor_id)
      const progSheet = getOrCreateSheet(SHEETS.SUP_PROGRAMACION, SUP_PROGRAMACION_HEADERS);
      const progData = progSheet.getDataRange().getValues();
      const progMap = {};
      for (let i = 1; i < progData.length; i++) {
        const rMes = String(progData[i][0] || '').trim();
        const rGrupo = normalizeGroup(progData[i][1], 'BT');
        const rSup = String(progData[i][2] || '').trim();
        if (!rMes || !rSup) continue;
        let parsed = {};
        try {
          parsed = JSON.parse(progData[i][3] || '{}') || {};
        } catch (_) {
          parsed = {};
        }
        progMap[rMes + '|' + rGrupo + '|' + rSup] = {
          mes: rMes,
          grupo: rGrupo,
          supervisor_id: rSup,
          turnos: parsed,
          updated_at: String(progData[i][4] || ''),
          updated_by: String(progData[i][5] || ''),
        };
      }

      Object.keys(entriesBySupDate).forEach(key => {
        const parts = key.split('__');
        if (parts.length !== 2) return;
        const supId = parts[0];
        const dateIso = normalizeDateValue(parts[1]);
        if (!supId || !dateIso || dateIso.length < 7) return;
        const mes = dateIso.slice(0, 7);
        const mapKey = mes + '|' + grupo + '|' + supId;
        if (!progMap[mapKey]) {
          progMap[mapKey] = {
            mes: mes,
            grupo: grupo,
            supervisor_id: supId,
            turnos: {},
            updated_at: nowIso,
            updated_by: usuario,
          };
        }
        const entry = entriesBySupDate[key];
        if (!entry || (!entry.shift && (!entry.empresas || entry.empresas.length === 0))) {
          delete progMap[mapKey].turnos[dateIso];
        } else {
          progMap[mapKey].turnos[dateIso] = {
            shift: String(entry.shift || '').trim(),
            ...(Array.isArray(entry.empresas) && entry.empresas.length > 0 ? { empresas: entry.empresas } : {}),
          };
        }
        progMap[mapKey].updated_at = nowIso;
        progMap[mapKey].updated_by = usuario;
      });

      const finalProgRows = Object.keys(progMap).map(k => {
        const item = progMap[k];
        return [
          item.mes,
          item.grupo,
          item.supervisor_id,
          JSON.stringify(item.turnos),
          item.updated_at,
          item.updated_by,
        ];
      });

      progSheet.clearContents();
      progSheet.getRange(1, 1, 1, SUP_PROGRAMACION_HEADERS.length).setValues([SUP_PROGRAMACION_HEADERS]);
      if (finalProgRows.length > 0) {
        progSheet.getRange(2, 1, finalProgRows.length, 1).setNumberFormat('@');
        progSheet.getRange(2, 1, finalProgRows.length, SUP_PROGRAMACION_HEADERS.length).setValues(finalProgRows);
      }

      // 2. Upsert Sup_Guardias by (fecha, grupo)
      const gSheet = getOrCreateSheet(SHEETS.SUP_GUARDIAS, SUP_GUARDIAS_HEADERS);
      const gData = gSheet.getDataRange().getValues();
      const gMap = {};
      for (let i = 1; i < gData.length; i++) {
        const f = normalizeDateValue(gData[i][0]);
        const g = normalizeGroup(gData[i][1], 'BT');
        if (!f) continue;
        gMap[f + '|' + g] = [
          f,
          g,
          String(gData[i][2] || ''),
          String(gData[i][3] || '19:00 - 07:00'),
          String(gData[i][4] || ''),
          String(gData[i][5] || '07:00 - 19:00'),
          String(gData[i][6] || ''),
          String(gData[i][7] || ''),
        ];
      }

      Object.keys(guardiasByDate).forEach(dateIso => {
        const normDate = normalizeDateValue(dateIso);
        const item = guardiasByDate[dateIso];
        if (!normDate || !item) return;
        const g = normalizeGroup(item.grupo, grupo);
        gMap[normDate + '|' + g] = [
          normDate,
          g,
          parseCsvList(item.referible_ids).join(','),
          String(item.referible_horario || '19:00 - 07:00').trim(),
          parseCsvList(item.coordinacion_ids).join(','),
          String(item.coordinacion_horario || '07:00 - 19:00').trim(),
          nowIso,
          usuario,
        ];
      });

      const finalGuardiaRows = Object.keys(gMap).sort().map(k => gMap[k]);
      gSheet.clearContents();
      gSheet.getRange(1, 1, 1, SUP_GUARDIAS_HEADERS.length).setValues([SUP_GUARDIAS_HEADERS]);
      if (finalGuardiaRows.length > 0) {
        gSheet.getRange(2, 1, finalGuardiaRows.length, 1).setNumberFormat('@');
        gSheet.getRange(2, 1, finalGuardiaRows.length, SUP_GUARDIAS_HEADERS.length).setValues(finalGuardiaRows);
      }

      try {
        getSheet(SHEETS.AUDITORIA).appendRow([
          nowIso,
          usuario,
          'PLUZ',
          grupo,
          'SAVE_SUP_SCHEDULE',
          Object.keys(entriesBySupDate).length + ' celdas, ' + Object.keys(guardiasByDate).length + ' guardias',
        ]);
      } catch (_) {}

      return jsonResponse({ ok: true });
    }

    return jsonResponse({ ok: false, error: 'Acción POST no soportada: ' + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message });
  } finally {
    lock.releaseLock();
  }
}

function archiveOldTurns(retentionDays, chunkSizeOverride) {
  const days = typeof retentionDays === 'number' && retentionDays >= 1
    ? Math.floor(retentionDays)
    : ARCHIVE_RETENTION_DAYS;
  const chunkSize = typeof chunkSizeOverride === 'number' && chunkSizeOverride >= 100
    ? Math.floor(chunkSizeOverride)
    : ARCHIVE_CHUNK_SIZE;

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const cutoffDate = getCutoffDateIso(days);
    const turnosSheet = getSheet(SHEETS.TURNOS);
    const data = turnosSheet.getDataRange().getValues();
    if (data.length < 2) {
      return {
        ok: true,
        cutoffDate,
        archivedGroups: 0,
        archivedRows: 0,
        remainingRows: 0,
      };
    }

    const headers = data[0].map(h => String(h || '').trim());
    const fechaColIdx = headers.indexOf('fecha') !== -1 ? headers.indexOf('fecha') : 1;
    const contrataColIdx = headers.indexOf('contratista') !== -1 ? headers.indexOf('contratista') : 2;
    const grupoColIdx = headers.indexOf('grupo');
    const contrataGroupMap = buildContrataGroupMap(sheetToObjects(SHEETS.USUARIOS));

    const toArchiveRows = [];
    const toKeepRows = [];

    for (let i = 1; i < data.length; i++) {
      const row = data[i];
      const hasContent = row.some(cell => cell !== '' && cell !== null && cell !== undefined);
      if (!hasContent) continue;

      const normalized = row.slice(0, headers.length);
      while (normalized.length < headers.length) {
        normalized.push('');
      }

      const rowFecha = normalizeDateValue(normalized[fechaColIdx]);
      if (rowFecha && rowFecha < cutoffDate) {
        toArchiveRows.push({ row: normalized, fecha: rowFecha });
      } else {
        toKeepRows.push(normalized);
      }
    }

    if (toArchiveRows.length === 0) {
      return {
        ok: true,
        cutoffDate,
        archivedGroups: 0,
        archivedRows: 0,
        remainingRows: toKeepRows.length,
      };
    }

    const groupedMap = {};
    toArchiveRows.forEach(item => {
      const contrata = String(item.row[contrataColIdx] || '').trim() || 'SIN_CONTRATISTA';
      const key = item.fecha + '||' + contrata;
      if (!groupedMap[key]) {
        groupedMap[key] = {
          fecha: item.fecha,
          contratista: contrata,
          rows: [],
        };
      }
      groupedMap[key].rows.push(item.row);
    });

    const sortedKeys = Object.keys(groupedMap).sort();
    const nowIso = new Date().toISOString();
    const archiveEntries = [];
    let maxChunkCount = 2;

    sortedKeys.forEach(key => {
      const group = groupedMap[key];
      const { compactHeaders, payload } = serializeTurnRowsCompact(group.rows, headers);
      const chunks = splitIntoChunks(payload, chunkSize);
      if (chunks.length > maxChunkCount) {
        maxChunkCount = chunks.length;
      }
      let resolvedGrupo = '';
      if (grupoColIdx !== -1) {
        for (let rIdx = 0; rIdx < group.rows.length; rIdx++) {
          const g = String(group.rows[rIdx][grupoColIdx] || '').trim();
          if (g) {
            resolvedGrupo = normalizeGroup(g, contrataGroupMap[group.contratista] || 'BT');
            break;
          }
        }
      }
      if (!resolvedGrupo) {
        resolvedGrupo = contrataGroupMap[group.contratista] || 'BT';
      }
      archiveEntries.push({
        key,
        fecha: group.fecha,
        contratista: group.contratista,
        grupo: resolvedGrupo,
        totalFilas: group.rows.length,
        headersJson: JSON.stringify(compactHeaders),
        archivedAt: nowIso,
        chunks,
      });
    });

    const archiveSheet = getOrCreateArchiveSheet();
    const existingArchiveData = archiveSheet.getDataRange().getValues();
    const archiveHeaders = existingArchiveData.length > 0 && existingArchiveData[0].length > 0
      ? existingArchiveData[0].map(h => String(h || '').trim())
      : [...ARCHIVE_BASE_HEADERS];

    ARCHIVE_BASE_HEADERS.forEach(h => {
      if (archiveHeaders.indexOf(h) === -1) {
        archiveHeaders.push(h);
      }
    });
    for (let c = 2; c <= maxChunkCount; c++) {
      const colName = 'payload_json_' + c;
      if (archiveHeaders.indexOf(colName) === -1) {
        archiveHeaders.push(colName);
      }
    }

    const aFechaIdx = archiveHeaders.indexOf('fecha');
    const aContrataIdx = archiveHeaders.indexOf('contratista');
    const aGrupoIdx = archiveHeaders.indexOf('grupo');
    const aTotalIdx = archiveHeaders.indexOf('total_filas');
    const aHeadersJsonIdx = archiveHeaders.indexOf('headers_json');
    const aArchivedAtIdx = archiveHeaders.indexOf('archived_at');
    const payloadColIndices = getArchivePayloadColIndices(archiveHeaders);

    const existingRowIndexByKey = {};
    const mergedArchiveRows = [];
    for (let i = 1; i < existingArchiveData.length; i++) {
      const r = existingArchiveData[i];
      const hasContent = r.some(cell => cell !== '' && cell !== null && cell !== undefined);
      if (!hasContent) continue;

      const padded = r.slice(0, archiveHeaders.length);
      while (padded.length < archiveHeaders.length) {
        padded.push('');
      }
      const rFecha = normalizeDateValue(padded[aFechaIdx]);
      const rContrata = String(padded[aContrataIdx] || '').trim();
      if (rFecha) padded[aFechaIdx] = rFecha;
      if (rFecha && rContrata) {
        existingRowIndexByKey[rFecha + '||' + rContrata] = mergedArchiveRows.length;
      }
      mergedArchiveRows.push(padded);
    }

    archiveEntries.forEach(entry => {
      const rowArr = new Array(archiveHeaders.length).fill('');
      rowArr[aFechaIdx] = entry.fecha;
      rowArr[aContrataIdx] = entry.contratista;
      rowArr[aGrupoIdx] = entry.grupo;
      rowArr[aTotalIdx] = entry.totalFilas;
      rowArr[aHeadersJsonIdx] = entry.headersJson;
      rowArr[aArchivedAtIdx] = entry.archivedAt;
      entry.chunks.forEach((chunkStr, idx) => {
        if (idx < payloadColIndices.length) {
          rowArr[payloadColIndices[idx]] = chunkStr;
        }
      });

      if (Object.prototype.hasOwnProperty.call(existingRowIndexByKey, entry.key)) {
        mergedArchiveRows[existingRowIndexByKey[entry.key]] = rowArr;
      } else {
        existingRowIndexByKey[entry.key] = mergedArchiveRows.length;
        mergedArchiveRows.push(rowArr);
      }
    });

    const finalArchiveData = [archiveHeaders, ...mergedArchiveRows];
    if (finalArchiveData.length > 1 && aFechaIdx !== -1) {
      archiveSheet.getRange(2, aFechaIdx + 1, finalArchiveData.length - 1, 1).setNumberFormat('@');
    }
    archiveSheet.getRange(1, 1, finalArchiveData.length, archiveHeaders.length).setValues(finalArchiveData);
    if (existingArchiveData.length > finalArchiveData.length) {
      const maxArchiveCols = Math.max(
        existingArchiveData[0] ? existingArchiveData[0].length : archiveHeaders.length,
        archiveHeaders.length
      );
      archiveSheet.getRange(
        finalArchiveData.length + 1,
        1,
        existingArchiveData.length - finalArchiveData.length,
        maxArchiveCols
      ).clearContent();
    }
    SpreadsheetApp.flush();

    // Solo después de confirmar el guardado en Turnos_Historico, limpiamos Turnos_Capacidad
    const finalTurnosData = [headers, ...toKeepRows];
    const dniColIdx = headers.indexOf('dni');
    const celularColIdx = headers.indexOf('celular');
    if (finalTurnosData.length > 1) {
      if (fechaColIdx !== -1) {
        turnosSheet.getRange(2, fechaColIdx + 1, finalTurnosData.length - 1, 1).setNumberFormat('@');
      }
      if (celularColIdx !== -1) {
        turnosSheet.getRange(2, celularColIdx + 1, finalTurnosData.length - 1, 1).setNumberFormat('@');
      }
      if (dniColIdx !== -1) {
        turnosSheet.getRange(2, dniColIdx + 1, finalTurnosData.length - 1, 1).setNumberFormat('@');
      }
    }
    turnosSheet.getRange(1, 1, finalTurnosData.length, headers.length).setValues(finalTurnosData);
    if (data.length > finalTurnosData.length) {
      const maxCols = Math.max(data[0] ? data[0].length : headers.length, headers.length);
      turnosSheet.getRange(
        finalTurnosData.length + 1,
        1,
        data.length - finalTurnosData.length,
        maxCols
      ).clearContent();
    }
    SpreadsheetApp.flush();

    try {
      const auditSheet = getSheet(SHEETS.AUDITORIA);
      auditSheet.appendRow([
        nowIso,
        'SYSTEM_ARCHIVE',
        'ALL',
        cutoffDate,
        'ARCHIVE_TURNS',
        toArchiveRows.length + ' filas en ' + archiveEntries.length + ' bloques (< ' + cutoffDate + ')',
      ]);
    } catch (auditErr) {
      // No bloquear la archivación si falla la hoja de auditoría
    }

    return {
      ok: true,
      cutoffDate,
      archivedGroups: archiveEntries.length,
      archivedRows: toArchiveRows.length,
      remainingRows: toKeepRows.length,
    };
  } finally {
    lock.releaseLock();
  }
}

function setupArchiveTrigger() {
  const existing = ScriptApp.getProjectTriggers();
  existing.forEach(t => {
    if (t.getHandlerFunction() === 'archiveOldTurns') {
      ScriptApp.deleteTrigger(t);
    }
  });
  ScriptApp.newTrigger('archiveOldTurns')
    .timeBased()
    .everyDays(1)
    .atHour(2)
    .create();
  return { ok: true, schedule: 'daily at 02:00' };
}

function restoreArchivedDate(fecha) {
  const normalizedFecha = normalizeDateValue(fecha);
  if (!normalizedFecha) {
    return { ok: false, error: 'Fecha inválida para restaurar.' };
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const archiveSheet = getOptionalSheet(SHEETS.HISTORICO);
    if (!archiveSheet) {
      return { ok: true, fecha: normalizedFecha, restoredGroups: 0, restoredRows: 0 };
    }

    const archiveData = archiveSheet.getDataRange().getValues();
    if (archiveData.length < 2) {
      return { ok: true, fecha: normalizedFecha, restoredGroups: 0, restoredRows: 0 };
    }

    const archiveHeaders = archiveData[0].map(h => String(h || '').trim());
    const aFechaIdx = archiveHeaders.indexOf('fecha');
    const aContrataIdx = archiveHeaders.indexOf('contratista');
    const contrataGroupMap = buildContrataGroupMap(sheetToObjects(SHEETS.USUARIOS));

    const matchingArchiveRows = [];
    const remainingArchiveRows = [];

    for (let i = 1; i < archiveData.length; i++) {
      const r = archiveData[i];
      const hasContent = r.some(cell => cell !== '' && cell !== null && cell !== undefined);
      if (!hasContent) continue;

      const rFecha = aFechaIdx !== -1 ? normalizeDateValue(r[aFechaIdx]) : '';
      if (rFecha === normalizedFecha) {
        matchingArchiveRows.push(r);
      } else {
        const padded = r.slice(0, archiveHeaders.length);
        while (padded.length < archiveHeaders.length) padded.push('');
        remainingArchiveRows.push(padded);
      }
    }

    if (matchingArchiveRows.length === 0) {
      return { ok: true, fecha: normalizedFecha, restoredGroups: 0, restoredRows: 0 };
    }

    const turnosSheet = getSheet(SHEETS.TURNOS);
    const turnosData = turnosSheet.getDataRange().getValues();
    const turnosHeaders = turnosData.length > 0 && turnosData[0].length > 0
      ? turnosData[0].map(h => String(h || '').trim())
      : ['id', 'fecha', 'contratista', 'frente', 'nombres', 'usuario_ssam', 'celular', 'actividad', 'skill', 'horario', 'updated_at', 'updated_by', 'grupo', 'admin_edited_fields'];

    const tFechaIdx = turnosHeaders.indexOf('fecha') !== -1 ? turnosHeaders.indexOf('fecha') : 1;
    const tContrataIdx = turnosHeaders.indexOf('contratista') !== -1 ? turnosHeaders.indexOf('contratista') : 2;

    const existingActiveKeys = {};
    const existingTurnosRows = [];
    for (let i = 1; i < turnosData.length; i++) {
      const r = turnosData[i];
      const hasContent = r.some(cell => cell !== '' && cell !== null && cell !== undefined);
      if (!hasContent) continue;
      const rFecha = normalizeDateValue(r[tFechaIdx]);
      const rContrata = String(r[tContrataIdx] || '').trim();
      if (rFecha === normalizedFecha && rContrata) {
        existingActiveKeys[rFecha + '||' + rContrata] = true;
      }
      existingTurnosRows.push(r);
    }

    const restoredObjects = [];
    let restoredGroups = 0;

    matchingArchiveRows.forEach(aRow => {
      const aContrata = aContrataIdx !== -1 ? String(aRow[aContrataIdx] || '').trim() : '';
      if (existingActiveKeys[normalizedFecha + '||' + aContrata]) {
        return;
      }
      const objs = deserializeArchiveRow(aRow, archiveHeaders, contrataGroupMap);
      if (objs.length > 0) {
        restoredGroups += 1;
        objs.forEach(o => {
          Object.keys(o).forEach(k => {
            if (turnosHeaders.indexOf(k) === -1) {
              turnosHeaders.push(k);
            }
          });
          restoredObjects.push(o);
        });
      }
    });

    const paddedExisting = existingTurnosRows.map(r => {
      const copy = r.slice(0, turnosHeaders.length);
      while (copy.length < turnosHeaders.length) copy.push('');
      return copy;
    });

    const restoredRawRows = restoredObjects.map(o =>
      turnosHeaders.map(h => {
        if (h === 'admin_edited_fields') {
          return Array.isArray(o.admin_edited_fields) ? o.admin_edited_fields.join(',') : '';
        }
        return o[h] !== undefined && o[h] !== null ? o[h] : '';
      })
    );

    const finalTurnosData = [turnosHeaders, ...paddedExisting, ...restoredRawRows];
    const fechaColIdx = turnosHeaders.indexOf('fecha');
    const celularColIdx = turnosHeaders.indexOf('celular');
    const dniColIdx = turnosHeaders.indexOf('dni');
    if (finalTurnosData.length > 1) {
      if (fechaColIdx !== -1) {
        turnosSheet.getRange(2, fechaColIdx + 1, finalTurnosData.length - 1, 1).setNumberFormat('@');
      }
      if (celularColIdx !== -1) {
        turnosSheet.getRange(2, celularColIdx + 1, finalTurnosData.length - 1, 1).setNumberFormat('@');
      }
      if (dniColIdx !== -1) {
        turnosSheet.getRange(2, dniColIdx + 1, finalTurnosData.length - 1, 1).setNumberFormat('@');
      }
    }
    turnosSheet.getRange(1, 1, finalTurnosData.length, turnosHeaders.length).setValues(finalTurnosData);
    SpreadsheetApp.flush();

    const finalArchiveData = [archiveHeaders, ...remainingArchiveRows];
    if (finalArchiveData.length > 1 && aFechaIdx !== -1) {
      archiveSheet.getRange(2, aFechaIdx + 1, finalArchiveData.length - 1, 1).setNumberFormat('@');
    }
    archiveSheet.getRange(1, 1, finalArchiveData.length, archiveHeaders.length).setValues(finalArchiveData);
    if (archiveData.length > finalArchiveData.length) {
      const maxArchiveCols = Math.max(
        archiveData[0] ? archiveData[0].length : archiveHeaders.length,
        archiveHeaders.length
      );
      archiveSheet.getRange(
        finalArchiveData.length + 1,
        1,
        archiveData.length - finalArchiveData.length,
        maxArchiveCols
      ).clearContent();
    }
    SpreadsheetApp.flush();

    try {
      const auditSheet = getSheet(SHEETS.AUDITORIA);
      auditSheet.appendRow([
        new Date().toISOString(),
        'SYSTEM_RESTORE',
        'ALL',
        normalizedFecha,
        'RESTORE_TURNS',
        restoredRawRows.length + ' filas restauradas en ' + restoredGroups + ' bloques',
      ]);
    } catch (auditErr) {
      // No bloquear la restauración si falla la hoja de auditoría
    }

    return {
      ok: true,
      fecha: normalizedFecha,
      restoredGroups,
      restoredRows: restoredRawRows.length,
    };
  } finally {
    lock.releaseLock();
  }
}
