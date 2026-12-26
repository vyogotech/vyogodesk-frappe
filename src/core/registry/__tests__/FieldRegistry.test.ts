import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { FieldRendererProps } from '../../types';
import { DocTypeRegistry } from '../DocTypeRegistry';
import { FieldRegistry } from '../FieldRegistry';

const CompA: React.FC<FieldRendererProps> = () => null;
const CompB: React.FC<FieldRendererProps> = () => null;
const CompC: React.FC<FieldRendererProps> = () => null;
const TypeComp: React.FC<FieldRendererProps> = () => null;

describe('FieldRegistry & DocTypeRegistry override consolidation (#27)', () => {
  beforeEach(() => {
    FieldRegistry.clear();
    DocTypeRegistry.clear();
  });

  it('stores DocTypeRegistry.registerFieldRenderer overrides in FieldRegistry', () => {
    DocTypeRegistry.registerFieldRenderer('Sales Invoice Item', 'item_name', CompA);
    expect(FieldRegistry.get('Data', 'Sales Invoice Item', 'item_name')).toBe(CompA);
    expect(DocTypeRegistry.getFieldRenderer('Sales Invoice Item', 'item_name')).toBe(CompA);
  });

  it('exposes FieldRegistry.registerOverride via DocTypeRegistry.getFieldRenderer and overrides cleanly', () => {
    DocTypeRegistry.registerFieldRenderer('Sales Invoice Item', 'item_name', CompA);
    FieldRegistry.registerOverride('Sales Invoice Item', 'item_name', CompB);

    expect(DocTypeRegistry.getFieldRenderer('Sales Invoice Item', 'item_name')).toBe(CompB);
    expect(FieldRegistry.get('Data', 'Sales Invoice Item', 'item_name')).toBe(CompB);
  });

  it('routes DocTypeRegistry.register({ fields }) into FieldRegistry and respects precedence', () => {
    FieldRegistry.register('Data', TypeComp);
    DocTypeRegistry.register('Quotation Item', { fields: { item_name: CompC } });

    expect(FieldRegistry.get('Data', 'Quotation Item', 'item_name')).toBe(CompC);
    expect(FieldRegistry.get('Data', 'Quotation Item', 'other')).toBe(TypeComp);

    FieldRegistry.clearOverride('Quotation Item', 'item_name');
    expect(DocTypeRegistry.getFieldRenderer('Quotation Item', 'item_name')).toBeUndefined();
    expect(FieldRegistry.get('Data', 'Quotation Item', 'item_name')).toBe(TypeComp);
  });

  it('notifies FieldRegistry subscribers when overrides are registered or cleared', () => {
    const listener = vi.fn();
    const unsub = FieldRegistry.subscribe(listener);

    FieldRegistry.registerOverride('Customer', 'customer_name', CompA);
    FieldRegistry.clearOverride('Customer', 'customer_name');
    unsub();

    expect(listener).toHaveBeenCalledTimes(2);
  });
});
