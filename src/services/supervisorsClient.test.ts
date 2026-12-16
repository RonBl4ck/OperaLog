import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as gasClient from './gasClient';
import {
  deactivateSupProfile,
  getSupDaySchedule,
  getSupRangeSchedule,
  saveSupProfile,
  saveSupRangeSchedule,
  unlockSupAccess,
} from './supervisorsClient';
import { createEmptyDayGuardia, makeEntryKey } from '../types/supervisors';

describe('supervisorsClient (Demo Mode)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(gasClient, 'isDemoMode').mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('unlocks VIEW_MONTH and PLANNER levels with distinct passwords and rejects invalid ones', async () => {
    await expect(unlockSupAccess('ver2026')).resolves.toEqual({ level: 'VIEW_MONTH' });
    await expect(unlockSupAccess('plan2026')).resolves.toEqual({ level: 'PLANNER' });
    await expect(unlockSupAccess('incorrecta')).rejects.toThrow(/incorrecta/i);
  });

  it('returns seeded BT day schedule and persists profile CRUD + range schedule updates', async () => {
    const todayRes = await getSupDaySchedule('2026-12-02', 'BT');
    expect(todayRes.profiles.length).toBeGreaterThan(0);
    expect(todayRes.profiles.some((p) => p.nombre === 'Anthony Arcos')).toBe(true);

    const saved = await saveSupProfile({
      profile: {
        id: 'sup-nuevo',
        nombre: 'Luis Mendoza',
        nombre_completo: 'MENDOZA LUIS',
        codigo_sap: '50019999',
        celular: '999888777',
        grupo: 'BT',
        roles: ['INSPECTOR'],
        empresas: ['COBRA', 'PA'],
        orden: 99,
        activo: true,
      },
      usuario: 'admin.pluz',
      supPassword: 'plan2026',
    });
    expect(saved.profile.id).toBe('sup-nuevo');

    await saveSupRangeSchedule({
      grupo: 'BT',
      entriesBySupDate: {
        [makeEntryKey('sup-nuevo', '2026-12-10')]: { shift: 'PE28' },
      },
      guardiasByDate: {
        '2026-12-10': {
          ...createEmptyDayGuardia('2026-12-10', 'BT'),
          referible_ids: ['sup-jose'],
          coordinacion_ids: ['sup-marco'],
        },
      },
      usuario: 'admin.pluz',
      supPassword: 'plan2026',
    });

    const range = await getSupRangeSchedule('2026-12-09', '2026-12-11', 'BT', 'ver2026');
    expect(range.entriesBySupDate[makeEntryKey('sup-nuevo', '2026-12-10')]?.shift).toBe('PE28');
    expect(range.guardiasByDate['2026-12-10']?.referible_ids).toEqual(['sup-jose']);

    await deactivateSupProfile({
      id: 'sup-nuevo',
      usuario: 'admin.pluz',
      supPassword: 'plan2026',
    });
    const afterDeactivate = await getSupRangeSchedule('2026-12-09', '2026-12-11', 'BT', 'ver2026');
    const deactivated = afterDeactivate.profiles.find((p) => p.id === 'sup-nuevo');
    expect(deactivated?.activo).toBe(false);
  });
});
