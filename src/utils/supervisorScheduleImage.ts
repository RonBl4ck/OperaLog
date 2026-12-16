import {
  makeEntryKey,
  type DayGuardia,
  type ScheduleDay,
  type ShiftBlock,
  type SupervisorDayEntry,
  type SupervisorProfile,
  type WeekSegment,
} from '../types/supervisors';
import {
  getBlockCellState,
  getContrataColor,
  parseIsoDateLocal,
  resolveDayCoordinators,
} from './supervisorSchedule';

export interface ScheduleImageParams {
  grupo: string;
  headerTitle: string;
  days: ScheduleDay[];
  weeks: WeekSegment[];
  profiles: SupervisorProfile[];
  entriesBySupDate: Record<string, SupervisorDayEntry>;
  guardiasByDate: Record<string, DayGuardia>;
  availableContratas: string[];
}

export const SHIFT_LEGEND_ITEMS: ReadonlyArray<{
  code: 'T' | 'F' | 'V' | 'C';
  label: string;
  bg: string;
  fg: string;
}> = [
  { code: 'T', label: 'Turno', bg: '#DBEAFE', fg: '#1E40AF' },
  { code: 'F', label: 'Franco', bg: '#DCFCE7', fg: '#166534' },
  { code: 'V', label: 'Vacaciones', bg: '#FEF08A', fg: '#854D0E' },
  { code: 'C', label: 'Compensatorio', bg: '#FFEDD5', fg: '#9A3412' },
];

const SHORT_MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

function shortPersonName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length <= 1) return name;
  return `${parts[0]} ${parts[1][0]}.`;
}

function formatRangeSubtitle(days: ScheduleDay[]): string {
  if (days.length === 0) return '';
  const first = parseIsoDateLocal(days[0].iso);
  const last = parseIsoDateLocal(days[days.length - 1].iso);
  const fStr = `${first.getDate()} ${SHORT_MONTHS[first.getMonth()] ?? ''}`;
  const lStr = `${last.getDate()} ${SHORT_MONTHS[last.getMonth()] ?? ''} ${last.getFullYear()}`;
  return `${fStr} – ${lStr} · ${days.length} día${days.length === 1 ? '' : 's'}`;
}

export interface ScheduleImageModel {
  rangeLabel: string;
  morningInspectors: SupervisorProfile[];
  afternoonInspectors: SupervisorProfile[];
  contrataLegend: Array<{ name: string; color: string }>;
  guardiaContacts: Array<{
    profile: SupervisorProfile;
    roleLabel: 'Referible' | 'Coordinación' | 'Ref / Coord';
    isReferible: boolean;
  }>;
  profilesById: Map<string, SupervisorProfile>;
}

export function buildScheduleImageModel(params: ScheduleImageParams): ScheduleImageModel {
  const { days, profiles, entriesBySupDate, guardiasByDate, availableContratas } = params;
  const profilesById = new Map(profiles.map((p) => [p.id, p]));

  const activeInspectors = profiles
    .filter((p) => p.activo && p.roles.includes('INSPECTOR'))
    .sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre));

  const morningInspectors: SupervisorProfile[] = [];
  const afternoonInspectors: SupervisorProfile[] = [];

  for (const sup of activeInspectors) {
    let hasMorning = false;
    let hasAfternoon = false;
    let hasOff = false;
    for (const d of days) {
      const shift = entriesBySupDate[makeEntryKey(sup.id, d.iso)]?.shift ?? '';
      if (shift === 'PE27' || shift === 'PE21') hasMorning = true;
      else if (shift === 'PE28') hasAfternoon = true;
      else if (shift === 'FDSO' || shift === 'VAC' || shift === 'COMP') hasOff = true;
    }
    if (hasMorning || (!hasAfternoon && hasOff)) {
      morningInspectors.push(sup);
    }
    if (hasAfternoon) {
      afternoonInspectors.push(sup);
    }
  }

  const contrataSet = new Set<string>(
    availableContratas.map((c) => c.trim().toUpperCase()).filter(Boolean),
  );
  for (const d of days) {
    for (const [key, entry] of Object.entries(entriesBySupDate)) {
      if (!key.endsWith(`__${d.iso}`)) continue;
      for (const emp of entry.empresas ?? []) {
        const clean = emp.trim().toUpperCase();
        if (clean) contrataSet.add(clean);
      }
    }
  }
  const contrataLegend = Array.from(contrataSet)
    .sort((a, b) => a.localeCompare(b))
    .map((name) => ({ name, color: getContrataColor(name) }));

  const contactMap = new Map<
    string,
    { profile: SupervisorProfile; isReferible: boolean; isCoordinador: boolean }
  >();
  const addRole = (profile: SupervisorProfile, role: 'REFERIBLE' | 'COORDINADOR') => {
    const existing = contactMap.get(profile.id) ?? {
      profile,
      isReferible: false,
      isCoordinador: false,
    };
    if (role === 'REFERIBLE') existing.isReferible = true;
    if (role === 'COORDINADOR') existing.isCoordinador = true;
    contactMap.set(profile.id, existing);
  };

  for (const d of days) {
    const g = guardiasByDate[d.iso];
    for (const id of g?.referible_ids ?? []) {
      const p = profilesById.get(id);
      if (p) addRole(p, 'REFERIBLE');
    }
    const coords = resolveDayCoordinators(d.iso, g, entriesBySupDate, profilesById);
    for (const c of coords) {
      if (c.profile) addRole(c.profile, 'COORDINADOR');
    }
  }

  const guardiaContacts = Array.from(contactMap.values())
    .sort((a, b) => a.profile.orden - b.profile.orden || a.profile.nombre.localeCompare(b.profile.nombre))
    .map(({ profile, isReferible, isCoordinador }) => ({
      profile,
      isReferible,
      roleLabel: (isReferible && isCoordinador
        ? 'Ref / Coord'
        : isReferible
          ? 'Referible'
          : 'Coordinación') as 'Referible' | 'Coordinación' | 'Ref / Coord',
    }));

  return {
    rangeLabel: formatRangeSubtitle(days),
    morningInspectors,
    afternoonInspectors,
    contrataLegend,
    guardiaContacts,
    profilesById,
  };
}

export interface MergedGuardiaSpan {
  startIdx: number;
  span: number;
  key: string;
  profile?: SupervisorProfile;
  companies: string[];
}

export function buildMergedSpans(
  items: Array<{ key: string; profile?: SupervisorProfile; companies: string[] }>,
): MergedGuardiaSpan[] {
  const spans: MergedGuardiaSpan[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const prev = spans[spans.length - 1];
    if (prev && item.key !== '' && prev.key === item.key) {
      prev.span += 1;
    } else {
      spans.push({
        startIdx: i,
        span: 1,
        key: item.key,
        profile: item.profile,
        companies: item.companies,
      });
    }
  }
  return spans;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function drawDotsRow(
  ctx: CanvasRenderingContext2D,
  companies: string[],
  centerX: number,
  y: number,
) {
  if (companies.length === 0) return;
  const radius = 3.5;
  const gap = 3;
  const totalW = companies.length * radius * 2 + (companies.length - 1) * gap;
  let startX = centerX - totalW / 2 + radius;
  for (const emp of companies) {
    ctx.beginPath();
    ctx.arc(startX, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = getContrataColor(emp);
    ctx.fill();
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.stroke();
    startX += radius * 2 + gap;
  }
}

export async function renderScheduleToCanvasBlob(params: ScheduleImageParams): Promise<Blob> {
  const { days, weeks, headerTitle, entriesBySupDate, guardiasByDate } = params;
  const model = buildScheduleImageModel(params);
  const isCompactWeek = days.length <= 7;

  const pad = 20;
  const leftColW = 215;
  const dayColW = days.length <= 7 ? 92 : days.length <= 14 ? 64 : 46;
  const tableW = leftColW + days.length * dayColW;
  const canvasW = Math.max(tableW + pad * 2, 760);

  const headerH = 56;
  const stripeH = 5;
  const legendRowH = 30;
  const hasContratas = model.contrataLegend.length > 0;
  const legendH = (hasContratas ? legendRowH * 2 : legendRowH) + 12;

  const weekRowH = 26;
  const dayRowH = 32;
  const refRowH = isCompactWeek ? 34 : 26;
  const coordRowH = isCompactWeek ? 42 : 34;
  const bannerH = 26;
  const supRowH = 40;

  const morningCount = Math.max(model.morningInspectors.length, 1);
  const afternoonCount = Math.max(model.afternoonInspectors.length, 1);
  const tableH =
    weekRowH +
    dayRowH +
    refRowH +
    coordRowH * 2 +
    bannerH +
    morningCount * supRowH +
    bannerH +
    afternoonCount * supRowH;

  // Pre-calculate contacts layout
  const contactsPerRow = Math.max(1, Math.floor((canvasW - pad * 2) / 280));
  const contactRows =
    model.guardiaContacts.length > 0
      ? Math.ceil(model.guardiaContacts.length / contactsPerRow)
      : 0;
  const contactsH = contactRows > 0 ? 34 + contactRows * 30 : 0;
  const footerH = 24;

  const canvasH =
    pad + headerH + stripeH + 12 + legendH + 12 + tableH + (contactsH > 0 ? 14 + contactsH : 0) + footerH + pad;

  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = canvasW * scale;
  canvas.height = canvasH * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No se pudo inicializar el lienzo para generar la imagen.');
  }
  ctx.scale(scale, scale);

  // Background
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, canvasW, canvasH);

  let y = pad;

  // 1. Corporate Header
  ctx.save();
  drawRoundedRect(ctx, pad, y, canvasW - pad * 2, headerH + stripeH, 10);
  ctx.clip();

  ctx.fillStyle = '#2B4D9B';
  ctx.fillRect(pad, y, canvasW - pad * 2, headerH);

  // PLUZ badge
  drawRoundedRect(ctx, pad + 14, y + 12, 66, 32, 7);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.fillStyle = '#2B4D9B';
  ctx.font = '900 15px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('PLUZ', pad + 47, y + 29);

  // Title & Range
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'left';
  ctx.font = '800 15px Inter, system-ui, sans-serif';
  ctx.fillText(headerTitle, pad + 94, y + 22);
  ctx.fillStyle = '#DBEAFE';
  ctx.font = '600 11px Inter, system-ui, sans-serif';
  ctx.fillText(model.rangeLabel, pad + 94, y + 40);

  // Bicolor stripe
  const stripeY = y + headerH;
  const yellowW = (canvasW - pad * 2) * 0.42;
  ctx.fillStyle = '#FBC140';
  ctx.fillRect(pad, stripeY, yellowW, stripeH);
  ctx.fillStyle = '#6CAB5E';
  ctx.fillRect(pad + yellowW, stripeY, canvasW - pad * 2 - yellowW, stripeH);
  ctx.restore();

  y += headerH + stripeH + 12;

  // 2. Legend Card (Turnos T/F/V/C + Contratas)
  drawRoundedRect(ctx, pad, y, canvasW - pad * 2, legendH, 8);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1;
  ctx.stroke();

  let lx = pad + 14;
  let ly = y + 20;
  ctx.fillStyle = '#64748B';
  ctx.font = '700 11px Inter, system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('Turnos:', lx, ly);
  lx += 52;

  for (const item of SHIFT_LEGEND_ITEMS) {
    const chipW = 20;
    drawRoundedRect(ctx, lx, ly - 9, chipW, 18, 4);
    ctx.fillStyle = item.bg;
    ctx.fill();
    ctx.fillStyle = item.fg;
    ctx.font = '800 10px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(item.code, lx + chipW / 2, ly);

    ctx.fillStyle = '#334155';
    ctx.font = '600 11px Inter, system-ui, sans-serif';
    ctx.textAlign = 'left';
    const labelText = `= ${item.label}`;
    ctx.fillText(labelText, lx + chipW + 5, ly);
    lx += chipW + ctx.measureText(labelText).width + 18;
  }

  if (hasContratas) {
    lx = pad + 14;
    ly += legendRowH;
    ctx.fillStyle = '#64748B';
    ctx.font = '700 11px Inter, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Contratas:', lx, ly);
    lx += 68;

    for (const c of model.contrataLegend) {
      ctx.beginPath();
      ctx.arc(lx + 4, ly, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = c.color;
      ctx.fill();
      ctx.fillStyle = '#1E293B';
      ctx.font = '700 11px Inter, system-ui, sans-serif';
      ctx.fillText(c.name, lx + 13, ly);
      lx += 13 + ctx.measureText(c.name).width + 16;
    }
  }

  y += legendH + 12;

  // 3. Table
  const tableX = pad;
  ctx.save();
  drawRoundedRect(ctx, tableX, y, tableW, tableH, 8);
  ctx.clip();
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(tableX, y, tableW, tableH);

  let ty = y;

  // Week Row
  ctx.fillStyle = '#2B4D9B';
  ctx.fillRect(tableX, ty, tableW, weekRowH);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 11px Inter, system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('Supervisor', tableX + 12, ty + weekRowH / 2);

  let wx = tableX + leftColW;
  weeks.forEach((w, idx) => {
    const ww = w.days.length * dayColW;
    if (idx > 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.fillRect(wx, ty, 2, weekRowH);
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.fillText(w.label, wx + ww / 2, ty + weekRowH / 2);
    wx += ww;
  });
  ty += weekRowH;

  // Day Row
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(tableX, ty, leftColW, dayRowH);
  ctx.fillStyle = '#64748B';
  ctx.font = '600 10px Inter, system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('Inspector / Cel.', tableX + 12, ty + dayRowH / 2);

  days.forEach((d, di) => {
    const dx = tableX + leftColW + di * dayColW;
    ctx.fillStyle = d.isWeekend ? '#FEF3C7' : '#F8FAFC';
    ctx.fillRect(dx, ty, dayColW, dayRowH);
    ctx.fillStyle = d.isWeekend ? '#92400E' : '#334155';
    ctx.textAlign = 'center';
    ctx.font = '800 11px Inter, system-ui, sans-serif';
    ctx.fillText(String(d.dayNum), dx + dayColW / 2, ty + 11);
    ctx.font = '600 9px Inter, system-ui, sans-serif';
    ctx.fillText(d.dow, dx + dayColW / 2, ty + 23);
  });
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(tableX, ty + dayRowH);
  ctx.lineTo(tableX + tableW, ty + dayRowH);
  ctx.stroke();
  ty += dayRowH;

  // Referible Row (merged consecutive identical spans)
  ctx.fillStyle = '#EEF3FB';
  ctx.fillRect(tableX, ty, tableW, refRowH);
  ctx.fillStyle = '#1E3A8A';
  ctx.font = '700 10px Inter, system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('Referible (19:00 - 07:00)', tableX + 12, ty + refRowH / 2);

  const refItems = days.map((d) => {
    const g = guardiasByDate[d.iso];
    const refP = (g?.referible_ids ?? [])
      .map((id) => model.profilesById.get(id))
      .find((p): p is SupervisorProfile => Boolean(p));
    return { key: refP ? refP.id : '', profile: refP, companies: [] as string[] };
  });
  const refSpans = buildMergedSpans(refItems);

  for (const sp of refSpans) {
    const sx = tableX + leftColW + sp.startIdx * dayColW;
    const sw = sp.span * dayColW;
    ctx.strokeStyle = '#CBD5E1';
    ctx.beginPath();
    ctx.moveTo(sx, ty);
    ctx.lineTo(sx, ty + refRowH);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#1E3A8A';
    if (sp.profile) {
      const showPhone = (isCompactWeek || sw >= 160) && Boolean(sp.profile.celular);
      const label = sw >= 120 ? sp.profile.nombre : shortPersonName(sp.profile.nombre);
      ctx.font = '700 10px Inter, system-ui, sans-serif';
      ctx.fillText(
        label,
        sx + sw / 2,
        showPhone ? ty + 12 : ty + refRowH / 2,
        sw - 8,
      );
      if (showPhone) {
        ctx.font = '600 9px Inter, system-ui, sans-serif';
        ctx.fillText(sp.profile.celular, sx + sw / 2, ty + 25, sw - 8);
      }
    } else {
      ctx.font = '700 10px Inter, system-ui, sans-serif';
      ctx.fillText('—', sx + sw / 2, ty + refRowH / 2);
    }
  }
  ctx.strokeStyle = '#E2E8F0';
  ctx.beginPath();
  ctx.moveTo(tableX, ty + refRowH);
  ctx.lineTo(tableX + tableW, ty + refRowH);
  ctx.stroke();
  ty += refRowH;

  // Coordinación 1 & 2 Rows (merged consecutive identical spans)
  ([0, 1] as const).forEach((slotIdx) => {
    ctx.fillStyle = '#F0FDF4';
    ctx.fillRect(tableX, ty, tableW, coordRowH);
    ctx.fillStyle = '#166534';
    ctx.font = '700 10px Inter, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`Coordinación ${slotIdx + 1} (07:00 - 19:00)`, tableX + 12, ty + coordRowH / 2);

    const coordItems = days.map((d) => {
      const resolved = resolveDayCoordinators(
        d.iso,
        guardiasByDate[d.iso],
        entriesBySupDate,
        model.profilesById,
      )[slotIdx];
      return {
        key: resolved.profile ? `${resolved.profile.id}|${resolved.companies.join(',')}` : '',
        profile: resolved.profile,
        companies: resolved.companies,
      };
    });
    const coordSpans = buildMergedSpans(coordItems);

    for (const sp of coordSpans) {
      const sx = tableX + leftColW + sp.startIdx * dayColW;
      const sw = sp.span * dayColW;
      ctx.strokeStyle = '#CBD5E1';
      ctx.beginPath();
      ctx.moveTo(sx, ty);
      ctx.lineTo(sx, ty + coordRowH);
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#166534';
      if (sp.profile) {
        const showPhone = (isCompactWeek || sw >= 160) && Boolean(sp.profile.celular);
        const label = sw >= 120 ? sp.profile.nombre : shortPersonName(sp.profile.nombre);
        ctx.font = '700 10px Inter, system-ui, sans-serif';
        ctx.fillText(
          label,
          sx + sw / 2,
          showPhone ? ty + 12 : ty + 14,
          sw - 8,
        );
        if (showPhone) {
          ctx.font = '600 9px Inter, system-ui, sans-serif';
          ctx.fillText(sp.profile.celular, sx + sw / 2, ty + 24, sw - 8);
        }
        if (sp.companies.length > 0) {
          drawDotsRow(
            ctx,
            sp.companies,
            sx + sw / 2,
            showPhone ? ty + 35 : ty + 27,
          );
        }
      } else {
        ctx.font = '700 10px Inter, system-ui, sans-serif';
        ctx.fillText('—', sx + sw / 2, ty + coordRowH / 2);
      }
    }
    ctx.strokeStyle = '#E2E8F0';
    ctx.beginPath();
    ctx.moveTo(tableX, ty + coordRowH);
    ctx.lineTo(tableX + tableW, ty + coordRowH);
    ctx.stroke();
    ty += coordRowH;
  });

  const shiftsStartY = ty;

  // Shift Blocks (Morning & Afternoon)
  const drawShiftBlock = (block: ShiftBlock, list: SupervisorProfile[]) => {
    const isMorning = block === 'MORNING';
    ctx.fillStyle = isMorning ? 'rgba(251, 193, 64, 0.25)' : 'rgba(60, 90, 159, 0.14)';
    ctx.fillRect(tableX, ty, tableW, bannerH);
    ctx.fillStyle = isMorning ? '#78350F' : '#1E3A8A';
    ctx.font = '800 11px Inter, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(
      isMorning
        ? 'TURNO MAÑANA — 08:00 a 16:00 HRS (PE27)'
        : 'TURNO TARDE — 16:00 a 24:00 HRS (PE28)',
      tableX + 12,
      ty + bannerH / 2,
    );
    ty += bannerH;

    if (list.length === 0) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(tableX, ty, tableW, supRowH);
      ctx.fillStyle = '#64748B';
      ctx.font = '500 11px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Sin inspectores asignados en este turno.', tableX + tableW / 2, ty + supRowH / 2);
      ty += supRowH;
      return;
    }

    for (const sup of list) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(tableX, ty, leftColW, supRowH);
      ctx.fillStyle = '#0F172A';
      ctx.font = '700 11px Inter, system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(sup.nombre, tableX + 12, ty + 14);
      ctx.fillStyle = '#64748B';
      ctx.font = '500 10px Inter, system-ui, sans-serif';
      ctx.fillText(sup.celular || 'Sin cel.', tableX + 12, ty + 28);

      days.forEach((d, di) => {
        const dx = tableX + leftColW + di * dayColW;
        const entry = entriesBySupDate[makeEntryKey(sup.id, d.iso)];
        const shift = entry?.shift ?? '';
        const cellState = getBlockCellState(shift, block);
        const entryEmpresas = cellState.mark === 'T' ? (entry?.empresas ?? []) : [];

        let bg = '#FFFFFF';
        let fg = '#94A3B8';
        if (cellState.blocked) {
          bg = '#F1F5F9';
        } else if (cellState.mark === 'T') {
          bg = isMorning ? '#DBEAFE' : '#EDE9FE';
          fg = isMorning ? '#1E40AF' : '#5B21B6';
        } else if (cellState.mark === 'F') {
          bg = '#DCFCE7';
          fg = '#166534';
        } else if (cellState.mark === 'V') {
          bg = '#FEF08A';
          fg = '#854D0E';
        } else if (cellState.mark === 'C') {
          bg = '#FFEDD5';
          fg = '#9A3412';
        }

        ctx.fillStyle = bg;
        ctx.fillRect(dx, ty, dayColW, supRowH);

        if (cellState.mark) {
          ctx.fillStyle = fg;
          ctx.font = '800 12px Inter, system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(
            cellState.mark,
            dx + dayColW / 2,
            entryEmpresas.length > 0 ? ty + 15 : ty + supRowH / 2,
          );
          if (entryEmpresas.length > 0) {
            drawDotsRow(ctx, entryEmpresas, dx + dayColW / 2, ty + 30);
          }
        }
      });

      ctx.strokeStyle = '#E2E8F0';
      ctx.beginPath();
      ctx.moveTo(tableX, ty + supRowH);
      ctx.lineTo(tableX + tableW, ty + supRowH);
      ctx.stroke();
      ty += supRowH;
    }
  };

  drawShiftBlock('MORNING', model.morningInspectors);
  drawShiftBlock('AFTERNOON', model.afternoonInspectors);

  // Vertical grid lines (skip Referible/Coord rows so merged spans stay clean)
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(tableX + leftColW, y + weekRowH);
  ctx.lineTo(tableX + leftColW, y + tableH);
  days.forEach((d, di) => {
    const dx = tableX + leftColW + di * dayColW;
    // Day header row
    ctx.moveTo(dx, y + weekRowH);
    ctx.lineTo(dx, y + weekRowH + dayRowH);
    // Morning & Afternoon blocks
    ctx.moveTo(dx, shiftsStartY);
    ctx.lineTo(dx, y + tableH);
    if (di > 0 && d.dow === 'LU') {
      ctx.save();
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(dx, y + weekRowH);
      ctx.lineTo(dx, y + weekRowH + dayRowH);
      ctx.moveTo(dx, shiftsStartY);
      ctx.lineTo(dx, y + tableH);
      ctx.stroke();
      ctx.restore();
    }
  });
  ctx.stroke();
  ctx.restore();

  // Outer table border
  drawRoundedRect(ctx, tableX, y, tableW, tableH, 8);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1;
  ctx.stroke();

  y += tableH;

  // 4. Guardia Contacts Directory
  if (model.guardiaContacts.length > 0) {
    y += 14;
    drawRoundedRect(ctx, pad, y, canvasW - pad * 2, contactsH, 8);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.stroke();

    ctx.fillStyle = '#0F172A';
    ctx.font = '700 11px Inter, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Contactos de Guardia (Referible y Coordinación)', pad + 14, y + 18);

    const colW = (canvasW - pad * 2 - 28) / contactsPerRow;
    model.guardiaContacts.forEach((c, idx) => {
      const row = Math.floor(idx / contactsPerRow);
      const col = idx % contactsPerRow;
      const cx = pad + 14 + col * colW;
      const cy = y + 40 + row * 30;

      drawRoundedRect(ctx, cx, cy - 10, 68, 18, 4);
      ctx.fillStyle = c.isReferible ? '#DBEAFE' : '#DCFCE7';
      ctx.fill();
      ctx.fillStyle = c.isReferible ? '#1E3A8A' : '#166534';
      ctx.font = '700 9px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(c.roleLabel.toUpperCase(), cx + 34, cy - 1);

      ctx.fillStyle = '#0F172A';
      ctx.font = '700 11px Inter, system-ui, sans-serif';
      ctx.textAlign = 'left';
      const text = `${c.profile.nombre}${c.profile.celular ? ` · ${c.profile.celular}` : ''}`;
      ctx.fillText(text, cx + 76, cy - 1);
    });
    y += contactsH;
  }

  // 5. Footer
  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 10px Inter, system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('OperaLog · PLUZ', canvasW - pad, y + 16);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('No se pudo generar la imagen PNG.'));
        return;
      }
      resolve(blob);
    }, 'image/png');
  });
}

export async function copyScheduleImageToClipboard(
  params: ScheduleImageParams,
): Promise<'copied' | 'downloaded'> {
  const blob = await renderScheduleToCanvasBlob(params);
  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.write === 'function' &&
    typeof ClipboardItem !== 'undefined'
  ) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      return 'copied';
    } catch {
      // Fallback to PNG download if clipboard image write is blocked
    }
  }

  const startIso = params.days[0]?.iso ?? 'inicio';
  const endIso = params.days[params.days.length - 1]?.iso ?? 'fin';
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `Rol_Supervisores_PLUZ_${params.grupo}_${startIso}_a_${endIso}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return 'downloaded';
}
