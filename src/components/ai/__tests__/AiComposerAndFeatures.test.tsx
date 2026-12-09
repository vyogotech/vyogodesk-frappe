// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AIChatBar } from '../../AIChatBar';
import { AiRegistry, type AIChatTransport } from '../../../core/registry/AiRegistry';
import { createExtensionHost } from '../../../core/registry/ExtensionHost';
import { parsePageContextFromRoute } from '../../../lib/ai/a2uiAdapters';
import { useUIStore } from '../../../store/uiStore';

const { uploadFileMock } = vi.hoisted(() => ({
  uploadFileMock: vi.fn(),
}));

vi.mock('../../../lib/api/client', () => ({
  getFrappeClient: () => ({
    uploadFile: uploadFileMock,
  }),
}));

vi.mock('../../../hooks/use-mobile', () => ({
  useIsMobile: () => false,
}));

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  AiRegistry.clear();
  useUIStore.setState({
    aiMode: 'panel',
    lastActiveAiMode: 'panel',
    aiModeUserSet: true,
    aiModel: null,
  });
  uploadFileMock.mockResolvedValue({
    name: 'FILE-001',
    file_name: 'invoice.pdf',
    file_url: '/private/files/invoice.pdf',
    is_private: 1,
  });
});

afterEach(() => {
  cleanup();
  AiRegistry.clear();
  window.localStorage.clear();
});

describe('AI Sidebar Composer: Model Selection, Document Upload, Context & Controls', () => {
  it('parses Frappe Desk routes into structured page context', () => {
    expect(parsePageContextFromRoute('/doctype/Sales%20Invoice/SINV-001')).toEqual({
      route: '/doctype/Sales%20Invoice/SINV-001',
      doctype: 'Sales Invoice',
      docname: 'SINV-001',
    });
    expect(parsePageContextFromRoute('/doctype/Sales%20Invoice/new')).toEqual({
      route: '/doctype/Sales%20Invoice/new',
      doctype: 'Sales Invoice',
    });
    expect(parsePageContextFromRoute('/workspace/Accounting')).toEqual({
      route: '/workspace/Accounting',
      workspace: 'Accounting',
    });
    expect(parsePageContextFromRoute('/reports/General%20Ledger')).toEqual({
      route: '/reports/General%20Ledger',
      report: 'General Ledger',
    });
  });

  it('switches AI models via the Model Selector, persists selection, and sends selected model to transport', async () => {
    const user = userEvent.setup();
    const sendPromptMock = vi.fn().mockResolvedValue({ summary: 'Done' });
    const host = createExtensionHost('model-ext');

    host.ai.setModels([
      { id: 'qwen3.5:9b', label: 'Qwen 3.5 9B', provider: 'Local / Ollama', description: 'Fast local' },
      { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', provider: 'Google', description: 'Reasoning' },
    ]);
    host.ai.setTransport({ sendPrompt: sendPromptMock });

    render(
      <MemoryRouter initialEntries={['/workspace/Home']}>
        <AIChatBar mode="panel" />
      </MemoryRouter>
    );

    const modelTrigger = screen.getByRole('button', { name: 'Select AI model' });
    expect(modelTrigger).toHaveTextContent('Qwen 3.5 9B');

    await user.click(modelTrigger);
    await user.click(await screen.findByRole('menuitemradio', { name: /Gemini 2\.5 Pro/i }));

    expect(useUIStore.getState().aiModel).toBe('gemini-2.5-pro');
    expect(screen.getByRole('button', { name: 'Select AI model' })).toHaveTextContent('Gemini 2.5 Pro');

    await user.type(screen.getByLabelText('Ask AI Assistant'), 'Summarize revenue{Enter}');

    await waitFor(() => {
      expect(sendPromptMock).toHaveBeenCalledWith(
        'Summarize revenue',
        expect.objectContaining({
          model: 'gemini-2.5-pro',
        }),
        expect.any(Function)
      );
    });
  });

  it('uploads attached documents via Frappe uploadFile, displays chips, supports removal, and sends ready attachments', async () => {
    const user = userEvent.setup();
    const sendPromptMock = vi.fn().mockResolvedValue({ summary: 'Parsed invoice PDF' });
    AiRegistry.setTransport({ sendPrompt: sendPromptMock });

    render(
      <MemoryRouter initialEntries={['/doctype/Sales%20Invoice']}>
        <AIChatBar mode="panel" />
      </MemoryRouter>
    );

    const fileInput = screen.getByLabelText('Upload documents for AI') as HTMLInputElement;
    const pdfFile = new File(['%PDF-1.4 sample'], 'vendor-bill.pdf', { type: 'application/pdf' });
    const csvFile = new File(['a,b\n1,2'], 'ledger.csv', { type: 'text/csv' });

    await user.upload(fileInput, [pdfFile, csvFile]);

    expect(await screen.findByText('vendor-bill.pdf')).toBeInTheDocument();
    expect(screen.getByText('ledger.csv')).toBeInTheDocument();

    await waitFor(() => {
      expect(uploadFileMock).toHaveBeenCalledTimes(2);
    });

    // Remove the CSV attachment before submitting
    await user.click(screen.getByRole('button', { name: 'Remove ledger.csv' }));
    expect(screen.queryByText('ledger.csv')).not.toBeInTheDocument();

    await user.type(screen.getByLabelText('Ask AI Assistant'), 'Extract line items{Enter}');

    await waitFor(() => {
      expect(sendPromptMock).toHaveBeenCalledWith(
        'Extract line items',
        expect.objectContaining({
          attachments: [
            expect.objectContaining({
              name: 'vendor-bill.pdf',
              status: 'ready',
              fileUrl: '/private/files/invoice.pdf',
              fileName: 'FILE-001',
            }),
          ],
        }),
        expect.any(Function)
      );
    });

    // Attachment chip should clear from composer and appear on the sent user message
    expect(screen.queryByTestId('ai-attachment-list')).not.toBeInTheDocument();
    expect(await screen.findByText('vendor-bill.pdf')).toBeInTheDocument();
  });

  it('toggles active Desk page context chip on and off cleanly', async () => {
    const user = userEvent.setup();
    const sendPromptMock = vi.fn().mockResolvedValue({ summary: 'Checked record' });
    AiRegistry.setTransport({ sendPrompt: sendPromptMock });

    render(
      <MemoryRouter initialEntries={['/doctype/Sales%20Invoice/SINV-001']}>
        <AIChatBar mode="panel" />
      </MemoryRouter>
    );

    const ctxToggle = screen.getByRole('button', {
      name: 'Exclude page context: Sales Invoice · SINV-001',
    });
    expect(ctxToggle).toHaveAttribute('aria-pressed', 'true');

    // First turn includes pageContext
    await user.type(screen.getByLabelText('Ask AI Assistant'), 'Explain tax{Enter}');
    await waitFor(() => {
      expect(sendPromptMock).toHaveBeenLastCalledWith(
        'Explain tax',
        expect.objectContaining({
          pageContext: {
            route: '/doctype/Sales%20Invoice/SINV-001',
            doctype: 'Sales Invoice',
            docname: 'SINV-001',
          },
        }),
        expect.any(Function)
      );
    });

    // Toggle context off and send second turn
    await user.click(ctxToggle);
    expect(
      screen.getByRole('button', { name: 'Include page context: Sales Invoice · SINV-001' })
    ).toHaveAttribute('aria-pressed', 'false');

    await user.type(screen.getByLabelText('Ask AI Assistant'), 'General question{Enter}');
    await waitFor(() => {
      expect(sendPromptMock).toHaveBeenLastCalledWith(
        'General question',
        expect.objectContaining({
          pageContext: undefined,
        }),
        expect.any(Function)
      );
    });
  });

  it('stops an in-flight stream cleanly via AbortSignal when clicking Stop generating', async () => {
    const user = userEvent.setup();
    let capturedSignal: AbortSignal | undefined;

    const transport: AIChatTransport = {
      sendPrompt(_prompt, context) {
        capturedSignal = context?.signal;
        return new Promise((_resolve, reject) => {
          context?.signal?.addEventListener('abort', () => {
            const abortErr = new Error('Aborted');
            abortErr.name = 'AbortError';
            reject(abortErr);
          });
        });
      },
    };
    AiRegistry.setTransport(transport);

    render(
      <MemoryRouter initialEntries={['/']}>
        <AIChatBar mode="panel" />
      </MemoryRouter>
    );

    await user.type(screen.getByLabelText('Ask AI Assistant'), 'Run long analysis{Enter}');

    const stopBtn = await screen.findByRole('button', { name: 'Stop generating' });
    await user.click(stopBtn);

    expect(capturedSignal?.aborted).toBe(true);
    expect(await screen.findByText('Generation stopped.')).toBeInTheDocument();
  });

  it('lists and loads past conversation sessions from the History popover', async () => {
    const user = userEvent.setup();
    const transport: AIChatTransport = {
      sendPrompt: vi.fn().mockResolvedValue({ summary: 'ok' }),
      listSessions: vi.fn().mockResolvedValue([
        { id: 'sess-42', title: 'Q4 Cashflow Review' },
      ]),
      loadSession: vi.fn().mockResolvedValue([
        { id: 'turn-1', prompt: 'Show Q4 cashflow', summary: 'Net positive $120k' },
      ]),
    };
    AiRegistry.setTransport(transport);

    render(
      <MemoryRouter initialEntries={['/']}>
        <AIChatBar mode="panel" />
      </MemoryRouter>
    );

    await user.click(screen.getByRole('button', { name: 'Conversation history' }));
    await user.click(await screen.findByRole('button', { name: 'Q4 Cashflow Review' }));

    expect(await screen.findByText('Show Q4 cashflow')).toBeInTheDocument();
    expect(screen.getByText('Net positive $120k')).toBeInTheDocument();
  });

  it('persists unsent draft text across remounts and exposes model & upload controls in sidebar and floating modes', async () => {
    const user = userEvent.setup();

    const first = render(
      <MemoryRouter>
        <AIChatBar mode="sidebar" />
      </MemoryRouter>
    );

    expect(screen.getByRole('button', { name: 'Attach documents' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Select AI model' })).toBeInTheDocument();

    await user.type(screen.getByLabelText('Ask AI Assistant'), 'Half-typed invoice prompt');
    first.unmount();

    // Remounting in floating mode restores the draft AND keeps model/upload controls available
    render(
      <MemoryRouter>
        <AIChatBar mode="floating" />
      </MemoryRouter>
    );

    expect(screen.getByLabelText('Ask AI Assistant')).toHaveValue('Half-typed invoice prompt');
    expect(screen.getByRole('button', { name: 'Attach documents' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Select AI model' })).toBeInTheDocument();
  });
});
