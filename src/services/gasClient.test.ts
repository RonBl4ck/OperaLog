import { afterEach, describe, expect, it, vi } from 'vitest';
import { getTodayIsoDate, getTurn, isDemoMode, login, saveTurn, updateTurnRow } from './gasClient';

describe('login ver_historico flag', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns ver_historico=true for admin.pluz and false for restricted group admins', async () => {
    if (!isDemoMode()) {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        const isGeneral = url.includes('usuario=admin.pluz');
        return {
          ok: true,
          json: async () => ({
            ok: true,
            user: {
              usuario: isGeneral ? 'admin.pluz' : 'admin.bt',
              rol: 'ADMIN',
              contratista: 'ALL',
              nombre_mostrar: isGeneral ? 'Administrador PLUZ' : 'Administrador BT',
              grupo: isGeneral ? 'ALL' : 'BT',
              ver_historico: isGeneral,
            },
            catalogs: [],
            contratas: [],
          }),
        } as Response;
      });
    }

    const general = await login('admin.pluz', '1234');
    expect(general.rol).toBe('ADMIN');
    expect(general.ver_historico).toBe(true);

    const btAdmin = await login('admin.bt', '1234');
    expect(btAdmin.rol).toBe('ADMIN');
    expect(btAdmin.ver_historico).toBe(false);
  });
});

describe('updateTurnRow', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('rejects non-ADMIN users and non-today dates', async () => {
    const today = getTodayIsoDate();
    await expect(
      updateTurnRow({
        id: 'row-1',
        fecha: today,
        contratista: 'ALFA',
        changes: { celular: '999000111' },
        usuario: 'contrata.alfa',
        rol: 'CONTRATA',
      }),
    ).rejects.toThrow(/ADMIN/i);

    await expect(
      updateTurnRow({
        id: 'row-1',
        fecha: '2025-01-01',
        contratista: 'ALFA',
        changes: { celular: '999000111' },
        usuario: 'admin.pluz',
        rol: 'ADMIN',
        userGrupo: 'ALL',
      }),
    ).rejects.toThrow(/hoy/i);
  });

  it('updates a cell, validates group scope in demo mode, and normalizes admin_edited_fields', async () => {
    const today = getTodayIsoDate();
    if (!isDemoMode()) {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          changedFields: ['celular'],
          row: {
            id: 'row-bt-1',
            fecha: today,
            contratista: 'ALFA',
            grupo: 'BT',
            frente: 'RECLAMOS',
            nombres: 'Pedro Castillo',
            usuario_ssam: 'PCASTILLO',
            celular: '900111222',
            actividad: 'RECLAMISTA',
            skill: 'TOMA',
            horario: '06:00 - 22:00',
            updated_by: 'admin.bt',
            admin_edited_fields: 'celular',
          },
        }),
      } as Response);

      const res = await updateTurnRow({
        id: 'row-bt-1',
        fecha: today,
        contratista: 'ALFA',
        changes: { celular: '900111222' },
        usuario: 'admin.bt',
        rol: 'ADMIN',
        userGrupo: 'BT',
      });

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(res.ok).toBe(true);
      expect(res.row.celular).toBe('900111222');
      expect(res.row.admin_edited_fields).toEqual(['celular']);
      return;
    }

    await saveTurn({
      fecha: today,
      contratista: 'ALFA',
      grupo: 'BT',
      usuario: 'contrata.alfa',
      rows: [
        {
          id: 'row-bt-1',
          fecha: today,
          contratista: 'ALFA',
          grupo: 'BT',
          frente: 'RECLAMOS',
          nombres: 'Pedro Castillo',
          usuario_ssam: 'PCASTILLO',
          celular: '987654321',
          actividad: 'RECLAMISTA',
          skill: 'TOMA',
          horario: '06:00 - 22:00',
        },
      ],
    });

    await expect(
      updateTurnRow({
        id: 'row-bt-1',
        fecha: today,
        contratista: 'ALFA',
        changes: { celular: '900111222' },
        usuario: 'admin.ap',
        rol: 'ADMIN',
        userGrupo: 'AP',
      }),
    ).rejects.toThrow(/grupo/i);

    const firstEdit = await updateTurnRow({
      id: 'row-bt-1',
      fecha: today,
      contratista: 'ALFA',
      changes: { celular: '900111222' },
      usuario: 'admin.bt',
      rol: 'ADMIN',
      userGrupo: 'BT',
    });
    expect(firstEdit.ok).toBe(true);
    expect(firstEdit.row.celular).toBe('900111222');
    expect(firstEdit.row.admin_edited_fields).toEqual(['celular']);
    expect(firstEdit.row.updated_by).toBe('admin.bt');

    const secondEdit = await updateTurnRow({
      id: 'row-bt-1',
      fecha: today,
      contratista: 'ALFA',
      changes: { horario: '07:00 - 16:00' },
      usuario: 'admin.bt',
      rol: 'ADMIN',
      userGrupo: 'BT',
    });
    expect(secondEdit.row.admin_edited_fields).toEqual(['celular', 'horario']);

    const fetched = await getTurn(today, 'ALFA', 'ADMIN');
    expect(fetched[0].celular).toBe('900111222');
    expect(fetched[0].admin_edited_fields).toEqual(['celular', 'horario']);
  });
});

describe('GAS cache-busting and sessionStorage revalidation', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.resetModules();
    sessionStorage.clear();
  });

  async function loadLiveGasClient() {
    vi.resetModules();
    vi.stubEnv('VITE_GAS_URL', 'https://script.google.com/macros/s/test-deploy/exec');
    return import('./gasClient');
  }

  it('appends cache-buster _t and uses cache: no-store on gasGet requests', async () => {
    const client = await loadLiveGasClient();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ok: true, rows: [] }),
    } as Response);

    await client.getTurn('2026-11-23', 'ALL', 'ADMIN');

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = fetchSpy.mock.calls[0];
    const parsedUrl = new URL(String(calledUrl));
    expect(parsedUrl.searchParams.get('action')).toBe('getTurn');
    expect(parsedUrl.searchParams.get('_t')).toMatch(/^\d+$/);
    expect(init).toMatchObject({ method: 'GET', cache: 'no-store' });
  });

  it('bypasses sessionStorage cache when forceRefresh=true and clears cache on clearSessionDataCache', async () => {
    const client = await loadLiveGasClient();
    sessionStorage.setItem(
      'operalog_cache_catalogs_v2',
      JSON.stringify([
        { tipo: 'HORARIO', frente: 'ALL', valor: 'OLD', orden: 1, activo: true, grupo: 'ALL' },
      ]),
    );
    sessionStorage.setItem(
      'operalog_cache_contratas_meta_v2',
      JSON.stringify([{ nombre: 'OLD_CONTRATA', grupo: 'BT' }]),
    );
    sessionStorage.setItem('operalog_cache_contratas_v2', JSON.stringify(['OLD_CONTRATA']));

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('action=getAllCatalogs')) {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            catalogs: [
              { tipo: 'HORARIO', frente: 'ALL', valor: 'FRESH', orden: 1, activo: true, grupo: 'ALL' },
            ],
          }),
        } as Response;
      }
      return {
        ok: true,
        json: async () => ({
          ok: true,
          contratas: ['NEW_CONTRATA'],
          contratasMeta: [{ nombre: 'NEW_CONTRATA', grupo: 'BT' }],
        }),
      } as Response;
    });

    expect(client.readCachedCatalogs(true)?.[0]?.valor).toBe('OLD');
    expect(client.readCachedContratasMeta()?.[0]?.nombre).toBe('OLD_CONTRATA');

    const freshCatalogs = await client.getCatalogs(true, undefined, { forceRefresh: true });
    const freshMeta = await client.getContratasMeta({ forceRefresh: true });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(freshCatalogs[0].valor).toBe('FRESH');
    expect(freshMeta).toEqual([{ nombre: 'NEW_CONTRATA', grupo: 'BT' }]);
    expect(JSON.parse(sessionStorage.getItem('operalog_cache_contratas_v2') || '[]')).toEqual([
      'NEW_CONTRATA',
    ]);

    client.clearSessionDataCache();
    expect(sessionStorage.getItem('operalog_cache_catalogs_v2')).toBeNull();
    expect(sessionStorage.getItem('operalog_cache_contratas_v2')).toBeNull();
    expect(sessionStorage.getItem('operalog_cache_contratas_meta_v2')).toBeNull();
  });

  it('merges scoped saveCatalog updates into SESSION_CATALOGS without dropping other groups', async () => {
    const client = await loadLiveGasClient();
    sessionStorage.setItem(
      'operalog_cache_catalogs_v2',
      JSON.stringify([
        { tipo: 'SKILL', frente: 'RECLAMOS', valor: 'OLD_BT', orden: 1, activo: true, grupo: 'BT' },
        { tipo: 'SKILL', frente: 'RECLAMOS', valor: 'KEEP_AP', orden: 1, activo: true, grupo: 'AP' },
      ]),
    );

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        ok: true,
        items: [
          { tipo: 'SKILL', frente: 'RECLAMOS', valor: 'NEW_BT', orden: 1, activo: true, grupo: 'BT' },
        ],
      }),
    } as Response);

    await client.saveCatalog({
      items: [
        { tipo: 'SKILL', frente: 'RECLAMOS', valor: 'NEW_BT', orden: 1, activo: true, grupo: 'BT' },
      ],
      rol: 'ADMIN',
      usuario: 'admin.bt',
      grupo: 'BT',
    });

    const stored = JSON.parse(sessionStorage.getItem('operalog_cache_catalogs_v2') || '[]') as {
      valor: string;
      grupo: string;
    }[];
    expect(stored.map((item) => item.valor).sort()).toEqual(['KEEP_AP', 'NEW_BT']);
  });

  it('does not duplicate ALL items in demo mode when saving scoped group catalogs twice', async () => {
    vi.stubEnv('VITE_GAS_URL', '');
    vi.resetModules();
    const client = await import('./gasClient');

    const first = await client.saveCatalog({
      items: [
        { tipo: 'HORARIO', frente: 'ALL', valor: '06:00 - 22:00', orden: 1, activo: true, grupo: 'ALL' },
        { tipo: 'SKILL', frente: 'RECLAMOS', valor: 'TOMA', orden: 1, activo: true, grupo: 'BT' },
      ],
      rol: 'ADMIN',
      usuario: 'admin.bt',
      grupo: 'BT',
    });
    const second = await client.saveCatalog({
      items: [
        { tipo: 'HORARIO', frente: 'ALL', valor: '06:00 - 22:00', orden: 1, activo: true, grupo: 'ALL' },
        { tipo: 'SKILL', frente: 'RECLAMOS', valor: 'TOMA', orden: 1, activo: true, grupo: 'BT' },
      ],
      rol: 'ADMIN',
      usuario: 'admin.bt',
      grupo: 'BT',
    });

    const horarios = second.items.filter((c) => c.tipo === 'HORARIO' && c.valor === '06:00 - 22:00');
    const apItems = second.items.filter((c) => c.grupo === 'AP');
    expect(first.ok).toBe(true);
    expect(horarios).toHaveLength(1);
    expect(apItems.length).toBeGreaterThan(0);
  });

  it('normalizes cloned rows in getLastTurn (GAS mode) with fresh id, target fecha, and cleared edit metadata', async () => {
    const client = await loadLiveGasClient();
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        ok: true,
        rows: [
          {
            id: 'old-id-1',
            fecha: '2026-12-10',
            contratista: 'ALFA',
            frente: 'RECLAMOS',
            nombres: 'Juan',
            usuario_ssam: 'uj',
            celular: '999',
            actividad: 'RECLAMISTA',
            skill: 'TOMA',
            horario: '06:00 - 22:00',
            updated_at: '2026-12-10T12:00:00.000Z',
            updated_by: 'admin.pluz',
            admin_edited_fields: 'horario,skill',
          },
        ],
      }),
    } as Response);

    const cloned = await client.getLastTurn('2026-12-11', 'ALFA');
    expect(cloned).toHaveLength(1);
    expect(cloned[0].id).not.toBe('old-id-1');
    expect(cloned[0].id).toMatch(/^cloned-/);
    expect(cloned[0].fecha).toBe('2026-12-11');
    expect(cloned[0].updated_at).toBeUndefined();
    expect(cloned[0].updated_by).toBeUndefined();
    expect(cloned[0].admin_edited_fields).toEqual([]);
  });
});

describe('computeFrontVersions', () => {
  it('computes the lexicographically greatest non-empty updated_at per front', async () => {
    const { computeFrontVersions } = await import('./gasClient');
    const today = getTodayIsoDate();

    const versions = computeFrontVersions([
      {
        id: '1',
        fecha: today,
        contratista: 'ALFA',
        frente: 'RECLAMOS',
        nombres: 'A',
        usuario_ssam: '',
        celular: '',
        actividad: '',
        skill: '',
        horario: '',
        updated_at: '2026-12-08T10:00:00.000Z',
      },
      {
        id: '2',
        fecha: today,
        contratista: 'ALFA',
        frente: 'RECLAMOS',
        nombres: 'B',
        usuario_ssam: '',
        celular: '',
        actividad: '',
        skill: '',
        horario: '',
        updated_at: '2026-12-08T12:30:00.000Z',
      },
      {
        id: '3',
        fecha: today,
        contratista: 'ALFA',
        frente: 'RECLAMOS',
        nombres: 'C',
        usuario_ssam: '',
        celular: '',
        actividad: '',
        skill: '',
        horario: '',
        updated_at: '2026-12-08T11:15:00.000Z',
      },
      {
        id: '4',
        fecha: today,
        contratista: 'ALFA',
        frente: 'TEKO',
        nombres: 'D',
        usuario_ssam: '',
        celular: '',
        actividad: '',
        skill: '',
        horario: '',
        updated_at: '   ',
      },
      {
        id: '5',
        fecha: today,
        contratista: 'ALFA',
        frente: 'DESPACHADORES',
        nombres: 'E',
        usuario_ssam: '',
        celular: '',
        actividad: '',
        skill: '',
        horario: '',
      },
      {
        id: '6',
        fecha: today,
        contratista: 'ALFA',
        frente: 'COORDINADORES',
        nombres: 'F',
        usuario_ssam: '',
        celular: '',
        actividad: '',
        skill: '',
        horario: '',
        updated_at: ' 2026-12-08T09:00:00.000Z ',
      },
    ]);

    expect(versions).toEqual({
      RECLAMOS: '2026-12-08T12:30:00.000Z',
      COORDINADORES: '2026-12-08T09:00:00.000Z',
    });
  });
});

describe('saveTurn concurrency and front-level merge (Live GAS Mode)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.resetModules();
  });

  async function loadLiveGasClient() {
    vi.resetModules();
    vi.stubEnv('VITE_GAS_URL', 'https://script.google.com/macros/s/test-deploy/exec');
    return import('./gasClient');
  }

  it('sends modifiedFronts, expectedFrontVersions, and forceOverwrite and normalizes returned rows', async () => {
    const client = await loadLiveGasClient();
    const today = client.getTodayIsoDate();

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        ok: true,
        savedCount: 1,
        updatedAt: '2026-12-08T15:00:00.000Z',
        rows: [
          {
            id: 'r1',
            fecha: today,
            contratista: 'ALFA',
            frente: 'RECLAMOS',
            nombres: 'Pedro',
            usuario_ssam: 'P1',
            celular: '999',
            actividad: 'RECLAMISTA',
            skill: 'TOMA',
            horario: '06:00 - 22:00',
            updated_at: '2026-12-08T15:00:00.000Z',
            admin_edited_fields: 'celular,horario',
          },
        ],
      }),
    } as Response);

    const res = await client.saveTurn({
      fecha: today,
      contratista: 'ALFA',
      usuario: 'contrata.alfa',
      grupo: 'BT',
      modifiedFronts: ['RECLAMOS'],
      expectedFrontVersions: { RECLAMOS: '2026-12-08T14:00:00.000Z' },
      forceOverwrite: true,
      rows: [
        {
          id: 'r1',
          fecha: today,
          contratista: 'ALFA',
          frente: 'RECLAMOS',
          nombres: 'Pedro',
          usuario_ssam: 'P1',
          celular: '999',
          actividad: 'RECLAMISTA',
          skill: 'TOMA',
          horario: '06:00 - 22:00',
        },
      ],
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [, init] = fetchSpy.mock.calls[0];
    const sentBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(sentBody.action).toBe('saveTurn');
    expect(sentBody.modifiedFronts).toEqual(['RECLAMOS']);
    expect(sentBody.expectedFrontVersions).toEqual({ RECLAMOS: '2026-12-08T14:00:00.000Z' });
    expect(sentBody.forceOverwrite).toBe(true);

    expect(res.ok).toBe(true);
    expect(res.savedCount).toBe(1);
    expect(res.updatedAt).toBe('2026-12-08T15:00:00.000Z');
    expect(res.rows?.[0].admin_edited_fields).toEqual(['celular', 'horario']);
  });

  it('throws SaveTurnConflictError with conflictingFronts and normalized serverRows on CONFLICT response', async () => {
    const client = await loadLiveGasClient();
    const today = client.getTodayIsoDate();

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        ok: false,
        code: 'CONFLICT',
        error: 'Otro usuario modificó RECLAMOS después de tu última carga.',
        conflictingFronts: ['RECLAMOS'],
        serverRows: [
          {
            id: 'srv-1',
            fecha: today,
            contratista: 'ALFA',
            frente: 'RECLAMOS',
            nombres: 'Carlos',
            usuario_ssam: 'C1',
            celular: '888',
            actividad: 'RECLAMISTA',
            skill: 'TOMA',
            horario: '06:00 - 22:00',
            updated_at: '2026-12-08T15:05:00.000Z',
            admin_edited_fields: 'celular',
          },
        ],
      }),
    } as Response);

    let caught: unknown;
    try {
      await client.saveTurn({
        fecha: today,
        contratista: 'ALFA',
        usuario: 'contrata.alfa',
        modifiedFronts: ['RECLAMOS'],
        expectedFrontVersions: { RECLAMOS: '2026-12-08T14:00:00.000Z' },
        rows: [],
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(client.SaveTurnConflictError);
    const conflictErr = caught as InstanceType<typeof client.SaveTurnConflictError>;
    expect(conflictErr.code).toBe('CONFLICT');
    expect(conflictErr.name).toBe('SaveTurnConflictError');
    expect(conflictErr.message).toContain('RECLAMOS');
    expect(conflictErr.conflictingFronts).toEqual(['RECLAMOS']);
    expect(conflictErr.serverRows).toHaveLength(1);
    expect(conflictErr.serverRows[0].id).toBe('srv-1');
    expect(conflictErr.serverRows[0].admin_edited_fields).toEqual(['celular']);
  });
});

describe('saveTurn concurrency and front-level merge (Demo Mode)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.resetModules();
    localStorage.clear();
  });

  async function loadDemoGasClient() {
    vi.resetModules();
    vi.stubEnv('VITE_GAS_URL', '');
    localStorage.clear();
    return import('./gasClient');
  }

  it('merges only modifiedFronts while preserving untouched fronts', async () => {
    const client = await loadDemoGasClient();
    const today = client.getTodayIsoDate();

    const initial = await client.saveTurn({
      fecha: today,
      contratista: 'ALFA',
      usuario: 'contrata.alfa',
      grupo: 'BT',
      rows: [
        {
          id: 'r-reclamos-1',
          fecha: today,
          contratista: 'ALFA',
          frente: 'RECLAMOS',
          nombres: 'Juan Reclamos',
          usuario_ssam: 'JR',
          celular: '900000001',
          actividad: 'RECLAMISTA',
          skill: 'TOMA',
          horario: '06:00 - 22:00',
        },
        {
          id: 'r-teko-1',
          fecha: today,
          contratista: 'ALFA',
          frente: 'TEKO',
          nombres: 'Ana Teko',
          usuario_ssam: 'AT',
          celular: '900000002',
          actividad: 'TEKO',
          skill: 'CNX AEREA + RED AEREA',
          horario: '07:00 - 23:00',
        },
      ],
    });

    expect(initial.ok).toBe(true);
    expect(initial.savedCount).toBe(2);
    expect(initial.updatedAt).toBeTruthy();

    const merged = await client.saveTurn({
      fecha: today,
      contratista: 'ALFA',
      usuario: 'contrata.alfa',
      grupo: 'BT',
      modifiedFronts: ['RECLAMOS'],
      expectedFrontVersions: { RECLAMOS: initial.updatedAt! },
      rows: [
        {
          id: 'r-reclamos-2',
          fecha: today,
          contratista: 'ALFA',
          frente: 'RECLAMOS',
          nombres: 'Luis Reclamos Actualizado',
          usuario_ssam: 'LR',
          celular: '900000009',
          actividad: 'RECLAMISTA',
          skill: 'TOMA',
          horario: '06:00 - 22:00',
        },
      ],
    });

    expect(merged.ok).toBe(true);
    expect(merged.savedCount).toBe(1);
    expect(merged.rows).toHaveLength(2);
    expect(merged.rows?.find((r) => r.frente === 'TEKO')?.nombres).toBe('Ana Teko');
    expect(merged.rows?.find((r) => r.frente === 'RECLAMOS')?.nombres).toBe(
      'Luis Reclamos Actualizado',
    );

    const persisted = await client.getTurn(today, 'ALFA', 'ADMIN');
    expect(persisted).toHaveLength(2);
    expect(persisted.find((r) => r.frente === 'TEKO')?.id).toBe('r-teko-1');
    expect(persisted.find((r) => r.frente === 'RECLAMOS')?.id).toBe('r-reclamos-2');
  });

  it('detects conflict on stale expectedFrontVersions and allows overwrite when forceOverwrite=true', async () => {
    const client = await loadDemoGasClient();
    const today = client.getTodayIsoDate();

    await client.saveTurn({
      fecha: today,
      contratista: 'ALFA',
      usuario: 'contrata.alfa',
      grupo: 'BT',
      rows: [
        {
          id: 'r-reclamos-1',
          fecha: today,
          contratista: 'ALFA',
          frente: 'RECLAMOS',
          nombres: 'Version Servidor',
          usuario_ssam: 'VS',
          celular: '900000001',
          actividad: 'RECLAMISTA',
          skill: 'TOMA',
          horario: '06:00 - 22:00',
        },
      ],
    });

    let caught: unknown;
    try {
      await client.saveTurn({
        fecha: today,
        contratista: 'ALFA',
        usuario: 'contrata.alfa',
        grupo: 'BT',
        modifiedFronts: ['RECLAMOS'],
        expectedFrontVersions: { RECLAMOS: '2020-01-01T00:00:00.000Z' },
        rows: [
          {
            id: 'r-reclamos-local',
            fecha: today,
            contratista: 'ALFA',
            frente: 'RECLAMOS',
            nombres: 'Version Local',
            usuario_ssam: 'VL',
            celular: '900000002',
            actividad: 'RECLAMISTA',
            skill: 'TOMA',
            horario: '06:00 - 22:00',
          },
        ],
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(client.SaveTurnConflictError);
    const conflictErr = caught as InstanceType<typeof client.SaveTurnConflictError>;
    expect(conflictErr.code).toBe('CONFLICT');
    expect(conflictErr.conflictingFronts).toEqual(['RECLAMOS']);
    expect(conflictErr.serverRows).toHaveLength(1);
    expect(conflictErr.serverRows[0].nombres).toBe('Version Servidor');

    const forced = await client.saveTurn({
      fecha: today,
      contratista: 'ALFA',
      usuario: 'contrata.alfa',
      grupo: 'BT',
      modifiedFronts: ['RECLAMOS'],
      expectedFrontVersions: { RECLAMOS: '2020-01-01T00:00:00.000Z' },
      forceOverwrite: true,
      rows: [
        {
          id: 'r-reclamos-local',
          fecha: today,
          contratista: 'ALFA',
          frente: 'RECLAMOS',
          nombres: 'Version Local Forzada',
          usuario_ssam: 'VL',
          celular: '900000002',
          actividad: 'RECLAMISTA',
          skill: 'TOMA',
          horario: '06:00 - 22:00',
        },
      ],
    });

    expect(forced.ok).toBe(true);
    expect(forced.savedCount).toBe(1);
    expect(forced.rows?.[0].nombres).toBe('Version Local Forzada');
  });
});
