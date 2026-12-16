import { describe, expect, it } from 'vitest';
import {
  buildMergedSpans,
  buildScheduleImageModel,
  SHIFT_LEGEND_ITEMS,
} from './supervisorScheduleImage';
import { buildCustomWeekSegments } from './supervisorSchedule';
import {
  COORD_SLOT_1_ID,
  createEmptyDayGuardia,
  makeEntryKey,
  type ShiftCode,
  type SupervisorProfile,
} from '../types/supervisors';

const PROFILES: SupervisorProfile[] = [
  {
    id: 'sup-jose',
    nombre: 'Jose Rodriguez',
    nombre_completo: 'RODRIGUEZ JOSE',
    codigo_sap: '50001101',
    celular: '949026969',
    grupo: 'BT',
    roles: ['REFERIBLE', 'COORDINADOR'],
    empresas: [],
    orden: 1,
    activo: true,
  },
  {
    id: 'sup-anthony',
    nombre: 'Anthony Arcos',
    nombre_completo: 'ARCOS ANTHONY',
    codigo_sap: '50010078',
    celular: '938181449',
    grupo: 'BT',
    roles: ['INSPECTOR'],
    empresas: [],
    orden: 2,
    activo: true,
  },
  {
    id: 'sup-cesar',
    nombre: 'Cesar Ugarte',
    nombre_completo: 'UGARTE CESAR',
    codigo_sap: '50002749',
    celular: '985547801',
    grupo: 'BT',
    roles: ['INSPECTOR'],
    empresas: [],
    orden: 3,
    activo: true,
  },
  {
    id: 'sup-fidel',
    nombre: 'Fidel de la Cruz',
    nombre_completo: 'DE LA CRUZ FIDEL',
    codigo_sap: '',
    celular: '976406119',
    grupo: 'BT',
    roles: ['INSPECTOR'],
    empresas: [],
    orden: 4,
    activo: true,
  },
];

describe('supervisorScheduleImage', () => {
  it('includes T, F, V, C in SHIFT_LEGEND_ITEMS', () => {
    expect(SHIFT_LEGEND_ITEMS.map((item) => item.code)).toEqual(['T', 'F', 'V', 'C']);
  });

  it('builds image model filtering unassigned inspectors, keeping block separation, contrata colors, and guardia contacts', () => {
    const { days, weeks } = buildCustomWeekSegments('2026-12-14', '2026-12-16');

    const model = buildScheduleImageModel({
      grupo: 'BT',
      headerTitle: 'EMERGENCIA DE BAJA TENSIÓN',
      days,
      weeks,
      profiles: PROFILES,
      entriesBySupDate: {
        [makeEntryKey('sup-anthony', '2026-12-14')]: { shift: 'PE27', empresas: ['ALFACO'] },
        [makeEntryKey('sup-cesar', '2026-12-14')]: { shift: 'PE28', empresas: ['COBRA'] },
        [makeEntryKey(COORD_SLOT_1_ID, '2026-12-14')]: {
          shift: 'sup-jose' as ShiftCode,
          empresas: ['ALFACO'],
        },
      },
      guardiasByDate: {
        '2026-12-14': {
          ...createEmptyDayGuardia('2026-12-14', 'BT'),
          referible_ids: ['sup-jose'],
          coordinacion_ids: ['sup-jose'],
        },
      },
      availableContratas: ['ALFACO', 'COBRA'],
    });

    expect(model.rangeLabel).toBe('14 Dic – 16 Dic 2026 · 3 días');
    expect(model.morningInspectors.map((p) => p.id)).toEqual(['sup-anthony']);
    expect(model.afternoonInspectors.map((p) => p.id)).toEqual(['sup-cesar']);
    expect(model.contrataLegend).toEqual([
      { name: 'ALFACO', color: '#EF4444' },
      { name: 'COBRA', color: '#2563EB' },
    ]);
    expect(model.guardiaContacts).toHaveLength(1);
    expect(model.guardiaContacts[0].profile.nombre).toBe('Jose Rodriguez');
    expect(model.guardiaContacts[0].profile.celular).toBe('949026969');
    expect(model.guardiaContacts[0].roleLabel).toBe('Ref / Coord');
  });

  it('merges consecutive identical Referible/Coordinator days into spans and splits on changes or empty days', () => {
    const jose = PROFILES[0];
    const anthony = PROFILES[1];
    const spans = buildMergedSpans([
      { key: 'sup-jose', profile: jose, companies: [] },
      { key: 'sup-jose', profile: jose, companies: [] },
      { key: 'sup-jose', profile: jose, companies: [] },
      { key: '', profile: undefined, companies: [] },
      { key: '', profile: undefined, companies: [] },
      { key: 'sup-anthony|ALFACO', profile: anthony, companies: ['ALFACO'] },
      { key: 'sup-anthony|COBRA', profile: anthony, companies: ['COBRA'] },
    ]);

    expect(spans).toHaveLength(5);
    expect(spans[0]).toMatchObject({ startIdx: 0, span: 3, key: 'sup-jose' });
    expect(spans[1]).toMatchObject({ startIdx: 3, span: 1, key: '' });
    expect(spans[2]).toMatchObject({ startIdx: 4, span: 1, key: '' });
    expect(spans[3]).toMatchObject({ startIdx: 5, span: 1, companies: ['ALFACO'] });
    expect(spans[4]).toMatchObject({ startIdx: 6, span: 1, companies: ['COBRA'] });
  });
});
