import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Bell,
  Camera,
  Info,
  KeyRound,
  LayoutGrid,
  Lock,
  Save,
  ShieldCheck,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useFormController } from '../../../hooks/useFormController';
import { useDocTypeDefaultView } from '../../../hooks/useRegistry';
import { useToast } from '../../../hooks/use-toast';
import { getFrappeClient } from '../../../lib/api/client';
import { FormStoreProvider } from '../../../store/formStore';
import { StatusBadge } from '../../../components/StatusBadge';
import { Alert, AlertDescription } from '../../../components/ui/alert';
import { Avatar, AvatarFallback, AvatarImage } from '../../../components/ui/avatar';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Card, CardContent } from '../../../components/ui/card';
import { Label } from '../../../components/ui/label';
import { Separator } from '../../../components/ui/separator';
import { Skeleton } from '../../../components/ui/skeleton';
import { Switch } from '../../../components/ui/switch';
import { cn } from '../../../lib/utils';
import SmartForm from '../SmartForm';
import {
  PreferencesSection,
  ProfileSection,
  RolesAccessSection,
  SecurityApiSection,
} from './UserProfileSections';
import {
  extractAssignedRoles,
  getUserDisplayName,
  getUserInitials,
  resolveUserProfilePermissions,
  type RoleOption,
} from './userProfileHelpers';

export type UserProfileTab = 'profile' | 'roles' | 'security' | 'preferences';

export interface UserProfileFormProps {
  doctype?: string;
  name?: string;
  onClose?: () => void;
}

const NAV_TABS: { id: UserProfileTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'profile', label: 'Profile', icon: UserIcon },
  { id: 'roles', label: 'Roles & Access', icon: ShieldCheck },
  { id: 'security', label: 'Security & API', icon: KeyRound },
  { id: 'preferences', label: 'Notifications', icon: Bell },
];

export const UserProfileForm: React.FC<UserProfileFormProps> = ({
  doctype = 'User',
  name,
  onClose,
}) => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const defaultView = useDocTypeDefaultView(doctype);
  const readOnly = defaultView === 'readonly';
  const isNew = !name || name === 'new' || name.startsWith('new-');

  const [activeTab, setActiveTab] = useState<UserProfileTab>('profile');
  const [showRawForm, setShowRawForm] = useState(false);
  const [availableRoles, setAvailableRoles] = useState<RoleOption[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [resettingPassword, setResettingPassword] = useState(false);
  const [generatingKeys, setGeneratingKeys] = useState(false);
  const [generatedSecret, setGeneratedSecret] = useState<string | null>(null);

  const {
    store,
    doc,
    docinfo,
    docperms,
    meta,
    isLoading,
    isSaving,
    isDirty,
    errors,
    saveDisabled,
    save,
    reload,
    setValue,
  } = useFormController({
    doctype,
    name,
    onSave: (savedDoc) => {
      toast({
        title: 'Saved',
        description: `User ${savedDoc.name || name || ''} ${isNew ? 'created' : 'updated'} successfully.`,
      });
      if (isNew && savedDoc.name && !onClose) {
        navigate(`/doctype/User/${encodeURIComponent(savedDoc.name)}`, { replace: true });
      }
    },
    onError: (err) => {
      toast({
        title: 'Error',
        description: err.message || 'Failed to save User',
        variant: 'destructive',
      });
    },
  });

  useEffect(() => {
    let cancelled = false;
    getFrappeClient()
      .getList<RoleOption>({
        doctype: 'Role',
        fields: ['name', 'desk_access'],
        filters: [
          ['disabled', '=', 0],
          ['name', 'not in', ['Guest', 'All']],
        ],
        pageLength: 200,
      })
      .then(({ rows }) => {
        if (!cancelled) setAvailableRoles(rows);
      })
      .catch(() => {
        // Self-service users may lack Role list read access; RolesAccessSection falls back to assigned roles.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const assignedCount = useMemo(() => (doc ? extractAssignedRoles(doc).size : 0), [doc]);

  if (showRawForm) {
    return (
      <div className="flex flex-col">
        <div className="flex items-center justify-end border-b border-border bg-muted/30 px-6 py-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowRawForm(false)}
          >
            <UserIcon className="mr-1.5 size-3.5" />
            Profile View
          </Button>
        </div>
        <SmartForm doctype={doctype} name={name} onClose={onClose} bypassCustomForm />
      </div>
    );
  }

  if (isLoading || !doc) {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-6">
        <Skeleton className="h-28 w-full rounded-xl" />
        <div className="grid grid-cols-1 gap-6 md:grid-cols-[210px_minmax(0,1fr)]">
          <Skeleton className="h-44 w-full rounded-xl" />
          <Skeleton className="h-80 w-full rounded-xl" />
        </div>
      </div>
    );
  }

  const { canSave, canEditAdmin } = resolveUserProfilePermissions({
    isNew,
    readOnly,
    docinfo,
    docperms,
  });

  const displayName = getUserDisplayName(doc);
  const initials = getUserInitials(displayName);
  const email = typeof doc.email === 'string' && doc.email ? doc.email : doc.name || '';
  const username = typeof doc.username === 'string' ? doc.username : '';
  const userImage = typeof doc.user_image === 'string' ? doc.user_image : '';
  const isEnabled = isNew ? doc.enabled !== 0 : doc.enabled === 1 || doc.enabled === true;
  const userType = typeof doc.user_type === 'string' && doc.user_type ? doc.user_type : 'System User';
  const lastActive = typeof doc.last_active === 'string' ? doc.last_active : '';

  const handleSave = async () => {
    try {
      await save('Save');
    } catch {
      // useFormController onError already toasted
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const uploaded = await getFrappeClient().uploadFile({
        file,
        doctype: 'User',
        docname: isNew ? undefined : doc.name,
        fieldname: 'user_image',
        isPrivate: false,
      });
      await setValue('user_image', uploaded.file_url);
      toast({ title: 'Photo uploaded', description: 'Click Save Changes to apply.' });
    } catch (err) {
      toast({
        title: 'Upload failed',
        description: err instanceof Error ? err.message : 'Could not upload photo',
        variant: 'destructive',
      });
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleResetPassword = async () => {
    if (isNew || !doc.name) return;
    setResettingPassword(true);
    try {
      await getFrappeClient().call('frappe.core.doctype.user.user.reset_password', {
        user: doc.name,
      });
      toast({
        title: 'Password reset sent',
        description: `Reset instructions sent to ${email || doc.name}.`,
      });
    } catch (err) {
      toast({
        title: 'Reset failed',
        description: err instanceof Error ? err.message : 'Could not send reset email',
        variant: 'destructive',
      });
    } finally {
      setResettingPassword(false);
    }
  };

  const handleGenerateKeys = async () => {
    if (isNew || !doc.name) return;
    setGeneratingKeys(true);
    try {
      const res = await getFrappeClient().call<{ api_secret?: string }>(
        'frappe.core.doctype.user.user.generate_keys',
        { user: doc.name }
      );
      if (res?.api_secret) {
        setGeneratedSecret(res.api_secret);
      }
      await reload();
      toast({
        title: 'API keys generated',
        description: 'Copy the API secret now — Frappe only displays it once.',
      });
    } catch (err) {
      toast({
        title: 'Failed to generate keys',
        description: err instanceof Error ? err.message : 'Permission denied',
        variant: 'destructive',
      });
    } finally {
      setGeneratingKeys(false);
    }
  };

  const handleCopy = (label: string, text: string) => {
    void navigator.clipboard?.writeText(text);
    toast({ title: `${label} copied` });
  };

  const handleFieldChange = (fieldname: string, value: unknown) => {
    void setValue(fieldname, value);
  };

  const sectionProps = {
    doc,
    meta,
    errors,
    canSave,
    canEditAdmin,
    isNew,
    onChange: handleFieldChange,
  };

  return (
    <FormStoreProvider value={store!}>
      <div className={cn('mx-auto flex w-full max-w-5xl flex-col gap-6', onClose ? 'p-5' : 'p-6')}>
        {/* Top Action Header */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            {!onClose && (
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-8 shrink-0"
                aria-label="Back to User list"
                onClick={() => navigate('/doctype/User')}
              >
                <ArrowLeft className="size-4" />
              </Button>
            )}
            <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
              <span>User</span>
              <span>/</span>
              <span className="truncate font-medium text-foreground">
                {isNew ? 'New User' : doc.name || name}
              </span>
            </div>
            {isDirty && (
              <StatusBadge tone="warning">
                Unsaved
              </StatusBadge>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8"
              onClick={() => setShowRawForm(true)}
            >
              <LayoutGrid className="mr-1.5 size-3.5" />
              Standard Form
            </Button>
            {!isNew && canEditAdmin && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8"
                disabled={resettingPassword}
                onClick={handleResetPassword}
              >
                <Lock className="mr-1.5 size-3.5" />
                Reset Password
              </Button>
            )}
            {canSave && (
              <Button
                type="button"
                size="sm"
                className="h-8"
                disabled={isSaving || saveDisabled}
                onClick={handleSave}
              >
                <Save className="mr-1.5 size-3.5" />
                {isSaving ? 'Saving...' : isNew ? 'Create User' : 'Save Changes'}
              </Button>
            )}
            {onClose && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8"
                aria-label="Close"
                onClick={onClose}
              >
                <X className="size-4" />
              </Button>
            )}
          </div>
        </header>

        {/* Hero Profile Card */}
        <Card>
          <CardContent className="flex flex-col justify-between gap-5 p-6 sm:flex-row sm:items-center">
            <div className="flex min-w-0 items-center gap-4">
              <div className="relative shrink-0">
                <Avatar className="size-16 border border-border">
                  {userImage && <AvatarImage src={userImage} alt={displayName} />}
                  <AvatarFallback className="bg-primary/15 text-base font-semibold text-primary">
                    {initials}
                  </AvatarFallback>
                </Avatar>
                {canSave && (
                  <>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      aria-label="Upload profile photo"
                      onChange={handleAvatarUpload}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      disabled={uploadingPhoto}
                      aria-label="Change profile photo"
                      title="Change profile photo"
                      className="absolute -bottom-1 -right-1 size-7 rounded-full bg-card shadow-sm"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Camera className="size-3.5" />
                    </Button>
                  </>
                )}
              </div>

              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="truncate text-xl font-semibold tracking-tight text-foreground">
                    {displayName}
                  </h1>
                  <StatusBadge tone={isEnabled ? 'success' : 'danger'}>
                    {isEnabled ? 'Active' : 'Disabled'}
                  </StatusBadge>
                  <Badge variant="outline" className="font-normal text-muted-foreground">
                    {userType}
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  {email && <span className="truncate">{email}</span>}
                  {username && <span>@{username}</span>}
                  {lastActive && <span>Last active {lastActive}</span>}
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-4 border-t border-border pt-3 sm:border-t-0 sm:pt-0">
              <div className="flex flex-col text-left sm:text-right">
                <span className="text-xs text-muted-foreground">Assigned Roles</span>
                <span className="text-sm font-semibold tabular-nums text-foreground">
                  {assignedCount} {assignedCount === 1 ? 'role' : 'roles'}
                </span>
              </div>
              <Separator orientation="vertical" className="h-8" />
              <div className="flex items-center gap-2">
                <Label htmlFor="user-enabled-switch" className="text-xs font-medium">
                  Enabled
                </Label>
                <Switch
                  id="user-enabled-switch"
                  checked={isEnabled}
                  disabled={!canEditAdmin}
                  onCheckedChange={(checked) => handleFieldChange('enabled', checked ? 1 : 0)}
                />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Two-Column Settings Layout */}
        <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-[210px_minmax(0,1fr)]">
          <nav
            aria-label="User profile sections"
            className="flex gap-1 overflow-x-auto pb-1 md:flex-col md:pb-0"
          >
            {NAV_TABS.map(({ id, label, icon: Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setActiveTab(id)}
                  className={cn(
                    'flex items-center gap-2.5 whitespace-nowrap rounded-md px-3 py-2 text-left text-xs font-medium transition-colors',
                    active
                      ? 'bg-accent text-foreground'
                      : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
                  )}
                >
                  <Icon className="size-4 shrink-0" />
                  <span className="flex-1">{label}</span>
                  {id === 'roles' && (
                    <Badge variant="secondary" className="px-1.5 py-0 text-xs tabular-nums">
                      {assignedCount}
                    </Badge>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex min-w-0 flex-col gap-5">
            {!canEditAdmin && canSave && (
              <Alert>
                <Info className="size-4" />
                <AlertDescription className="text-xs">
                  Self-service mode — you can update your profile, password, and notification
                  preferences. Roles, account status, and API keys require administrator access.
                </AlertDescription>
              </Alert>
            )}

            {activeTab === 'profile' && <ProfileSection {...sectionProps} />}
            {activeTab === 'roles' && (
              <RolesAccessSection
                {...sectionProps}
                availableRoles={availableRoles}
                onOpenUserPermissions={() => navigate('/doctype/User%20Permission')}
              />
            )}
            {activeTab === 'security' && (
              <SecurityApiSection
                {...sectionProps}
                generatedSecret={generatedSecret}
                generatingKeys={generatingKeys}
                onGenerateKeys={handleGenerateKeys}
                onCopy={handleCopy}
              />
            )}
            {activeTab === 'preferences' && <PreferencesSection {...sectionProps} />}
          </div>
        </div>
      </div>
    </FormStoreProvider>
  );
};

export default UserProfileForm;
