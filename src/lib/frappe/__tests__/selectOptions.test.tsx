// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { DocField } from '../../../core/types';
import { parseSelectOptions, parseSelectOptionValues } from '../selectOptions';
import { AutocompleteField, SelectField } from '../../../views/fields/FieldRenderers';

describe('selectOptions + SelectField / AutocompleteField array options', () => {
    it('parses newline strings, string arrays (Module Def app_name), and { label, value } arrays', () => {
        expect(parseSelectOptions('\nfrappe\nerpnext\nhrms')).toEqual({
            items: [
                { value: 'frappe', label: 'frappe' },
                { value: 'erpnext', label: 'erpnext' },
                { value: 'hrms', label: 'hrms' },
            ],
            allowEmpty: true,
        });

        expect(parseSelectOptions(['', 'frappe', 'erpnext', 'hrms'])).toEqual({
            items: [
                { value: 'frappe', label: 'frappe' },
                { value: 'erpnext', label: 'erpnext' },
                { value: 'hrms', label: 'hrms' },
            ],
            allowEmpty: true,
        });

        expect(
            parseSelectOptions([
                { label: 'ERPNext', value: 'erpnext' },
                { label: 'Frappe HR', value: 'hrms', disabled: true },
            ]),
        ).toEqual({
            items: [
                { value: 'erpnext', label: 'ERPNext', disabled: false },
                { value: 'hrms', label: 'Frappe HR', disabled: true },
            ],
            allowEmpty: false,
        });

        expect(parseSelectOptionValues(['', 'b', 'a'], true)).toEqual(['a', 'b']);
    });

    it('renders SelectField and AutocompleteField without crashing when Desk scripts set options as an array', () => {
        const appNameField = {
            fieldname: 'app_name',
            fieldtype: 'Select',
            label: 'App Name',
            options: ['', 'frappe', 'erpnext', 'hrms'] as unknown as string,
        } as DocField;

        const { container } = render(
            <SelectField
                field={appNameField}
                value="erpnext"
                onChange={vi.fn()}
            />,
        );
        expect(container.textContent).toContain('erpnext');

        const autoField = {
            fieldname: 'target_app',
            fieldtype: 'Autocomplete',
            label: 'Target App',
            options: ['frappe', 'erpnext', 'hrms'] as unknown as string,
        } as DocField;

        render(
            <AutocompleteField
                field={autoField}
                value="hrms"
                onChange={vi.fn()}
            />,
        );
        const input = screen.getByDisplayValue('hrms') as HTMLInputElement;
        expect(input.getAttribute('list')).toBeTruthy();
    });
});
