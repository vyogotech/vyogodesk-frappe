// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import {
  DocumentAttachments,
  formatAttachmentSize,
  getAttachmentPreviewKind,
  resolveAttachmentUrl,
} from '../DocumentAttachments';

const mockUploadFile = vi.fn();
const mockCall = vi.fn();

vi.mock('../../../lib/api/client', () => ({
  getFrappeClient: () => ({
    uploadFile: mockUploadFile,
    call: mockCall,
  }),
}));

const SAMPLE_ATTACHMENTS = [
  {
    name: 'FILE-001',
    file_name: 'invoice-copy.pdf',
    file_url: '/private/files/invoice-copy.pdf',
    file_type: 'PDF',
    file_size: 20480,
    is_private: 1 as const,
    folder: 'Home/Attachments',
  },
  {
    name: 'FILE-002',
    file_name: 'receipt.png',
    file_url: '/files/receipt.png',
    file_type: 'PNG',
    file_size: 102400,
    is_private: 0 as const,
    folder: 'Home/Attachments',
  },
];

describe('DocumentAttachments', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('uploads files via FrappeClient.uploadFile into Home/Attachments and calls onRefresh', async () => {
    const user = userEvent.setup();
    const onRefresh = vi.fn();
    mockUploadFile.mockResolvedValue({
      name: 'FILE-003',
      file_name: 'contract.pdf',
      file_url: '/private/files/contract.pdf',
      file_size: 4096,
      is_private: 1,
    });

    render(
      <MemoryRouter>
        <DocumentAttachments
          doctype="Sales Invoice"
          name="ACC-SINV-2026-00001"
          attachments={[]}
          onRefresh={onRefresh}
        />
      </MemoryRouter>
    );

    const fileInput = screen.getByLabelText('Upload attachment files') as HTMLInputElement;
    const sampleFile = new File(['pdf-bytes'], 'contract.pdf', { type: 'application/pdf' });
    await user.upload(fileInput, sampleFile);

    await waitFor(() => {
      expect(mockUploadFile).toHaveBeenCalledWith({
        file: sampleFile,
        doctype: 'Sales Invoice',
        docname: 'ACC-SINV-2026-00001',
        isPrivate: true,
        folder: 'Home/Attachments',
      });
    });

    expect(await screen.findByText('contract.pdf')).toBeInTheDocument();
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('attaches an external URL via upload_file RPC', async () => {
    const user = userEvent.setup();
    const onRefresh = vi.fn();
    mockCall.mockResolvedValue({
      name: 'FILE-URL-1',
      file_name: 'Spec Sheet',
      file_url: 'https://example.com/spec.pdf',
      is_private: 0,
    });

    render(
      <MemoryRouter>
        <DocumentAttachments
          doctype="Item"
          name="HW-SERVER"
          attachments={[]}
          meta={{ make_attachments_public: 1 }}
          onRefresh={onRefresh}
        />
      </MemoryRouter>
    );

    await user.click(screen.getByRole('button', { name: /Link/i }));
    await user.type(
      screen.getByPlaceholderText('https://example.com/document.pdf'),
      'https://example.com/spec.pdf'
    );
    await user.type(screen.getByPlaceholderText('Display name (optional)'), 'Spec Sheet');
    await user.click(screen.getByRole('button', { name: /Attach Link/i }));

    await waitFor(() => {
      expect(mockCall).toHaveBeenCalledWith('upload_file', {
        file_url: 'https://example.com/spec.pdf',
        file_name: 'Spec Sheet',
        doctype: 'Item',
        docname: 'HW-SERVER',
        is_private: 0,
        folder: 'Home/Attachments',
      });
    });
    expect(await screen.findByText('Spec Sheet')).toBeInTheDocument();
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('toggles attachment privacy (Private <-> Public) and removes attachment with confirmation', async () => {
    const user = userEvent.setup();
    const onRefresh = vi.fn();
    mockCall.mockImplementation((method: string) => {
      if (method === 'frappe.client.set_value') {
        return Promise.resolve({
          name: 'FILE-001',
          file_url: '/files/invoice-copy.pdf',
          is_private: 0,
        });
      }
      if (method === 'frappe.desk.form.utils.remove_attach') {
        return Promise.resolve({});
      }
      return Promise.resolve({});
    });

    render(
      <MemoryRouter>
        <DocumentAttachments
          doctype="Sales Invoice"
          name="ACC-SINV-2026-00001"
          attachments={SAMPLE_ATTACHMENTS}
          onRefresh={onRefresh}
        />
      </MemoryRouter>
    );

    // Toggle FILE-001 from private to public
    await user.click(screen.getByRole('button', { name: 'Make invoice-copy.pdf public' }));
    await waitFor(() => {
      expect(mockCall).toHaveBeenCalledWith('frappe.client.set_value', {
        doctype: 'File',
        name: 'FILE-001',
        fieldname: 'is_private',
        value: 0,
      });
    });

    // Open Preview dialog for image attachment
    await user.click(screen.getByRole('button', { name: 'Preview receipt.png' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByAltText('receipt.png')).toHaveAttribute('src', '/files/receipt.png');
    await user.keyboard('{Escape}');

    // Delete FILE-002 with confirmation
    await user.click(screen.getByRole('button', { name: 'Remove receipt.png' }));
    await user.click(await screen.findByRole('button', { name: /^Remove$/i }));

    await waitFor(() => {
      expect(mockCall).toHaveBeenCalledWith('frappe.desk.form.utils.remove_attach', {
        fid: 'FILE-002',
        dt: 'Sales Invoice',
        dn: 'ACC-SINV-2026-00001',
      });
    });
    expect(screen.queryByText('receipt.png')).not.toBeInTheDocument();
  });

  it('enforces max_attachments limit and protect_attached_files on submitted documents', () => {
    render(
      <MemoryRouter>
        <DocumentAttachments
          doctype="Sales Invoice"
          name="ACC-SINV-2026-00001"
          attachments={SAMPLE_ATTACHMENTS}
          meta={{ max_attachments: 2, protect_attached_files: 1 }}
          docstatus={1}
        />
      </MemoryRouter>
    );

    expect(screen.getByText('2 / 2')).toBeInTheDocument();
    expect(screen.getByText(/Maximum attachment limit \(2\) reached/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Attach File/i })).not.toBeInTheDocument();
    // Delete buttons hidden when protect_attached_files=1 and docstatus=1
    expect(screen.queryByRole('button', { name: /Remove invoice-copy\.pdf/i })).not.toBeInTheDocument();
  });

  it('formats sizes, preview kinds, and URLs accurately', () => {
    expect(formatAttachmentSize(512)).toBe('512 B');
    expect(formatAttachmentSize(2048)).toBe('2.0 KB');
    expect(formatAttachmentSize(2 * 1024 * 1024)).toBe('2.00 MB');
    expect(getAttachmentPreviewKind({ file_name: 'a.pdf' })).toBe('pdf');
    expect(getAttachmentPreviewKind({ file_name: 'b.png' })).toBe('image');
    expect(getAttachmentPreviewKind({ file_name: 'c.csv' })).toBe('csv');
    expect(getAttachmentPreviewKind({ file_name: 'notes.txt' })).toBe('text');
    expect(getAttachmentPreviewKind({ file_name: 'archive.zip' })).toBe('unsupported');
    expect(resolveAttachmentUrl({ file_url: '/private/files/a #1.pdf' })).toBe(
      '/private/files/a%20%231.pdf'
    );
  });
});
