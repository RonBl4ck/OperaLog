import { describe, expect, it } from 'vitest';
import {
  applyBlockShiftClick,
  applyCompanyBrushToCoordSlot,
  applyCompanyBrushToEntry,
  buildCustomWeekSegments,
  buildFourWeekRange,
  formatDayGuardiaForWhatsApp,
  getBlockCellState,
  getContrataColor,
  shiftFourWeekAnchor,
  validateSupervisorSchedule,
} from './supervisorSchedule';
import { createEmptyDayGuardia, type SupervisorProfile } from '../types/supervisors';

describe('supervisorSchedule date segmentation', () => {
  it('builds a 28-day Monday-to-Sunday 4-week block segmented into 4 weeks of 7 days', () => {
    const res = buildFourWeekRange('2026-11-05'); // Thursday
    expect(res.days).toHaveLength(28);
    expect(res.days[0].iso).toBe('2026-11-02'); // Monday
    expect(res.days[0].dow).toBe('LU');
    expect(res.days[27].iso).toBe('2026-11-29'); // Sunday
    expect(res.weeks).toHaveLength(4);
    expect(res.weeks.every((w) => w.days.length === 7)).toBe(true);
  });

  it('shifts four-week anchor forward and backward by 28 days', () => {
    expect(shiftFourWeekAnchor('2026-11-02', 1)).toBe('2026-11-30');
    expect(shiftFourWeekAnchor('2026-11-30', -1)).toBe('2026-11-02');
  });

  it('segments an arbitrary custom date range by Monday-to-Sunday calendar weeks', () => {
    const res = buildCustomWeekSegments('2026-10-29', '2026-11-04'); // Thu -> Wed (2 weeks)
    expect(res.days).toHaveLength(7);
    expect(res.weeks).toHaveLength(2);
    expect(res.weeks[0].days.map((d) => d.iso)).toEqual([
      '2026-10-29',
      '2026-10-30',
      '2026-10-31',
      '2026-11-01',
    ]);
    expect(res.weeks[1].days.map((d) => d.iso)).toEqual([
      '2026-11-02',
      '2026-11-03',
      '2026-11-04',
    ]);
  });
});

describe('supervisorSchedule morning/afternoon mutual exclusion', () => {
  it('blocks morning cell when supervisor is already assigned to afternoon (PE28)', () => {
    const morningView = getBlockCellState('PE28', 'MORNING');
    expect(morningView.blocked).toBe(true);
    expect(morningView.mark).toBe('');

    const clickRes = applyBlockShiftClick('PE28', 'MORNING', 'WORK');
    expect(clickRes.next).toBe('PE28');
    expect(clickRes.rejectedReason).toBeTruthy();
  });

  it('blocks afternoon cell when supervisor is already assigned to morning (PE27)', () => {
    const afternoonView = getBlockCellState('PE27', 'AFTERNOON');
    expect(afternoonView.blocked).toBe(true);
    expect(afternoonView.mark).toBe('');

    const clickRes = applyBlockShiftClick('PE27', 'AFTERNOON', 'WORK');
    expect(clickRes.next).toBe('PE27');
    expect(clickRes.rejectedReason).toBeTruthy();
  });

  it('allows setting PE27 on morning, PE28 on afternoon, and reflects FDSO/VAC/COMP on both blocks', () => {
    expect(applyBlockShiftClick('', 'MORNING', 'WORK').next).toBe('PE27');
    expect(applyBlockShiftClick('', 'AFTERNOON', 'WORK').next).toBe('PE28');
    expect(applyBlockShiftClick('PE27', 'MORNING', '').next).toBe('');
    expect(applyBlockShiftClick('', 'MORNING', 'COMP').next).toBe('COMP');
    expect(getBlockCellState('FDSO', 'MORNING').mark).toBe('F');
    expect(getBlockCellState('FDSO', 'AFTERNOON').mark).toBe('F');
    expect(getBlockCellState('VAC', 'MORNING').mark).toBe('V');
    expect(getBlockCellState('VAC', 'AFTERNOON').mark).toBe('V');
    expect(getBlockCellState('COMP', 'MORNING').mark).toBe('C');
    expect(getBlockCellState('COMP', 'AFTERNOON').mark).toBe('C');
  });
});

describe('validateSupervisorSchedule', () => {
  it('detects quick turnaround PE28 -> PE27 and uncovered slots', () => {
    const profiles: SupervisorProfile[] = [
      {
        id: 's1',
        nombre: 'Anthony Arcos',
        nombre_completo: 'ARCOS REYES ANTHONY',
        codigo_sap: '50010078',
        celular: '938181449',
        grupo: 'BT',
        roles: ['INSPECTOR'],
        empresas: ['ALFACO', 'COBRA'],
        orden: 1,
        activo: true,
      },
    ];
    const { days } = buildCustomWeekSegments('2026-11-02', '2026-11-03');
    const result = validateSupervisorSchedule(
      profiles,
      {
        's1__2026-11-02': { shift: 'PE28' },
        's1__2026-11-03': { shift: 'PE27' },
      },
      days,
    );
    expect(result.cellWarnings.has('s1__2026-11-03')).toBe(true);
    expect(result.alerts.some((a) => a.title.includes('Descanso corto'))).toBe(true);
    expect(result.coverageMorning['2026-11-02']).toBe(0);
    expect(result.coverageAfternoon['2026-11-02']).toBe(1);
  });
});

describe('formatDayGuardiaForWhatsApp', () => {
  it('builds a clean WhatsApp summary with referible, coordinacion and shifts', () => {
    const guardia = {
      ...createEmptyDayGuardia('2026-10-30', 'BT'),
      referible_ids: ['p-jose'],
      coordinacion_ids: ['p-jose', 'p-marco'],
    };
    const profilesById: Record<string, SupervisorProfile> = {
      'p-jose': {
        id: 'p-jose',
        nombre: 'Jose Rodriguez',
        nombre_completo: 'RODRIGUEZ JOSE',
        codigo_sap: '',
        celular: '949026969',
        grupo: 'BT',
        roles: ['REFERIBLE', 'COORDINADOR'],
        empresas: [],
        orden: 1,
        activo: true,
      },
      'p-marco': {
        id: 'p-marco',
        nombre: 'Marco Huaraquispe',
        nombre_completo: 'HUARAQUISPE MARCO',
        codigo_sap: '',
        celular: '985639528',
        grupo: 'BT',
        roles: ['COORDINADOR'],
        empresas: [],
        orden: 2,
        activo: true,
      },
    };
    const text = formatDayGuardiaForWhatsApp(
      '2026-10-30',
      'EMERGENCIA DE BAJA TENSIÓN',
      guardia,
      [{ name: 'Anthony Arcos', companies: ['ALFACO', 'COBRA'], phone: '938181449' }],
      [],
      profilesById,
    );
    expect(text).toContain('EMERGENCIA DE BAJA TENSIÓN');
    expect(text).toContain('Jose Rodriguez');
    expect(text).toContain('Anthony Arcos');
    expect(text).toContain('ALFACO / COBRA');
  });
});

describe('contrata color palette & per-day brush helpers', () => {
  it('returns consistent colors with ALFACO in red and deterministic fallback', () => {
    expect(getContrataColor('ALFACO')).toBe('#EF4444');
    expect(getContrataColor(' alfaco ')).toBe('#EF4444');
    expect(getContrataColor('NUEVA_CONTRATA')).toBe(getContrataColor('nueva_contrata'));
  });

  it('adds multiple contratas, removes individual ones, clears all, and rejects non-work cells', () => {
    const emptyRes = applyCompanyBrushToEntry(undefined, 'MORNING', 'ALFACO', 'add');
    expect(emptyRes.changed).toBe(false);
    expect(emptyRes.rejectedReason).toBeTruthy();

    const fdsoRes = applyCompanyBrushToEntry({ shift: 'FDSO' }, 'MORNING', 'ALFACO', 'add');
    expect(fdsoRes.changed).toBe(false);
    expect(fdsoRes.rejectedReason).toBeTruthy();

    const blockedRes = applyCompanyBrushToEntry({ shift: 'PE28' }, 'MORNING', 'ALFACO', 'add');
    expect(blockedRes.changed).toBe(false);
    expect(blockedRes.rejectedReason).toBeTruthy();

    const add1 = applyCompanyBrushToEntry({ shift: 'PE27' }, 'MORNING', 'ALFACO', 'add');
    expect(add1).toEqual({ nextCompanies: ['ALFACO'], changed: true });

    const add2 = applyCompanyBrushToEntry(
      { shift: 'PE27', empresas: add1.nextCompanies },
      'MORNING',
      'COBRA',
      'add',
    );
    expect(add2).toEqual({ nextCompanies: ['ALFACO', 'COBRA'], changed: true });

    const remove1 = applyCompanyBrushToEntry(
      { shift: 'PE27', empresas: add2.nextCompanies },
      'MORNING',
      'ALFACO',
      'remove',
    );
    expect(remove1).toEqual({ nextCompanies: ['COBRA'], changed: true });

    const clearAll = applyCompanyBrushToEntry(
      { shift: 'PE27', empresas: add2.nextCompanies },
      'MORNING',
      null,
      'clear',
    );
    expect(clearAll).toEqual({ nextCompanies: [], changed: true });
  });

  it('assigns and clears contratas on coordinator slots and rejects unassigned slot', () => {
    const emptyCoord = applyCompanyBrushToCoordSlot(undefined, '', 'ALFACO', 'add');
    expect(emptyCoord.changed).toBe(false);
    expect(emptyCoord.rejectedReason).toBeTruthy();

    const added = applyCompanyBrushToCoordSlot(undefined, 'sup-jose', 'ALFACO', 'add');
    expect(added).toEqual({ nextCompanies: ['ALFACO'], changed: true });

    const cleared = applyCompanyBrushToCoordSlot(
      { shift: 'sup-jose' as never, empresas: ['ALFACO'] },
      'sup-jose',
      null,
      'clear',
    );
    expect(cleared).toEqual({ nextCompanies: [], changed: true });
  });
});
