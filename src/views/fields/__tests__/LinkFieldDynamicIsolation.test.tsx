import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { DocField } from '../../../core/types';
import { createFormStore, FormStoreProvider } from '../../../store/formStore';
import { LinkField, __resetLinkCanCreateCache } from '../LinkField';

const mockSearchLink = vi.fn();
const mockGetMeta = vi.fn();

vi.mock('../../../lib/api/client', () => ({
  getFrappeClient: () => ({
    searchLink: mockSearchLink,
    getMeta: mockGetMeta,
  }),
}));

const dynamicLinkField: DocField = {
  fieldname: 'reference_name',
  label: 'Reference Name',
  fieldtype: 'Dynamic Link',
  options: 'reference_type',
};

describe('LinkField Dynamic Link isolation (#21)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __resetLinkCanCreateCache();
    mockSearchLink.mockResolvedValue([{ value: 'REC-1', description: 'Record 1' }]);
    mockGetMeta.mockResolvedValue({
      meta: { name: 'Customer', issingle: 0, in_create: 0, fields: [] },
      childMetas: {},
      docperms: [{ role: 'System Manager', read: 1, create: 1, write: 1 }],
    });
  });

  it('resolves null safely when doc prop and FormStoreProvider are absent', async () => {
    render(
      <LinkField
        field={dynamicLinkField}
        value=""
        onChange={vi.fn()}
      />
    );

    const trigger = screen.getByRole('combobox');
    fireEvent.click(trigger);

    await new Promise((r) => setTimeout(r, 80));
    expect(mockSearchLink).not.toHaveBeenCalled();
  });

  it('resolves Dynamic Link independently per FormStoreProvider instance', async () => {
    const storeA = createFormStore({
      name: 'TODO-A',
      doctype: 'ToDo',
      reference_type: 'User',
    });
    const storeB = createFormStore({
      name: 'TODO-B',
      doctype: 'ToDo',
      reference_type: 'ToDo',
    });

    render(
      <div>
        <FormStoreProvider value={storeA}>
          <div data-testid="form-a">
            <LinkField field={dynamicLinkField} value="" onChange={vi.fn()} />
          </div>
        </FormStoreProvider>
        <FormStoreProvider value={storeB}>
          <div data-testid="form-b">
            <LinkField field={dynamicLinkField} value="" onChange={vi.fn()} />
          </div>
        </FormStoreProvider>
      </div>
    );

    const triggers = screen.getAllByRole('combobox');
    fireEvent.click(triggers[0]);
    await waitFor(() => {
      expect(mockSearchLink).toHaveBeenCalledWith(
        expect.objectContaining({ doctype: 'User' })
      );
    });

    mockSearchLink.mockClear();
    fireEvent.click(triggers[0]); // close popover A
    fireEvent.click(triggers[1]);
    await waitFor(() => {
      expect(mockSearchLink).toHaveBeenCalledWith(
        expect.objectContaining({ doctype: 'ToDo' })
      );
    });
  });

  it('prefers explicit child row doc prop over parent FormStoreProvider draft', async () => {
    const parentStore = createFormStore({
      name: 'PARENT-1',
      doctype: 'Parent Doc',
      reference_type: 'Customer',
    });

    render(
      <FormStoreProvider value={parentStore}>
        <LinkField
          field={dynamicLinkField}
          value=""
          onChange={vi.fn()}
          doc={{ reference_type: 'Item' }}
        />
      </FormStoreProvider>
    );

    fireEvent.click(screen.getByRole('combobox'));
    await waitFor(() => {
      expect(mockSearchLink).toHaveBeenCalledWith(
        expect.objectContaining({ doctype: 'Item' })
      );
    });
    expect(mockSearchLink).not.toHaveBeenCalledWith(
      expect.objectContaining({ doctype: 'Customer' })
    );
  });
});
