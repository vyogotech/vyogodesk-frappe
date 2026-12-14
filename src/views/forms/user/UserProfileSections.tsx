import React, { useMemo, useState } from 'react';
import { Copy, ExternalLink, KeyRound, RefreshCw, Search } from 'lucide-react';
import type { DocTypeMeta, Document } from '../../../core/types';
import { Button } from '../../../components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../components/ui/card';
import { Checkbox } from '../../../components/ui/checkbox';
import { Input } from '../../../components/ui/input';
import { Label } from '../../../components/ui/label';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../components/ui/select';
import { Separator } from '../../../components/ui/separator';
import { Switch } from '../../../components/ui/switch';
import { Textarea } from '../../../components/ui/textarea';
import { LinkField } from '../../fields/LinkField';
import { cn } from '../../../lib/utils';
import {
  extractAssignedRoles,
  getMetaSelectOptions,
  toggleUserRoleRow,
  type RoleOption,
} from './userProfileHelpers';

export interface SectionProps {
  doc: Document;
  meta: DocTypeMeta | null;
  errors: Record<string, string>;
  canSave: boolean;
  canEditAdmin: boolean;
  isNew: boolean;
  onChange: (fieldname: string, value: unknown) => void;
}

function asStr(val: unknown): string {
  return typeof val === 'string' ? val : val === null || val === undefined ? '' : String(val);
}

function asBool(val: unknown): boolean {
  return val === 1 || val === true || val === '1';
}

export const ProfileSection: React.FC<SectionProps> = ({
  doc,
  meta,
  errors,
  canSave,
  isNew,
  onChange,
}) => {
  const themeOptions = useMemo(
    () => getMetaSelectOptions(meta, 'desk_theme', ['Automatic', 'Light', 'Dark']),
    [meta]
  );
  const timeZones = useMemo(
    () =>
      getMetaSelectOptions(meta, 'time_zone', [
        'UTC',
        'Asia/Kolkata',
        'Australia/Sydney',
        'America/New_York',
        'Europe/London',
      ]),
    [meta]
  );

  return (
    <div className="flex flex-col gap-5">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Personal Information</CardTitle>
          <CardDescription>
            Core identity details stored on the Frappe User record.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <Separator />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="user-first-name">
                First Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="user-first-name"
                value={asStr(doc.first_name)}
                disabled={!canSave}
                aria-invalid={Boolean(errors.first_name)}
                onChange={(e) => onChange('first_name', e.target.value)}
                placeholder="First name"
              />
              {errors.first_name && (
                <p className="text-xs text-destructive">{errors.first_name}</p>
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="user-last-name">Last Name</Label>
              <Input
                id="user-last-name"
                value={asStr(doc.last_name)}
                disabled={!canSave}
                onChange={(e) => onChange('last_name', e.target.value)}
                placeholder="Last name"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="user-email">
                Email <span className="text-destructive">*</span>
              </Label>
              <Input
                id="user-email"
                type="email"
                value={asStr(doc.email)}
                disabled={!canSave || !isNew}
                aria-invalid={Boolean(errors.email)}
                onChange={(e) => onChange('email', e.target.value)}
                placeholder="name@company.com"
              />
              {errors.email && <p className="text-xs text-destructive">{errors.email}</p>}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="user-username">Username</Label>
              <Input
                id="user-username"
                value={asStr(doc.username)}
                disabled={!canSave}
                onChange={(e) => onChange('username', e.target.value)}
                placeholder="username"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="user-mobile">Mobile No</Label>
              <Input
                id="user-mobile"
                type="tel"
                value={asStr(doc.mobile_no)}
                disabled={!canSave}
                onChange={(e) => onChange('mobile_no', e.target.value)}
                placeholder="+1 555 0100"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="user-location">Location</Label>
              <Input
                id="user-location"
                value={asStr(doc.location)}
                disabled={!canSave}
                onChange={(e) => onChange('location', e.target.value)}
                placeholder="City, Country"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Bio &amp; Regional Settings</CardTitle>
          <CardDescription>
            Language, timezone, and profile summary shown across workspaces.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <Separator />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="user-bio">Bio</Label>
            <Textarea
              id="user-bio"
              rows={3}
              value={asStr(doc.bio)}
              disabled={!canSave}
              onChange={(e) => onChange('bio', e.target.value)}
              placeholder="Role summary, team, or responsibilities..."
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="user-timezone">Time Zone</Label>
              <Select
                value={asStr(doc.time_zone) || undefined}
                disabled={!canSave}
                onValueChange={(val) => onChange('time_zone', val)}
              >
                <SelectTrigger id="user-timezone">
                  <SelectValue placeholder="Select time zone" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {timeZones.map((tz) => (
                      <SelectItem key={tz} value={tz}>
                        {tz}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Language</Label>
              <LinkField
                field={{
                  fieldname: 'language',
                  fieldtype: 'Link',
                  label: 'Language',
                  options: 'Language',
                  only_select: 1,
                }}
                value={asStr(doc.language)}
                disabled={!canSave}
                hideOpenLink
                doc={doc}
                onChange={(val) => onChange('language', val)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="user-theme">Desk Theme</Label>
              <Select
                value={asStr(doc.desk_theme) || undefined}
                disabled={!canSave}
                onValueChange={(val) => onChange('desk_theme', val)}
              >
                <SelectTrigger id="user-theme">
                  <SelectValue placeholder="Select theme" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {themeOptions.map((opt) => (
                      <SelectItem key={opt} value={opt}>
                        {opt}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

interface RolesAccessSectionProps extends SectionProps {
  availableRoles: readonly RoleOption[];
  onOpenUserPermissions: () => void;
}

export const RolesAccessSection: React.FC<RolesAccessSectionProps> = ({
  doc,
  canEditAdmin,
  availableRoles,
  onChange,
  onOpenUserPermissions,
}) => {
  const [roleQuery, setRoleQuery] = useState('');
  const assigned = useMemo(() => extractAssignedRoles(doc), [doc]);

  const mergedRoles = useMemo(() => {
    const names = new Set<string>(availableRoles.map((r) => r.name));
    for (const r of assigned) names.add(r);
    const q = roleQuery.trim().toLowerCase();
    return Array.from(names)
      .sort((a, b) => a.localeCompare(b))
      .filter((r) => !q || r.toLowerCase().includes(q));
  }, [availableRoles, assigned, roleQuery]);

  return (
    <div className="flex flex-col gap-5">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
          <div className="flex flex-col gap-1">
            <CardTitle className="text-base">Role &amp; Module Profiles</CardTitle>
            <CardDescription>
              Assign reusable permission bundles or fine-tune individual roles below.
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenUserPermissions}
          >
            <ExternalLink className="mr-1.5 size-3.5" />
            User Permissions
          </Button>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <Separator />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label>Role Profile</Label>
              <LinkField
                field={{
                  fieldname: 'role_profile_name',
                  fieldtype: 'Link',
                  label: 'Role Profile',
                  options: 'Role Profile',
                }}
                value={asStr(doc.role_profile_name)}
                disabled={!canEditAdmin}
                hideOpenLink
                doc={doc}
                onChange={(val) => onChange('role_profile_name', val)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Module Profile</Label>
              <LinkField
                field={{
                  fieldname: 'module_profile',
                  fieldtype: 'Link',
                  label: 'Module Profile',
                  options: 'Module Profile',
                }}
                value={asStr(doc.module_profile)}
                disabled={!canEditAdmin}
                hideOpenLink
                doc={doc}
                onChange={(val) => onChange('module_profile', val)}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <div className="flex flex-col gap-1">
            <CardTitle className="text-base">Assigned Roles ({assigned.size})</CardTitle>
            <CardDescription>
              Search and toggle roles directly on this user account.
            </CardDescription>
          </div>
          <div className="relative w-full sm:w-56">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
            <Input
              type="search"
              value={roleQuery}
              onChange={(e) => setRoleQuery(e.target.value)}
              placeholder="Filter roles..."
              aria-label="Filter roles"
              className="h-8 pl-8 text-xs"
            />
          </div>
        </CardHeader>
        <CardContent>
          {mergedRoles.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No matching roles found.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {mergedRoles.map((roleName) => {
                const checked = assigned.has(roleName);
                return (
                  <label
                    key={roleName}
                    className={cn(
                      'flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-xs font-medium transition-colors',
                      checked
                        ? 'border-primary/40 bg-primary/5 text-foreground'
                        : 'border-border bg-background text-muted-foreground',
                      canEditAdmin
                        ? 'cursor-pointer hover:bg-accent/50'
                        : 'cursor-not-allowed opacity-65'
                    )}
                  >
                    <Checkbox
                      checked={checked}
                      disabled={!canEditAdmin}
                      aria-label={roleName}
                      onCheckedChange={(next) =>
                        onChange('roles', toggleUserRoleRow(doc, roleName, next === true))
                      }
                    />
                    <span className="truncate">{roleName}</span>
                  </label>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

interface SecurityApiSectionProps extends SectionProps {
  generatedSecret: string | null;
  generatingKeys: boolean;
  onGenerateKeys: () => void;
  onCopy: (label: string, text: string) => void;
}

export const SecurityApiSection: React.FC<SecurityApiSectionProps> = ({
  doc,
  canSave,
  canEditAdmin,
  generatedSecret,
  generatingKeys,
  onChange,
  onGenerateKeys,
  onCopy,
}) => (
  <div className="flex flex-col gap-5">
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Password &amp; Session Controls</CardTitle>
        <CardDescription>
          Change password and configure concurrent sign-ins or IP restrictions.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <Separator />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="user-new-password">New Password</Label>
            <Input
              id="user-new-password"
              type="password"
              value={asStr(doc.new_password)}
              disabled={!canSave}
              onChange={(e) => onChange('new_password', e.target.value)}
              placeholder="Leave blank to keep unchanged"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="user-sessions">Simultaneous Sessions</Label>
            <Input
              id="user-sessions"
              type="number"
              min={1}
              value={asStr(doc.simultaneous_sessions)}
              disabled={!canEditAdmin}
              onChange={(e) => onChange('simultaneous_sessions', Number(e.target.value) || 1)}
              placeholder="2"
            />
          </div>
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Label htmlFor="user-restrict-ip">Restrict IP</Label>
            <Input
              id="user-restrict-ip"
              value={asStr(doc.restrict_ip)}
              disabled={!canEditAdmin}
              onChange={(e) => onChange('restrict_ip', e.target.value)}
              placeholder="Optional comma-separated IP addresses or CIDRs"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border bg-muted/30 px-4 py-3 text-xs">
          <div className="flex flex-col gap-0.5">
            <span className="text-muted-foreground">Last Login</span>
            <span className="font-medium tabular-nums text-foreground">
              {asStr(doc.last_login) || 'Never'}
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-muted-foreground">Last Known IP</span>
            <span className="font-mono font-medium text-foreground">
              {asStr(doc.last_ip) || '—'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Label htmlFor="user-logout-all" className="text-xs">
              Logout all sessions on save
            </Label>
            <Switch
              id="user-logout-all"
              checked={asBool(doc.logout_all_sessions)}
              disabled={!canSave}
              onCheckedChange={(checked) => onChange('logout_all_sessions', checked ? 1 : 0)}
            />
          </div>
        </div>
      </CardContent>
    </Card>

    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div className="flex flex-col gap-1">
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="size-4 text-muted-foreground" />
            API Access
          </CardTitle>
          <CardDescription>
            Generate token credentials for REST API, CLI, and mobile clients.
          </CardDescription>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!canEditAdmin || generatingKeys}
          onClick={onGenerateKeys}
        >
          <RefreshCw className={cn('mr-1.5 size-3.5', generatingKeys && 'animate-spin')} />
          {generatingKeys ? 'Generating...' : 'Generate Keys'}
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Separator />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="user-api-key">API Key</Label>
            <div className="flex items-center gap-1.5">
              <Input
                id="user-api-key"
                readOnly
                value={asStr(doc.api_key) || 'Not generated'}
                className="font-mono text-xs"
              />
              {asStr(doc.api_key) && (
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Copy API Key"
                  onClick={() => onCopy('API Key', asStr(doc.api_key))}
                >
                  <Copy className="size-3.5" />
                </Button>
              )}
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="user-api-secret">API Secret</Label>
            <div className="flex items-center gap-1.5">
              <Input
                id="user-api-secret"
                readOnly
                value={generatedSecret ?? (asStr(doc.api_key) ? '••••••••••••••••' : 'Not generated')}
                className="font-mono text-xs"
              />
              {generatedSecret && (
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Copy API Secret"
                  onClick={() => onCopy('API Secret', generatedSecret)}
                >
                  <Copy className="size-3.5" />
                </Button>
              )}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  </div>
);

export const PreferencesSection: React.FC<SectionProps> = ({ doc, canSave, onChange }) => {
  const toggles: { field: string; title: string; desc: string }[] = [
    {
      field: 'document_follow_notify',
      title: 'Document Follow Alerts',
      desc: 'Receive email notifications for updates on followed documents.',
    },
    {
      field: 'allowed_in_mentions',
      title: 'Allowed in @Mentions',
      desc: 'Let teammates tag this account in comments and timeline notes.',
    },
    {
      field: 'thread_notify',
      title: 'Thread Notifications',
      desc: 'Notify when someone replies to a comment thread you joined.',
    },
    {
      field: 'mute_sounds',
      title: 'Mute Desk Sounds',
      desc: 'Silence audio chimes for saves, submissions, and alerts.',
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Workspace &amp; Notification Preferences</CardTitle>
          <CardDescription>
            Default landing workspace, email signature, and notification switches.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <Separator />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label>Default Workspace</Label>
              <LinkField
                field={{
                  fieldname: 'default_workspace',
                  fieldtype: 'Link',
                  label: 'Default Workspace',
                  options: 'Workspace',
                  only_select: 1,
                }}
                value={asStr(doc.default_workspace)}
                disabled={!canSave}
                hideOpenLink
                doc={doc}
                onChange={(val) => onChange('default_workspace', val)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="user-default-app">Default App</Label>
              <Input
                id="user-default-app"
                value={asStr(doc.default_app)}
                disabled={!canSave}
                onChange={(e) => onChange('default_app', e.target.value)}
                placeholder="e.g. erpnext"
              />
            </div>
          </div>

          <div className="flex flex-col divide-y divide-border rounded-lg border border-border">
            {toggles.map((item) => (
              <div
                key={item.field}
                className="flex items-center justify-between gap-4 px-4 py-3"
              >
                <div className="flex flex-col gap-0.5">
                  <Label htmlFor={`toggle-${item.field}`} className="text-sm font-medium">
                    {item.title}
                  </Label>
                  <p className="text-xs text-muted-foreground">{item.desc}</p>
                </div>
                <Switch
                  id={`toggle-${item.field}`}
                  checked={asBool(doc[item.field])}
                  disabled={!canSave}
                  onCheckedChange={(checked) => onChange(item.field, checked ? 1 : 0)}
                />
              </div>
            ))}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="user-email-sig">Email Signature</Label>
            <Textarea
              id="user-email-sig"
              rows={3}
              value={asStr(doc.email_signature)}
              disabled={!canSave}
              onChange={(e) => onChange('email_signature', e.target.value)}
              placeholder="Optional signature appended to outgoing emails..."
            />
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
