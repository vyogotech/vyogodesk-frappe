// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import {
  SystemHealthReportView,
  evaluateHealthIssues,
  formatBytesReadable,
  formatMegabytes,
} from '../SystemHealthReportView';

const getDocMock = vi.fn();
const callMock = vi.fn();

vi.mock('../../../lib/api/client', () => ({
  getFrappeClient: () => ({
    getDoc: getDocMock,
    call: callMock,
  }),
}));

describe('SystemHealthReportView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders read-only diagnostics with formatted sizes, health badges, and no Save or Add Row buttons', async () => {
    getDocMock.mockResolvedValue({
      doc: {
        name: 'System Health Report',
        total_background_workers: 0,
        background_jobs_check: 'finished',
        scheduler_status: 'Inactive',
        database: 'mariadb',
        database_version: '10.11.18-MariaDB',
        db_storage_usage: 47.75,
        bufferpool_size: '134217728',
        binary_logging: 'OFF',
        cache_keys: 719,
        cache_memory_usage: '9.25M',
        public_files_size: 5.7220458984375e-6,
        private_files_size: 0,
        onsite_backups: 0,
        backups_size: 0,
        total_users: 2,
        new_users: 0,
        failed_logins: 0,
        active_sessions: 3,
        last_10_active_users: 'Administrator\nGuest',
        total_outgoing_emails: 0,
        pending_emails: 0,
        failed_emails: 0,
        handled_emails: 0,
        unhandled_emails: 0,
        total_errors: 149,
        queue_status: [
          { queue: 'short', pending_jobs: 0 },
          { queue: 'default', pending_jobs: 0 },
        ],
        background_workers: [],
        failing_scheduled_jobs: [],
        top_db_tables: [{ table: 'tabDocField', size: 10.58 }],
        top_errors: [{ title: 'Report execution failed', occurrences: 94 }],
      },
    });

    render(
      <MemoryRouter>
        <SystemHealthReportView />
      </MemoryRouter>
    );

    expect(await screen.findByText('System Health Report')).toBeInTheDocument();
    expect(screen.getByText('128 MB')).toBeInTheDocument();
    expect(screen.getAllByText('47.75 MB').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('< 0.01 MB')).toBeInTheDocument();
    expect(screen.getByText('tabDocField')).toBeInTheDocument();
    expect(screen.getByText('Report execution failed')).toBeInTheDocument();
    expect(screen.getByText('Administrator')).toBeInTheDocument();

    // Must never show edit/save form controls on read-only virtual report
    expect(screen.queryByRole('button', { name: /save/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add row/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/unsaved changes/i)).not.toBeInTheDocument();
  });

  it('evaluates Frappe Desk health check thresholds and formats units cleanly', () => {
    const issues = evaluateHealthIssues({
      scheduler_status: 'Inactive',
      background_jobs_check: 'finished',
      total_background_workers: 2,
      binary_logging: 'ON',
      onsite_backups: 1,
      failed_logins: 0,
      total_users: 5,
      total_errors: 75,
    });

    expect(issues.has('scheduler_status')).toBe(true);
    expect(issues.has('total_errors')).toBe(true);
    expect(issues.has('background_jobs_check')).toBe(false);
    expect(issues.has('total_background_workers')).toBe(false);
    expect(issues.has('binary_logging')).toBe(false);

    expect(formatBytesReadable('134217728')).toBe('128 MB');
    expect(formatMegabytes(5.7220458984375e-6)).toBe('< 0.01 MB');
    expect(formatMegabytes(47.75)).toBe('47.75 MB');
  });
});
