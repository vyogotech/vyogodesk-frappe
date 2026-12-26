import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { DocTypeMeta } from '../../../core/types';
import { EditableGrid, type GridColumnDef, type GridRowData } from '../../../components/ui/editable-grid';
import SmartList from '../SmartList';

const testMeta: DocTypeMeta = {
  name: 'BigListDoc',
  module: 'Core',
  fields: [
    { fieldname: 'title', label: 'Title', fieldtype: 'Data', in_list_view: true },
  ],
};

const bigRows = Array.from({ length: 500 }, (_, i) => ({
  name: `ROW-${String(i + 1).padStart(4, '0')}`,
  title: `Item ${i + 1}`,
  docstatus: 0,
  creation: '2026-12-01 00:00:00',
  modified: '2026-12-01 00:00:00',
}));

vi.mock('../../../lib/api/client', () => ({
  getFrappeClient: () => ({
    getMeta: vi.fn().mockResolvedValue({
      meta: testMeta,
      childMetas: {},
      docperms: [],
      userSettings: {},
    }),
    getList: vi.fn().mockResolvedValue({
      rows: bigRows,
      keys: ['name', 'title', 'docstatus', 'creation', 'modified'],
      totalCount: 500,
      hasMore: false,
    }),
    call: vi.fn().mockResolvedValue([]),
  }),
}));

vi.mock('../../../lib/scripts', () => ({
  loadAndRunListClientScripts: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { name: 'Administrator', full_name: 'Administrator', email: 'admin@example.com', roles: ['System Manager'] },
    isAuthenticated: true,
    isLoading: false,
  }),
}));

describe('Row virtualization (#28)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('bounds rendered DOM rows in EditableGrid for 500 rows', async () => {
    const columns: GridColumnDef[] = [
      { key: 'code', label: 'Code', type: 'text', width: 120 },
      { key: 'desc', label: 'Description', type: 'text', width: 200 },
    ];
    const rows: GridRowData[] = Array.from({ length: 500 }, (_, i) => ({
      id: `r-${i + 1}`,
      values: { code: `C-${i + 1}`, desc: `Desc ${i + 1}` },
    }));

    const { container } = render(
      <EditableGrid columns={columns} rows={rows} title="Large Grid" />
    );

    const renderedDataRows = container.querySelectorAll('tbody tr[data-row-id]');
    expect(renderedDataRows.length).toBeGreaterThan(0);
    expect(renderedDataRows.length).toBeLessThan(80);
  });

  it('bounds rendered DOM rows in SmartList for 500 rows', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/doctype/BigListDoc']}>
        <Routes>
          <Route path="/doctype/:doctype" element={<SmartList />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('ROW-0001')).toBeInTheDocument();
    });

    const renderedRows = container.querySelectorAll('tbody tr[data-row-id]');
    expect(renderedRows.length).toBeGreaterThan(0);
    expect(renderedRows.length).toBeLessThan(80);
  });
});
