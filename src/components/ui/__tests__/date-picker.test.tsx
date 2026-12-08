// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  DatePicker,
  DateTimePicker,
  DateRangePicker,
  parseIsoDate,
  formatIsoDate,
  formatIsoDateTime,
  extractTimePart,
} from '../date-picker';

function findDayButton(date: Date): HTMLButtonElement {
  const target = date.toLocaleDateString();
  const button = document.querySelector<HTMLButtonElement>(`button[data-day="${target}"]`);
  if (!button) {
    throw new Error(`Calendar day button not found for ${target}`);
  }
  return button;
}

describe('date-picker pure helpers', () => {
  it('parseIsoDate parses YYYY-MM-DD and datetime strings as local calendar dates without UTC shift', () => {
    const d1 = parseIsoDate('2026-08-13');
    expect(d1).toBeInstanceOf(Date);
    expect(d1?.getFullYear()).toBe(2026);
    expect(d1?.getMonth()).toBe(7);
    expect(d1?.getDate()).toBe(13);
    expect(d1?.getHours()).toBe(0);
    expect(d1?.getMinutes()).toBe(0);

    const d2 = parseIsoDate('2026-01-01 23:59:59');
    expect(d2?.getFullYear()).toBe(2026);
    expect(d2?.getMonth()).toBe(0);
    expect(d2?.getDate()).toBe(1);

    const d3 = parseIsoDate('2026-12-31T00:00:00.000Z');
    expect(d3?.getFullYear()).toBe(2026);
    expect(d3?.getMonth()).toBe(11);
    expect(d3?.getDate()).toBe(31);
  });

  it('parseIsoDate rejects empty and invalid calendar dates', () => {
    expect(parseIsoDate(undefined)).toBeUndefined();
    expect(parseIsoDate(null)).toBeUndefined();
    expect(parseIsoDate('')).toBeUndefined();
    expect(parseIsoDate('not-a-date')).toBeUndefined();
    expect(parseIsoDate('2026-02-31')).toBeUndefined();
    expect(parseIsoDate('2026-13-01')).toBeUndefined();
  });

  it('formatIsoDate formats local Date as YYYY-MM-DD', () => {
    expect(formatIsoDate(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(formatIsoDate(new Date(2026, 11, 31))).toBe('2026-12-31');
  });

  it('formatIsoDateTime formats local Date with or without explicit time override', () => {
    expect(formatIsoDateTime(new Date(2026, 7, 13, 9, 5, 7))).toBe('2026-08-13 09:05:07');
    expect(formatIsoDateTime(new Date(2026, 7, 13), '14:30')).toBe('2026-08-13 14:30:00');
    expect(formatIsoDateTime(new Date(2026, 7, 13), '14:30:45')).toBe('2026-08-13 14:30:45');
  });

  it('extractTimePart extracts HH:mm:ss or HH:mm from Frappe datetime strings', () => {
    expect(extractTimePart('2026-08-13 14:30:45')).toBe('14:30:45');
    expect(extractTimePart('2026-08-13 09:05:12.123456')).toBe('09:05:12');
    expect(extractTimePart('2026-08-13T08:15')).toBe('08:15');
    expect(extractTimePart('07:45:00')).toBe('07:45:00');
    expect(extractTimePart('2026-08-13')).toBe('');
    expect(extractTimePart(null)).toBe('');
  });
});

describe('DatePicker', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('selects a date from the calendar and emits canonical YYYY-MM-DD', () => {
    const onChange = vi.fn();
    render(<DatePicker value="2026-08-10" onChange={onChange} aria-label="Posting Date" />);

    const trigger = screen.getByRole('button', { name: 'Posting Date' });
    expect(trigger).toHaveTextContent('2026-08-10');

    fireEvent.click(trigger);
    fireEvent.click(findDayButton(new Date(2026, 7, 15)));

    expect(onChange).toHaveBeenCalledWith('2026-08-15');
  });

  it('sets today via Today button and clears via Clear button', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 7, 13, 10, 0, 0));

    const onChange = vi.fn();
    render(<DatePicker value="2026-08-01" onChange={onChange} aria-label="Due Date" />);

    fireEvent.click(screen.getByRole('button', { name: 'Due Date' }));
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(onChange).toHaveBeenCalledWith('2026-08-13');

    fireEvent.click(screen.getByRole('button', { name: 'Due Date' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onChange).toHaveBeenCalledWith('');
  });

  it('supports Frappe Desk "t" shortcut on trigger button and respects disabled state', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 7, 13, 10, 0, 0));

    const onChange = vi.fn();
    const { rerender } = render(<DatePicker value="" onChange={onChange} aria-label="Order Date" />);

    const trigger = screen.getByRole('button', { name: 'Order Date' });
    fireEvent.keyDown(trigger, { key: 't' });
    expect(onChange).toHaveBeenCalledWith('2026-08-13');

    onChange.mockClear();
    rerender(<DatePicker value="" onChange={onChange} disabled aria-label="Order Date" />);
    const disabledTrigger = screen.getByRole('button', { name: 'Order Date' });
    expect(disabledTrigger).toBeDisabled();
    fireEvent.keyDown(disabledTrigger, { key: 't' });
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('DateTimePicker', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('preserves existing time when changing date and defaults date to today when changing time first', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 7, 13, 11, 22, 33));

    const onChange = vi.fn();
    const { rerender } = render(
      <DateTimePicker value="2026-08-10 14:30:00" onChange={onChange} aria-label="Scheduled At" />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Scheduled At' }));
    fireEvent.click(findDayButton(new Date(2026, 7, 18)));
    expect(onChange).toHaveBeenCalledWith('2026-08-18 14:30:00');

    onChange.mockClear();
    rerender(<DateTimePicker value="" onChange={onChange} aria-label="Scheduled At" />);
    const timeInput = screen.getByLabelText('Time');
    fireEvent.change(timeInput, { target: { value: '16:45' } });
    expect(onChange).toHaveBeenCalledWith('2026-08-13 16:45:00');
  });

  it('sets Now via Now button and clears via Clear button', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 7, 13, 9, 15, 25));

    const onChange = vi.fn();
    render(
      <DateTimePicker value="2026-08-01 08:00:00" onChange={onChange} aria-label="Starts On" />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Starts On' }));
    fireEvent.click(screen.getByRole('button', { name: 'Now' }));
    expect(onChange).toHaveBeenCalledWith('2026-08-13 09:15:25');

    fireEvent.click(screen.getByRole('button', { name: 'Starts On' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onChange).toHaveBeenCalledWith('');
  });
});

describe('DateRangePicker', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('emits [fromIso, toIso] once both start and end dates are selected', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 7, 13, 10, 0, 0));

    const onChange = vi.fn();
    render(<DateRangePicker value={null} onChange={onChange} aria-label="Date Range" />);

    fireEvent.click(screen.getByRole('button', { name: 'Date Range' }));
    fireEvent.click(findDayButton(new Date(2026, 7, 10)));
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.click(findDayButton(new Date(2026, 7, 15)));
    expect(onChange).toHaveBeenCalledWith(['2026-08-10', '2026-08-15']);
  });

  it('applies Today and Last 7 days quick presets and clears to null', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 7, 13, 10, 0, 0));

    const onChange = vi.fn();
    const { rerender } = render(
      <DateRangePicker value={null} onChange={onChange} aria-label="Period" />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Period' }));
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(onChange).toHaveBeenCalledWith(['2026-08-13', '2026-08-13']);

    fireEvent.click(screen.getByRole('button', { name: 'Period' }));
    fireEvent.click(screen.getByRole('button', { name: 'Last 7 days' }));
    expect(onChange).toHaveBeenCalledWith(['2026-08-07', '2026-08-13']);

    onChange.mockClear();
    rerender(
      <DateRangePicker value={['2026-08-07', '2026-08-13']} onChange={onChange} aria-label="Period" />
    );
    expect(screen.getByRole('button', { name: 'Period' })).toHaveTextContent(
      '2026-08-07 – 2026-08-13'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Clear date range' }));
    expect(onChange).toHaveBeenCalledWith(null);
  });
});
