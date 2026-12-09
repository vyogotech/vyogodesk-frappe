// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter, useRoutes } from 'react-router-dom';
import { DocTypeRegistry } from '../../core/registry/DocTypeRegistry';
import { FormRegistry } from '../../core/registry/FormRegistry';
import { RouteRegistry } from '../../core/registry/RouteRegistry';
import { installExtension } from '../../core/registry/installExtension';
import { defineExtension } from '../../sdk';
import { useExtensionRoutes } from '../../hooks/useRegistry';
import { DocInfoSidebar } from '../../components/docinfo/DocInfoSidebar';
import { SingleDocType } from '../../views/single/SingleDocType';
import { isExternalOrServerUrl } from '../../lib/frappe/sidebarItems';
import {
  registerBuiltInDocTypeOverrides,
  registerBuiltInFormComponents,
  registerBuiltInRoutes,
} from '../registerBuiltInOverrides';

function RegistryRoutesHarness() {
  const routes = useExtensionRoutes();
  return useRoutes(routes.map((r) => ({ path: r.path, element: r.element })));
}

describe('Built-in component & route overrides', () => {
  afterEach(() => {
    cleanup();
    DocTypeRegistry.clear();
    FormRegistry.clear();
    RouteRegistry.clear();
    vi.restoreAllMocks();
  });

  it('registers built-in DocType overrides and /banking routes via DocTypeRegistry and RouteRegistry', () => {
    registerBuiltInDocTypeOverrides();
    registerBuiltInRoutes();

    expect(DocTypeRegistry.getForm('Data Import')).toBeDefined();
    expect(DocTypeRegistry.getForm('System Health Report')).toBeDefined();
    expect(DocTypeRegistry.getForm('System Console')).toBeDefined();
    expect(DocTypeRegistry.getForm('Bank Reconciliation Tool')).toBeDefined();

    const paths = RouteRegistry.getRoutes().map((r) => r.path);
    expect(paths).toContain('/banking');
    expect(paths).toContain('/banking/*');
    expect(isExternalOrServerUrl({ route: '/banking', linkType: 'URL' })).toBe(false);
    expect(isExternalOrServerUrl({ route: '/desk', linkType: 'URL' })).toBe(true);
  });

  it('allows a downstream extension to override built-in /banking route and SingleDocType form', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    registerBuiltInDocTypeOverrides();
    registerBuiltInRoutes();

    const CustomBankingPage: React.FC = () => (
      <div data-testid="custom-ext-banking">Custom Extension Banking</div>
    );
    const CustomHealthForm: React.FC<{ doctype: string; name?: string }> = ({ doctype }) => (
      <div data-testid="custom-ext-health">Custom Override: {doctype}</div>
    );
    const CustomConsoleForm: React.FC<{ doctype: string; name?: string }> = ({ doctype }) => (
      <div data-testid="custom-ext-console">Custom Override: {doctype}</div>
    );

    const customExt = defineExtension({
      name: 'acme-banking-override',
      apiVersion: '1.0',
      setup(host) {
        host.routes.add({ path: '/banking', element: <CustomBankingPage /> });
        host.doctypes.registerForm('System Health Report', CustomHealthForm);
        host.doctypes.registerForm('System Console', CustomConsoleForm);
      },
    });

    const result = await installExtension(customExt);
    expect(result.ok).toBe(true);

    // Extension replaced built-in `/banking` route
    const { unmount } = render(
      <MemoryRouter initialEntries={['/banking']}>
        <RegistryRoutesHarness />
      </MemoryRouter>
    );
    expect(screen.getByTestId('custom-ext-banking')).toHaveTextContent('Custom Extension Banking');
    unmount();

    // Extension replaced built-in `System Health Report` SingleDocType override
    const { unmount: unmountHealth } = render(
      <MemoryRouter initialEntries={['/doctype/System Health Report']}>
        <SingleDocType doctype="System Health Report" />
      </MemoryRouter>
    );
    expect(screen.getByTestId('custom-ext-health')).toHaveTextContent(
      'Custom Override: System Health Report'
    );
    unmountHealth();

    // Extension replaced built-in `System Console` SingleDocType override
    render(
      <MemoryRouter initialEntries={['/doctype/System Console']}>
        <SingleDocType doctype="System Console" />
      </MemoryRouter>
    );
    expect(screen.getByTestId('custom-ext-console')).toHaveTextContent(
      'Custom Override: System Console'
    );
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('/banking'));
  });

  it('resolves Attachments & Sidebar overrides with layered precedence (per-DocType -> global -> built-in)', async () => {
    registerBuiltInFormComponents();

    expect(FormRegistry.getAttachmentsComponent('Sales Invoice')?.extensionName).toBe('builtin');
    expect(FormRegistry.getSidebarComponent('Sales Invoice')?.extensionName).toBe('builtin');

    const GlobalAttachments: React.FC<{ doctype: string; name: string }> = ({ doctype, name }) => (
      <div data-testid="global-attachments">Global DMS: {doctype}/{name}</div>
    );
    const InvoiceAttachments: React.FC<{ doctype: string; name: string }> = ({ doctype, name }) => (
      <div data-testid="invoice-attachments">Invoice Vault: {doctype}/{name}</div>
    );

    const dmsExt = defineExtension({
      name: 'acme-dms',
      apiVersion: '1.0',
      setup(host) {
        host.forms.registerAttachments(GlobalAttachments);
        host.forms.registerAttachmentsFor('Sales Invoice', InvoiceAttachments);
      },
    });

    const res = await installExtension(dmsExt);
    expect(res.ok).toBe(true);

    // Sales Invoice gets the DocType-specific override
    const { unmount } = render(
      <MemoryRouter>
        <DocInfoSidebar doctype="Sales Invoice" name="SINV-001" defaultTab="attachments" />
      </MemoryRouter>
    );
    expect(screen.getByTestId('invoice-attachments')).toHaveTextContent('Invoice Vault: Sales Invoice/SINV-001');
    unmount();

    // Purchase Order falls through to the global override
    render(
      <MemoryRouter>
        <DocInfoSidebar doctype="Purchase Order" name="PO-001" defaultTab="attachments" />
      </MemoryRouter>
    );
    expect(screen.getByTestId('global-attachments')).toHaveTextContent('Global DMS: Purchase Order/PO-001');
  });
});
