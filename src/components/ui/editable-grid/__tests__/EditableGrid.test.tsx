import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ProcessableMessage } from '@a2ui/web_core';
import {
  EditableGrid,
  GridCommandSchema,
  applyGridCommands,
  buildGridAiSnapshot,
  createGridState,
  evaluateFormulaExpression,
  parseTsvToMatrix,
  pasteTsvIntoGrid,
  serializeRangeToTsv,
  type GridColumnDef,
  type GridDataAdapter,
} from '../index';
import { AiRegistry } from '../../../../core/registry/AiRegistry';
import { A2uiSurfaceRenderer } from '../../../ai/A2uiSurfaceRenderer';
import { FRAPPE_A2UI_CATALOG_ID, parsePageContextFromRoute } from '../../../../lib/ai/a2uiAdapters';
import { createFrappeDocTypeGridAdapter } from '../../../../lib/views/frappeGridAdapter';
import { resolveDeskRoute } from '../../../../lib/scripts/scriptContext';
import { TableField } from '../../../../views/fields/TableField';
import { createFormStore, FormStoreProvider } from '../../../../store/formStore';
import type { FrappeClient } from '../../../../lib/api/client';
import type { DocTypeMeta } from '../../../../core/types';

const BOQ_COLUMNS: GridColumnDef[] = [
  { key: 'item_code', label: 'Item Code', type: 'link', linkDoctype: 'Item', required: true },
  { key: 'description', label: 'Description', type: 'text' },
  { key: 'qty', label: 'Qty', type: 'number', summary: 'sum' },
  { key: 'rate', label: 'Rate', type: 'currency', summary: 'avg' },
  { key: 'amount', label: 'Amount', type: 'formula', formula: '=ROUND(qty * rate, 2)', summary: 'sum' },
];

describe('EditableGrid — Formula Engine', () => {
  it('evaluates row-level arithmetic, IF, ABS, ROUND, and column aggregations safely without eval', () => {
    const state = createGridState({
      columns: [
        ...BOQ_COLUMNS,
        {
          key: 'share_pct',
          label: 'Share %',
          type: 'formula',
          formula: '=IF(SUM(amount) > 0, ROUND((amount / SUM(amount)) * 100, 1), 0)',
        },
      ],
      rows: [
        { id: 'r1', values: { item_code: 'CONC-M30', description: 'Concrete', qty: 10, rate: 120 } },
        { id: 'r2', values: { item_code: 'STEEL-FE500', description: 'Rebar', qty: 5, rate: 160 } },
      ],
    });

    expect(state.rows[0].values.amount).toBe(1200);
    expect(state.rows[1].values.amount).toBe(800);
    // Total = 2000 -> r1 is 60%, r2 is 40%
    expect(state.rows[0].values.share_pct).toBe(60);
    expect(state.rows[1].values.share_pct).toBe(40);

    const volExpr = evaluateFormulaExpression('=(length * width * height) * 1.05', {
      currentRowId: 'v1',
      aggregationRows: [],
      knownColumnKeys: new Set(['length', 'width', 'height']),
      getCellValue: (_rowId, col) => ({ length: 4, width: 2.5, height: 3 }[col] ?? 0),
    });
    expect(volExpr).toBeCloseTo(31.5, 5);

    const absExpr = evaluateFormulaExpression('=ABS(-42.5)', {
      currentRowId: 'v1',
      aggregationRows: [],
      knownColumnKeys: new Set(),
      getCellValue: () => 0,
    });
    expect(absExpr).toBe(42.5);
  });

  it('computes hierarchical parent group rollups and guards against circular formulas', () => {
    const state = createGridState({
      columns: [
        { key: 'title', label: 'Section', type: 'text' },
        { key: 'qty', label: 'Qty', type: 'number', summary: 'sum' },
        { key: 'rate', label: 'Rate', type: 'currency', summary: 'avg' },
        { key: 'cyc_a', label: 'Cyc A', type: 'formula', formula: '=cyc_b + 1' },
        { key: 'cyc_b', label: 'Cyc B', type: 'formula', formula: '=cyc_a + 1' },
      ],
      rows: [
        { id: 'grp-1', isGroup: true, values: { title: 'Substructure' } },
        { id: 'c1', parentId: 'grp-1', values: { title: 'Excavation', qty: 20, rate: 50 } },
        { id: 'c2', parentId: 'grp-1', values: { title: 'Footing', qty: 30, rate: 90 } },
      ],
    });

    // Group row rolls up sum for qty (20 + 30 = 50) and avg for rate ((50 + 90) / 2 = 70)
    expect(state.rows[0].values.qty).toBe(50);
    expect(state.rows[0].values.rate).toBe(70);
    // Circular reference breaks safely instead of infinite recursion
    expect(Number.isFinite(Number(state.rows[1].values.cyc_a))).toBe(true);
  });
});

describe('EditableGrid — Excel / Google Sheets TSV Clipboard', () => {
  it('parses quoted multi-line TSV, strips trailing Excel newline, and auto-expands rows on paste', () => {
    const rawExcelTsv = 'ITEM-01\t"Line 1\nLine 2"\t15\t$1,200.50\nITEM-02\tPlain cell\t8\t450\n';
    const matrix = parseTsvToMatrix(rawExcelTsv);
    expect(matrix).toEqual([
      ['ITEM-01', 'Line 1\nLine 2', '15', '$1,200.50'],
      ['ITEM-02', 'Plain cell', '8', '450'],
    ]);

    const initial = createGridState({
      columns: BOQ_COLUMNS,
      rows: [{ id: 'r1', values: { item_code: 'OLD', description: '', qty: 1, rate: 10 } }],
    });

    const afterPaste = pasteTsvIntoGrid(initial, rawExcelTsv, { rowId: 'r1', colKey: 'item_code' });
    expect(afterPaste.rows).toHaveLength(2);
    expect(afterPaste.rows[0].values.item_code).toBe('ITEM-01');
    expect(afterPaste.rows[0].values.description).toBe('Line 1\nLine 2');
    expect(afterPaste.rows[0].values.qty).toBe(15);
    expect(afterPaste.rows[0].values.rate).toBe(1200.5);
    expect(afterPaste.rows[0].values.amount).toBe(18007.5);
    expect(afterPaste.rows[1].values.item_code).toBe('ITEM-02');
    expect(afterPaste.rows[1].values.amount).toBe(3600);

    // Round-trip serialize selected range
    const tsvOut = serializeRangeToTsv(afterPaste.rows, afterPaste.columns, {
      anchor: { rowId: afterPaste.rows[0].id, colKey: 'item_code' },
      focus: { rowId: afterPaste.rows[1].id, colKey: 'qty' },
    });
    expect(tsvOut).toBe('ITEM-01\t"Line 1\nLine 2"\t15\nITEM-02\tPlain cell\t8');

    // Undo restores pre-paste 1-row state in a single step
    const undone = applyGridCommands(afterPaste, { type: 'undo' });
    expect(undone.rows).toHaveLength(1);
    expect(undone.rows[0].values.item_code).toBe('OLD');
  });
});

describe('EditableGrid — Semantic Command Bus & Atomic AI Transactions', () => {
  it('validates commands with Zod and executes AI batches as one atomic undoable diff transaction', () => {
    expect(() =>
      GridCommandSchema.parse({ type: 'bulkAdjust', colKey: 'rate', mode: 'percent', amount: 5 })
    ).not.toThrow();

    expect(() =>
      GridCommandSchema.parse({ type: 'unknownCommand' })
    ).toThrow();

    const base = createGridState({
      columns: BOQ_COLUMNS,
      rows: [
        { id: 'r1', values: { item_code: 'ITM-1', description: 'Base 1', qty: 10, rate: 100 } },
        { id: 'r2', values: { item_code: 'ITM-2', description: 'Obsolete', qty: 4, rate: 50 } },
      ],
    });

    // Execute a 3-command AI batch: +5% escalation on rate, insert r3, and delete r2
    const aiProposed = applyGridCommands(
      base,
      [
        { type: 'bulkAdjust', colKey: 'rate', mode: 'percent', amount: 5 },
        {
          type: 'upsertRows',
          rows: [{ id: 'r3', values: { item_code: 'ITM-3', description: 'AI Added', qty: 2, rate: 250 } }],
        },
        { type: 'deleteRows', rowIds: ['r2'] },
      ],
      { source: 'ai' }
    );

    expect(aiProposed.history.past).toHaveLength(1);
    expect(aiProposed.aiDiffs.r1?.status).toBe('modified');
    expect(aiProposed.aiDiffs.r1?.cellDiffs?.rate).toEqual({ previousValue: 100, nextValue: 105 });
    expect(aiProposed.aiDiffs.r3?.status).toBe('added');
    expect(aiProposed.aiDiffs.r2?.status).toBe('deleted');

    // Snapshot excludes pending-deleted r2 from active rowCount & totals
    const snap = buildGridAiSnapshot(aiProposed);
    expect(snap.rowCount).toBe(2);
    expect(snap.pendingAiDiffCount).toBe(3);
    // r1 amount = 10 * 105 = 1050; r3 amount = 2 * 250 = 500 -> total = 1550
    expect(snap.totals.amount).toBe(1550);

    // Reverting AI changes restores original rows cleanly
    const reverted = applyGridCommands(aiProposed, { type: 'revertAiChanges' });
    expect(Object.keys(reverted.aiDiffs)).toHaveLength(0);
    expect(reverted.rows.map((r) => r.id)).toEqual(['r1', 'r2']);
    expect(reverted.rows[0].values.rate).toBe(100);

    // Accepting AI changes finalizes deletion of r2 and clears diff highlights
    const accepted = applyGridCommands(aiProposed, { type: 'acceptAiChanges' });
    expect(Object.keys(accepted.aiDiffs)).toHaveLength(0);
    expect(accepted.rows.map((r) => r.id)).toEqual(['r1', 'r3']);
    expect(accepted.deletedRowIds).toContain('r2');
    expect(accepted.dirtyRowIds).toEqual(expect.arrayContaining(['r1', 'r3']));
  });
});

describe('EditableGrid — Component UX, AiRegistry Bridge, Adapter & A2UI Catalog', () => {
  beforeEach(() => {
    AiRegistry.clear();
  });

  it('publishes live snapshot to AiRegistry, reacts to grid.applyCommands, and supports Link autocomplete', async () => {
    const searchLink = vi.fn(async () => [
      { value: 'CONC-M40', description: 'High-strength Concrete M40' },
    ]);
    const save = vi.fn(async () => undefined);
    const adapter: GridDataAdapter = { searchLink, save };

    render(
      <EditableGrid
        title="BOQ Sheet"
        columns={BOQ_COLUMNS}
        rows={[
          { id: 'r1', values: { item_code: 'CONC-M30', description: 'Concrete', qty: 10, rate: 100 } },
        ]}
        adapter={adapter}
      />
    );

    // Verifies live context snapshot published into AiRegistry
    await waitFor(() => {
      expect(AiRegistry.getActivePageContextPatch()?.grid?.rowCount).toBe(1);
      expect(AiRegistry.getActivePageContextPatch()?.grid?.totals.amount).toBe(1000);
    });

    // Dispatch AI commands via AiRegistry action bridge
    await act(async () => {
      await AiRegistry.dispatchAction({
        name: 'grid.applyCommands',
        surfaceId: 'chat-1',
        sourceComponentId: 'btn-1',
        timestamp: new Date().toISOString(),
        context: {
          commands: [
            { type: 'bulkAdjust', colKey: 'rate', mode: 'percent', amount: 10 },
          ],
        },
      });
    });

    // Inline AI diff review banner appears
    expect(await screen.findByTestId('grid-ai-diff-banner')).toBeInTheDocument();
    expect(screen.getByTestId('grid-summary-amount')).toHaveTextContent('1,100');

    // Accept AI diff
    fireEvent.click(screen.getByRole('button', { name: 'Accept AI changes' }));
    expect(screen.queryByTestId('grid-ai-diff-banner')).not.toBeInTheDocument();

    // Double-click link cell to trigger autocomplete searchLink
    const linkCell = screen.getByTestId('grid-cell-r1-item_code');
    fireEvent.doubleClick(linkCell);
    await waitFor(() => expect(searchLink).toHaveBeenCalled());
    const suggestion = await screen.findByText('CONC-M40');
    fireEvent.mouseDown(suggestion);

    expect(screen.getByTestId('grid-cell-r1-item_code')).toHaveTextContent('CONC-M40');

    // Click Save -> calls adapter.save
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  });

  it('persists inserts, updates, and deletes through createFrappeDocTypeGridAdapter', async () => {
    const mockMeta: DocTypeMeta = {
      name: 'BOQ Line',
      module: 'Projects',
      fields: [
        { fieldname: 'item_code', fieldtype: 'Link', options: 'Item', label: 'Item', in_list_view: true },
        { fieldname: 'qty', fieldtype: 'Float', label: 'Qty', in_list_view: true },
        { fieldname: 'rate', fieldtype: 'Currency', label: 'Rate', in_list_view: true },
      ],
    };

    const callMock = vi.fn(async (method: string) => {
      if (method === 'frappe.client.insert') {
        return { name: 'BOQ-0002', doctype: 'BOQ Line' };
      }
      return {};
    });
    const deleteDocMock = vi.fn(async () => undefined);
    const getListMock = vi.fn(async () => ({
      rows: [{ name: 'BOQ-0001', item_code: 'ITM-1', qty: 5, rate: 200 }],
      keys: ['name', 'item_code', 'qty', 'rate'],
      totalCount: 1,
      hasMore: false,
    }));
    const searchLinkMock = vi.fn(async () => [{ value: 'ITM-2', description: 'Item 2' }]);

    const mockClient = {
      getList: getListMock,
      call: callMock,
      deleteDoc: deleteDocMock,
      searchLink: searchLinkMock,
    } as unknown as FrappeClient;

    const adapter = createFrappeDocTypeGridAdapter({
      doctype: 'BOQ Line',
      meta: mockMeta,
      client: mockClient,
    });

    const loaded = await adapter.load!();
    expect(loaded.columns?.map((c) => c.key)).toEqual(['name', 'item_code', 'qty', 'rate']);
    expect(loaded.rows).toHaveLength(1);
    expect(loaded.rows[0].id).toBe('BOQ-0001');

    const linkRes = await adapter.searchLink!({
      doctype: 'Item',
      query: 'ITM',
      rowId: 'BOQ-0001',
      colKey: 'item_code',
    });
    expect(linkRes).toEqual([{ value: 'ITM-2', description: 'Item 2' }]);

    const saveRes = await adapter.save!({
      rows: [
        { id: 'BOQ-0001', values: { name: 'BOQ-0001', item_code: 'ITM-1', qty: 8, rate: 200 } },
        { id: 'new-1', values: { name: '', item_code: 'ITM-2', qty: 3, rate: 150 } },
      ],
      dirtyRows: [
        { id: 'BOQ-0001', values: { name: 'BOQ-0001', item_code: 'ITM-1', qty: 8, rate: 200 } },
        { id: 'new-1', values: { name: '', item_code: 'ITM-2', qty: 3, rate: 150 } },
      ],
      deletedRowIds: ['BOQ-OLD'],
    });

    expect(deleteDocMock).toHaveBeenCalledWith('BOQ Line', 'BOQ-OLD');
    expect(callMock).toHaveBeenCalledWith('frappe.client.set_value', {
      doctype: 'BOQ Line',
      name: 'BOQ-0001',
      fieldname: { item_code: 'ITM-1', qty: 8, rate: 200 },
    });
    expect(callMock).toHaveBeenCalledWith('frappe.client.insert', {
      doc: { doctype: 'BOQ Line', item_code: 'ITM-2', qty: 3, rate: 150 },
    });
    expect(saveRes?.rows?.[1].id).toBe('BOQ-0002');
  });

  it('supports Sheet route helpers and TableField Sheet Mode toggle syncing back via onChange', async () => {
    expect(resolveDeskRoute(['List', 'Sales Order', 'Sheet'])).toBe('/doctype/Sales%20Order/sheet');
    expect(parsePageContextFromRoute('/doctype/Sales%20Order/sheet')).toEqual({
      route: '/doctype/Sales%20Order/sheet',
      doctype: 'Sales Order',
    });

    const onChange = vi.fn();
    const formStore = createFormStore({ name: 'SO-001', doctype: 'Sales Order' });
    formStore.getState().setMetaBundle({
      'Sales Order Item': {
        name: 'Sales Order Item',
        module: 'Selling',
        fields: [
          { fieldname: 'item_code', fieldtype: 'Data', label: 'Item Code', in_list_view: true },
          { fieldname: 'qty', fieldtype: 'Float', label: 'Qty', in_list_view: true },
        ],
      },
    });
    render(
      <FormStoreProvider value={formStore}>
        <TableField
          field={{
            fieldname: 'items',
            fieldtype: 'Table',
            label: 'Items',
            options: 'Sales Order Item',
          }}
          value={[{ name: 'row-1', item_code: 'SKU-1', qty: 2 }]}
          onChange={onChange}
          doc={{ name: 'SO-001', doctype: 'Sales Order' }}
        />
      </FormStoreProvider>
    );

    const toggle = await screen.findByTestId('table-sheet-mode-items');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('editable-grid')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /add row/i }));
    expect(onChange).toHaveBeenCalled();
    const emittedRows = onChange.mock.calls[onChange.mock.calls.length - 1][0];
    expect(emittedRows).toHaveLength(2);
  });

  it('renders FrappeEditableGrid in A2UI v1.0 surfaces and dispatches grid.applyCommands on Apply', async () => {
    const actionSpy = vi.fn();
    AiRegistry.onAction(actionSpy);

    const messages: ProcessableMessage[] = [
      {
        version: '1.0',
        createSurface: {
          surfaceId: 'boq-proposal',
          catalogId: FRAPPE_A2UI_CATALOG_ID,
        },
      },
      {
        version: '1.0',
        updateComponents: {
          surfaceId: 'boq-proposal',
          components: [
            {
              id: 'root',
              component: 'FrappeEditableGrid',
              title: 'Tower A BOQ Draft',
              columns: [
                { key: 'item', label: 'Item', type: 'text' },
                { key: 'qty', label: 'Qty', type: 'number', summary: 'sum' },
              ],
              rows: [
                { id: 'b1', values: { item: 'Formwork', qty: 120 } },
                { id: 'b2', values: { item: 'Concrete', qty: 45 } },
              ],
            },
          ],
        },
      },
    ];

    render(<A2uiSurfaceRenderer messages={messages} />);

    expect(await screen.findByTestId('a2ui-frappe-editable-grid')).toBeInTheDocument();
    expect(screen.getByText('Tower A BOQ Draft')).toBeInTheDocument();
    expect(screen.getByTestId('grid-summary-qty')).toHaveTextContent('165');

    fireEvent.click(screen.getByTestId('a2ui-editable-grid-apply'));
    await waitFor(() => {
      expect(actionSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'grid.applyCommands',
          context: expect.objectContaining({
            commands: expect.any(Array),
          }),
        })
      );
    });
  });
});
