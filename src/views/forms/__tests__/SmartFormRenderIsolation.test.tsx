import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { DocTypeMeta, FieldRendererProps } from '../../../core/types';
import { FieldRegistry } from '../../../core/registry/FieldRegistry';
import { registerDefaultFieldRenderers } from '../../fields/FieldRenderers';
import SmartForm from '../SmartForm';

const testMeta: DocTypeMeta = {
  name: 'RenderIsoDoc',
  module: 'Core',
  fields: [
    { fieldname: 'field_a', label: 'Field A', fieldtype: 'Data' },
    { fieldname: 'field_b', label: 'Field B', fieldtype: 'Data' },
    {
      fieldname: 'field_c',
      label: 'Field C',
      fieldtype: 'Data',
      depends_on: 'eval:doc.field_a === "show"',
    },
    {
      fieldname: 'cond_section',
      label: 'Conditional Section',
      fieldtype: 'Section Break',
      depends_on: 'eval:doc.field_a === "section"',
    },
    { fieldname: 'field_d', label: 'Field D', fieldtype: 'Data' },
  ],
};

vi.mock('../../../lib/api/client', () => ({
  getFrappeClient: () => ({
    getMeta: vi.fn().mockResolvedValue({
      meta: testMeta,
      childMetas: {},
      docperms: [],
      userSettings: {},
    }),
    getDoc: vi.fn().mockResolvedValue({
      doc: { name: 'ISO-1', doctype: 'RenderIsoDoc', docstatus: 0, field_a: '', field_b: '' },
      docinfo: {},
    }),
    saveDoc: vi.fn(),
    call: vi.fn().mockResolvedValue([]),
  }),
}));

vi.mock('../../../lib/scripts', () => ({
  loadAndRunClientScripts: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../../lib/realtime/useDocRealtime', () => ({
  useDocRealtime: vi.fn(),
}));

describe('SmartForm per-field subscription isolation (#25)', () => {
  beforeEach(() => {
    FieldRegistry.clear();
    registerDefaultFieldRenderers();
  });

  it('does not re-render sibling plain Data field when typing into another field, while reactive depends_on fields update', async () => {
    let fieldBRenders = 0;
    let fieldARenders = 0;

    const SpyFieldA: React.FC<FieldRendererProps<string>> = ({ value, onChange, field }) => {
      fieldARenders += 1;
      return (
        <input
          aria-label={field.label || field.fieldname}
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    };

    const SpyFieldB: React.FC<FieldRendererProps<string>> = ({ value, onChange, field }) => {
      fieldBRenders += 1;
      return (
        <input
          aria-label={field.label || field.fieldname}
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    };

    FieldRegistry.registerOverride('RenderIsoDoc', 'field_a', SpyFieldA);
    FieldRegistry.registerOverride('RenderIsoDoc', 'field_b', SpyFieldB);

    render(
      <MemoryRouter initialEntries={['/doctype/RenderIsoDoc/ISO-1']}>
        <Routes>
          <Route path="/doctype/:doctype/:name" element={<SmartForm />} />
        </Routes>
      </MemoryRouter>
    );

    const inputA = await screen.findByLabelText('Field A');
    await screen.findByLabelText('Field B');
    expect(screen.queryByLabelText('Field C')).not.toBeInTheDocument();

    const baselineB = fieldBRenders;
    const baselineA = fieldARenders;

    await act(async () => {
      fireEvent.change(inputA, { target: { value: 'hello' } });
    });

    await waitFor(() => {
      expect(fieldARenders).toBeGreaterThan(baselineA);
    });
    expect(fieldBRenders).toBe(baselineB);

    // Reactive depends_on field still appears
    await act(async () => {
      fireEvent.change(inputA, { target: { value: 'show' } });
    });
    await waitFor(() => {
      expect(screen.getByText('Field C')).toBeInTheDocument();
    });
    expect(fieldBRenders).toBe(baselineB);

    // Conditional Section Break still reacts
    await act(async () => {
      fireEvent.change(inputA, { target: { value: 'section' } });
    });
    await waitFor(() => {
      expect(screen.getByText('Conditional Section')).toBeInTheDocument();
    });
  });
});
