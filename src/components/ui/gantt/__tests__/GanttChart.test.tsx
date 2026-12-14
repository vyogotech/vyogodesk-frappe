import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ProcessableMessage } from '@a2ui/web_core';
import {
  GanttChart,
  GanttCommandSchema,
  applyGanttCommands,
  buildGanttAiSnapshot,
  computeBaselineVarianceDays,
  computeCriticalPath,
  createGanttState,
  type GanttDependency,
  type GanttTask,
} from '../index';
import { AiRegistry } from '../../../../core/registry/AiRegistry';
import { A2uiSurfaceRenderer } from '../../../ai/A2uiSurfaceRenderer';
import { FRAPPE_A2UI_CATALOG_ID, parsePageContextFromRoute } from '../../../../lib/ai/a2uiAdapters';
import { resolveGanttConfig } from '../../../../lib/views/viewConfig';
import { createFrappeDocTypeGanttAdapter } from '../../../../lib/views/frappeGanttAdapter';
import { resolveDeskRoute } from '../../../../lib/scripts/scriptContext';
import type { DocTypeMeta } from '../../../../core/types';
import type { FrappeClient } from '../../../../lib/api/client';

const SAMPLE_TASKS: GanttTask[] = [
  {
    id: 'wbs-foundation',
    isGroup: true,
    title: 'Tower A Foundation',
    start: '2026-05-01',
    end: '2026-05-01',
    progress: 0,
  },
  {
    id: 't-excavate',
    parentId: 'wbs-foundation',
    title: 'Excavation',
    start: '2026-05-01',
    end: '2026-05-05', // 5 days
    progress: 100,
  },
  {
    id: 't-rebar',
    parentId: 'wbs-foundation',
    title: 'Rebar & Formwork',
    start: '2026-05-06',
    end: '2026-05-10', // 5 days
    progress: 40,
  },
  {
    id: 't-side-drain',
    parentId: 'wbs-foundation',
    title: 'Perimeter Drainage',
    start: '2026-05-06',
    end: '2026-05-07', // 2 days (parallel non-critical branch with 3 days float)
    progress: 50,
  },
  {
    id: 't-pour',
    parentId: 'wbs-foundation',
    title: 'Raft Concrete Pour',
    start: '2026-05-11',
    end: '2026-05-12', // 2 days
    progress: 0,
  },
];

const SAMPLE_DEPS: GanttDependency[] = [
  { id: 'd1', fromTaskId: 't-excavate', toTaskId: 't-rebar', type: 'FS' },
  { id: 'd2', fromTaskId: 't-excavate', toTaskId: 't-side-drain', type: 'FS' },
  { id: 'd3', fromTaskId: 't-rebar', toTaskId: 't-pour', type: 'FS' },
  { id: 'd4', fromTaskId: 't-side-drain', toTaskId: 't-pour', type: 'FS' },
];

describe('GanttChart — WBS Rollups, Dependency Cascade, Critical Path & Baseline', () => {
  it('computes bottom-up parent WBS rollups (earliest start, latest end, duration, weighted %)', () => {
    const state = createGanttState({ tasks: SAMPLE_TASKS, dependencies: SAMPLE_DEPS });
    const parent = state.tasks.find((t) => t.id === 'wbs-foundation')!;

    expect(parent.start).toBe('2026-05-01');
    expect(parent.end).toBe('2026-05-12');
    expect(parent.durationDays).toBe(12);
    // Weighted progress: (5*100 + 5*40 + 2*50 + 2*0) / (5+5+2+2) = (500 + 200 + 100 + 0) / 14 = 800 / 14 = 57.14 -> 57
    expect(parent.progress).toBe(57);
  });

  it('calculates zero-float Critical Path and positive float on parallel non-critical branches', () => {
    const state = createGanttState({ tasks: SAMPLE_TASKS, dependencies: SAMPLE_DEPS });
    const cpm = computeCriticalPath(state.tasks, state.dependencies);

    expect(cpm.criticalTaskIds).toEqual(['t-excavate', 't-rebar', 't-pour']);
    expect(cpm.criticalTaskIds).not.toContain('t-side-drain');
    expect(cpm.floatByTaskId['t-side-drain']).toBe(3);
    expect(cpm.criticalDependencyIds).toEqual(['d1', 'd3']);
    expect(cpm.projectDurationDays).toBe(12);
  });

  it('cascades downstream FS dependencies on moveTask and tracks baseline variance', () => {
    let state = createGanttState({ tasks: SAMPLE_TASKS, dependencies: SAMPLE_DEPS });

    // Capture baseline before delay
    state = applyGanttCommands(state, { type: 'captureBaseline' });
    expect(state.tasks.find((t) => t.id === 't-pour')?.baselineEnd).toBe('2026-05-12');

    // Delay t-excavate by +4 days -> cascades to t-rebar, t-side-drain, and t-pour
    state = applyGanttCommands(state, {
      type: 'moveTask',
      taskId: 't-excavate',
      deltaDays: 4,
      cascadeDependencies: true,
    });

    const excavate = state.tasks.find((t) => t.id === 't-excavate')!;
    const rebar = state.tasks.find((t) => t.id === 't-rebar')!;
    const pour = state.tasks.find((t) => t.id === 't-pour')!;
    const parent = state.tasks.find((t) => t.id === 'wbs-foundation')!;

    expect(excavate.start).toBe('2026-05-05');
    expect(excavate.end).toBe('2026-05-09');
    expect(rebar.start).toBe('2026-05-10');
    expect(rebar.end).toBe('2026-05-14');
    expect(pour.start).toBe('2026-05-15');
    expect(pour.end).toBe('2026-05-16');
    expect(parent.end).toBe('2026-05-16');

    expect(computeBaselineVarianceDays(pour)).toBe(4);
    const snap = buildGanttAiSnapshot(state);
    expect(snap.delayedTasks.some((d) => d.id === 't-pour' && d.varianceDays === 4)).toBe(true);
  });

  it('executes AI command batches as one atomic undoable frame with schedule diff accept/revert', () => {
    expect(() =>
      GanttCommandSchema.parse({ type: 'moveTask', taskId: 't1', deltaDays: -2 })
    ).not.toThrow();

    const base = createGanttState({ tasks: SAMPLE_TASKS, dependencies: SAMPLE_DEPS });

    // AI batch: shift t-rebar +3d (cascading t-pour), add milestone m-handover, remove t-side-drain
    const aiState = applyGanttCommands(
      base,
      [
        { type: 'moveTask', taskId: 't-rebar', deltaDays: 3, cascadeDependencies: true },
        {
          type: 'upsertTasks',
          tasks: [
            {
              id: 'm-handover',
              parentId: 'wbs-foundation',
              title: 'Foundation Sign-off',
              start: '2026-05-16',
              end: '2026-05-16',
              progress: 0,
              isMilestone: true,
            },
          ],
        },
        { type: 'deleteTasks', taskIds: ['t-side-drain'] },
      ],
      { source: 'ai' }
    );

    expect(aiState.history.past).toHaveLength(1);
    expect(aiState.aiDiffs['t-rebar']?.status).toBe('shifted');
    expect(aiState.aiDiffs['t-pour']?.status).toBe('shifted');
    expect(aiState.aiDiffs['m-handover']?.status).toBe('added');
    expect(aiState.aiDiffs['t-side-drain']?.status).toBe('removed');

    // Revert restores exact pre-AI schedule
    const reverted = applyGanttCommands(aiState, { type: 'revertAiChanges' });
    expect(Object.keys(reverted.aiDiffs)).toHaveLength(0);
    expect(reverted.tasks.find((t) => t.id === 't-rebar')?.start).toBe('2026-05-06');
    expect(reverted.tasks.find((t) => t.id === 't-pour')?.end).toBe('2026-05-12');
    expect(reverted.tasks.some((t) => t.id === 'm-handover')).toBe(false);
    expect(reverted.tasks.some((t) => t.id === 't-side-drain')).toBe(true);

    // Accept finalizes removed tasks and clears aiDiffs
    const accepted = applyGanttCommands(aiState, { type: 'acceptAiChanges' });
    expect(Object.keys(accepted.aiDiffs)).toHaveLength(0);
    expect(accepted.tasks.some((t) => t.id === 't-side-drain')).toBe(false);
    expect(accepted.deletedTaskIds).toContain('t-side-drain');
    expect(accepted.tasks.some((t) => t.id === 'm-handover')).toBe(true);
  });
});

describe('GanttChart — Frappe Config, Adapter, Component UX & A2UI Catalog', () => {
  beforeEach(() => {
    AiRegistry.clear();
  });

  it('auto-detects Task date pairs, parent_task, progress, and persists edits via createFrappeDocTypeGanttAdapter', async () => {
    const taskMeta: DocTypeMeta = {
      name: 'Task',
      module: 'Projects',
      title_field: 'subject',
      fields: [
        { fieldname: 'subject', fieldtype: 'Data', label: 'Subject' },
        { fieldname: 'exp_start_date', fieldtype: 'Date', label: 'Expected Start Date' },
        { fieldname: 'exp_end_date', fieldtype: 'Date', label: 'Expected End Date' },
        { fieldname: 'parent_task', fieldtype: 'Link', options: 'Task', label: 'Parent Task' },
        { fieldname: 'is_group', fieldtype: 'Check', label: 'Is Group' },
        { fieldname: 'is_milestone', fieldtype: 'Check', label: 'Is Milestone' },
        { fieldname: 'progress', fieldtype: 'Percent', label: '% Progress' },
        { fieldname: 'status', fieldtype: 'Select', label: 'Status', options: 'Open\nWorking\nCompleted' },
        { fieldname: 'depends_on_tasks', fieldtype: 'Code', label: 'Depends On Tasks' },
      ],
    };

    const config = resolveGanttConfig(taskMeta);
    expect(config.startField).toBe('exp_start_date');
    expect(config.endField).toBe('exp_end_date');
    expect(config.titleField).toBe('subject');
    expect(config.parentField).toBe('parent_task');
    expect(config.isGroupField).toBe('is_group');
    expect(config.progressField).toBe('progress');
    expect(config.statusField).toBe('status');

    expect(resolveDeskRoute(['List', 'Task', 'Gantt'])).toBe('/doctype/Task/gantt');
    expect(parsePageContextFromRoute('/doctype/Task/gantt')).toEqual({
      route: '/doctype/Task/gantt',
      doctype: 'Task',
    });

    const getListMock = vi.fn(async () => ({
      rows: [
        {
          name: 'TASK-001',
          subject: 'Site Clearance',
          exp_start_date: '2026-06-01',
          exp_end_date: '2026-06-04',
          progress: 80,
          status: 'Working',
          depends_on_tasks: '',
        },
        {
          name: 'TASK-002',
          subject: 'Piling',
          exp_start_date: '2026-06-05',
          exp_end_date: '2026-06-10',
          progress: 20,
          status: 'Open',
          depends_on_tasks: ',TASK-001,',
        },
      ],
      keys: [],
      totalCount: 2,
      hasMore: false,
    }));
    const callMock = vi.fn(async (method: string) => {
      if (method === 'frappe.client.insert') return { name: 'TASK-003', doctype: 'Task' };
      return {};
    });
    const deleteDocMock = vi.fn(async () => undefined);

    const mockClient = {
      getList: getListMock,
      call: callMock,
      deleteDoc: deleteDocMock,
    } as unknown as FrappeClient;

    const adapter = createFrappeDocTypeGanttAdapter({
      doctype: 'Task',
      meta: taskMeta,
      client: mockClient,
    });

    const loaded = await adapter.load!();
    expect(loaded.tasks).toHaveLength(2);
    expect(loaded.dependencies).toEqual([
      {
        id: 'dep-TASK-001-TASK-002-FS',
        fromTaskId: 'TASK-001',
        toTaskId: 'TASK-002',
        type: 'FS',
      },
    ]);

    const saveRes = await adapter.save!({
      tasks: [
        { ...loaded.tasks[0], progress: 100 },
        {
          id: 'new-task-1',
          title: 'Pile Cap',
          start: '2026-06-11',
          end: '2026-06-15',
          progress: 0,
        },
      ],
      dirtyTasks: [
        { ...loaded.tasks[0], progress: 100 },
        {
          id: 'new-task-1',
          title: 'Pile Cap',
          start: '2026-06-11',
          end: '2026-06-15',
          progress: 0,
        },
      ],
      deletedTaskIds: ['TASK-OLD'],
      dependencies: loaded.dependencies!,
    });

    expect(deleteDocMock).toHaveBeenCalledWith('Task', 'TASK-OLD');
    expect(callMock).toHaveBeenCalledWith(
      'frappe.client.set_value',
      expect.objectContaining({
        doctype: 'Task',
        name: 'TASK-001',
      })
    );
    expect(callMock).toHaveBeenCalledWith(
      'frappe.client.insert',
      expect.objectContaining({
        doc: expect.objectContaining({ doctype: 'Task', subject: 'Pile Cap' }),
      })
    );
    expect(saveRes?.tasks?.[1].id).toBe('TASK-003');
  });

  it('publishes live Gantt snapshot to AiRegistry and applies AI schedule commands with diff review', async () => {
    render(
      <GanttChart
        title="Master Schedule"
        tasks={SAMPLE_TASKS}
        dependencies={SAMPLE_DEPS}
      />
    );

    expect(screen.getByTestId('gantt-wbs-pane')).toBeInTheDocument();
    expect(screen.getByTestId('gantt-svg-canvas')).toBeInTheDocument();

    await waitFor(() => {
      expect(AiRegistry.getActivePageContextPatch()?.gantt?.taskCount).toBe(5);
      expect(AiRegistry.getActivePageContextPatch()?.gantt?.criticalPathTaskIds).toEqual([
        't-excavate',
        't-rebar',
        't-pour',
      ]);
    });

    // Toggle Critical Path highlighting on
    fireEvent.click(screen.getByRole('button', { name: /critical path/i }));
    expect(screen.getByTestId('gantt-bar-t-rebar')).toHaveAttribute('data-critical', 'true');

    // Dispatch AI schedule update via AiRegistry
    await act(async () => {
      await AiRegistry.dispatchAction({
        name: 'gantt.applyCommands',
        surfaceId: 'chat-gantt',
        sourceComponentId: 'btn-apply',
        timestamp: new Date().toISOString(),
        context: {
          commands: [
            { type: 'moveTask', taskId: 't-rebar', deltaDays: 2, cascadeDependencies: true },
          ],
        },
      });
    });

    expect(await screen.findByTestId('gantt-ai-diff-banner')).toBeInTheDocument();
    expect(screen.getByTestId('gantt-ai-ghost-t-rebar')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Accept AI schedule changes' }));
    expect(screen.queryByTestId('gantt-ai-diff-banner')).not.toBeInTheDocument();
  });

  it('renders FrappeGanttChart in A2UI v1.0 surfaces and dispatches gantt.applyCommands on Apply Schedule', async () => {
    const actionSpy = vi.fn();
    AiRegistry.onAction(actionSpy);

    const messages: ProcessableMessage[] = [
      {
        version: '1.0',
        createSurface: {
          surfaceId: 'schedule-proposal',
          catalogId: FRAPPE_A2UI_CATALOG_ID,
        },
      },
      {
        version: '1.0',
        updateComponents: {
          surfaceId: 'schedule-proposal',
          components: [
            {
              id: 'root',
              component: 'FrappeGanttChart',
              title: 'Tower A Foundation Schedule',
              tasks: [
                { id: 'p1', title: 'Excavation', start: '2026-07-01', end: '2026-07-05', progress: 0 },
                { id: 'p2', title: 'Footing', start: '2026-07-06', end: '2026-07-10', progress: 0 },
              ],
              dependencies: [{ id: 'dep-1', fromTaskId: 'p1', toTaskId: 'p2', type: 'FS' }],
            },
          ],
        },
      },
    ];

    render(<A2uiSurfaceRenderer messages={messages} />);

    expect(await screen.findByTestId('a2ui-frappe-gantt-chart')).toBeInTheDocument();
    expect(screen.getByText('Tower A Foundation Schedule')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('a2ui-gantt-apply'));
    await waitFor(() => {
      expect(actionSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'gantt.applyCommands',
          context: expect.objectContaining({
            commands: expect.any(Array),
          }),
        })
      );
    });
  });
});
