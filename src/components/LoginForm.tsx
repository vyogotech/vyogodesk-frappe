import React, { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import {
  CheckCircle2,
  GalleryVerticalEnd,
  Globe,
  Loader2,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Card, CardContent } from './ui/card';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from './ui/form';
import { useAuth } from '../contexts/AuthContext';
import { useShellConfig } from '../hooks/useShellConfig';
import { DEFAULT_BRAND_NAME } from '../core/registry/ShellRegistry';
import { getRuntimeConfig } from '../lib/api/config';
import {
  fetchLoginOptions,
  resolveLoginUrl,
  sendLoginLink,
  type LoginOptions,
  type SocialLoginProvider,
} from '../lib/api/loginOptions';
import { useToast } from '../hooks/use-toast';

function createLoginSchema(lockBackendUrl: boolean) {
  return z.object({
    username: z.string().min(1, 'Username is required'),
    password: z.string().min(1, 'Password is required'),
    erpnextUrl: lockBackendUrl
      ? z.string().optional()
      : z.string().url('Please enter a valid Frappe instance URL'),
  });
}

type LoginFormData = {
  username: string;
  password: string;
  erpnextUrl?: string;
};

function isValidHttpUrl(value: string | undefined): value is string {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function mergeProviders(
  ...groups: (readonly SocialLoginProvider[] | undefined)[]
): SocialLoginProvider[] {
  const byName = new Map<string, SocialLoginProvider>();
  for (const group of groups) {
    if (!group) continue;
    for (const provider of group) {
      if (!byName.has(provider.name)) {
        byName.set(provider.name, provider);
      }
    }
  }
  return Array.from(byName.values());
}

const ProviderGlyph: React.FC<{ provider: SocialLoginProvider }> = ({ provider }) => {
  if (provider.icon) {
    return <img src={provider.icon} alt="" className="size-4 shrink-0 object-contain" />;
  }
  const key = provider.provider_name.toLowerCase();
  if (key.includes('google')) {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 shrink-0">
        <path
          d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z"
          fill="currentColor"
        />
      </svg>
    );
  }
  if (key.includes('github')) {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 shrink-0">
        <path
          d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"
          fill="currentColor"
        />
      </svg>
    );
  }
  return <Globe className="size-4 shrink-0" />;
};

const LoginForm: React.FC = () => {
  const { login, erpnextUrl, backendUrl, lockBackendUrl } = useAuth();
  const shell = useShellConfig();
  const runtimeConfig = getRuntimeConfig();
  const { toast } = useToast();

  const [isLoading, setIsLoading] = useState(false);
  const [remoteOptions, setRemoteOptions] = useState<Partial<LoginOptions> | null>(null);
  const [emailLinkMode, setEmailLinkMode] = useState(false);
  const [emailLinkAddress, setEmailLinkAddress] = useState('');
  const [emailLinkSent, setEmailLinkSent] = useState(false);
  const [emailLinkSending, setEmailLinkSending] = useState(false);

  const loginSchema = useMemo(() => createLoginSchema(lockBackendUrl), [lockBackendUrl]);

  const form = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      username: '',
      password: '',
      erpnextUrl: backendUrl || erpnextUrl || '',
    },
  });

  const watchedUrl = form.watch('erpnextUrl');
  const configuredBaseUrl = backendUrl || erpnextUrl || runtimeConfig.backendUrl || '';
  const targetLookupUrl = lockBackendUrl
    ? configuredBaseUrl
    : isValidHttpUrl(watchedUrl)
      ? watchedUrl
      : configuredBaseUrl;

  const [debouncedLookupUrl, setDebouncedLookupUrl] = useState(targetLookupUrl);

  useEffect(() => {
    if (lockBackendUrl || targetLookupUrl === debouncedLookupUrl) {
      setDebouncedLookupUrl(targetLookupUrl);
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedLookupUrl(targetLookupUrl);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [targetLookupUrl, debouncedLookupUrl, lockBackendUrl]);

  const loginOptionsMethod = shell.auth?.loginOptionsMethod ?? runtimeConfig.loginOptionsMethod;
  const shouldDiscoverOptions = Boolean(debouncedLookupUrl || lockBackendUrl || loginOptionsMethod);

  useEffect(() => {
    if (!shouldDiscoverOptions) {
      setRemoteOptions(null);
      return;
    }

    const controller = new AbortController();
    const rawCurrentPath =
      typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '/';
    const normalizedPath =
      typeof window !== 'undefined' && window.location.pathname.replace(/\/+$/, '') === '/login'
        ? new URLSearchParams(window.location.search).get('redirect-to') || '/'
        : rawCurrentPath || '/';
    const sameOriginRedirect =
      typeof window !== 'undefined' &&
      (!debouncedLookupUrl || debouncedLookupUrl.replace(/\/$/, '') === window.location.origin) &&
      normalizedPath.startsWith('/') &&
      !normalizedPath.startsWith('//')
        ? normalizedPath
        : '/';

    void fetchLoginOptions({
      baseUrl: debouncedLookupUrl,
      loginOptionsMethod,
      redirectTo: sameOriginRedirect,
      signal: controller.signal,
    }).then((options) => {
      if (!controller.signal.aborted) {
        setRemoteOptions(options);
      }
    });

    return () => controller.abort();
  }, [debouncedLookupUrl, shouldDiscoverOptions, loginOptionsMethod]);

  const effectiveOptions = useMemo<LoginOptions>(() => {
    const baseProviders = mergeProviders(
      shell.auth?.providers,
      remoteOptions?.providers,
      runtimeConfig.loginOptions?.providers
    );
    const resolvedProviders = baseProviders.map((provider) => ({
      ...provider,
      auth_url: resolveLoginUrl(provider.auth_url, debouncedLookupUrl),
    }));

    const disableUserPassLogin =
      shell.auth?.disableUserPassLogin ??
      remoteOptions?.disableUserPassLogin ??
      runtimeConfig.loginOptions?.disableUserPassLogin ??
      false;

    const loginWithEmailLink =
      shell.auth?.loginWithEmailLink ??
      remoteOptions?.loginWithEmailLink ??
      runtimeConfig.loginOptions?.loginWithEmailLink ??
      false;

    const disableSignup =
      shell.auth?.disableSignup ??
      remoteOptions?.disableSignup ??
      runtimeConfig.loginOptions?.disableSignup ??
      true;

    const rawSignupUrl =
      shell.auth?.signupUrl ??
      remoteOptions?.signupUrl ??
      runtimeConfig.loginOptions?.signupUrl ??
      (debouncedLookupUrl ? '/login#signup' : undefined);

    return {
      providers: resolvedProviders,
      disableUserPassLogin,
      disableSignup,
      loginWithEmailLink,
      loginLabel: remoteOptions?.loginLabel ?? runtimeConfig.loginOptions?.loginLabel,
      appName: remoteOptions?.appName ?? runtimeConfig.loginOptions?.appName,
      logo: remoteOptions?.logo ?? runtimeConfig.loginOptions?.logo,
      signupUrl: rawSignupUrl ? resolveLoginUrl(rawSignupUrl, debouncedLookupUrl) : undefined,
    };
  }, [shell.auth, remoteOptions, runtimeConfig.loginOptions, debouncedLookupUrl]);

  const onSubmit = async (data: LoginFormData) => {
    setIsLoading(true);
    try {
      await login(
        data.username,
        data.password,
        lockBackendUrl ? backendUrl || undefined : data.erpnextUrl
      );
      toast({
        title: 'Signed in',
        description: 'Welcome back to your workspace.',
      });
    } catch (error: unknown) {
      const description =
        error instanceof Error && error.message ? error.message : 'Please check your credentials.';
      toast({
        title: 'Authentication Failed',
        description,
        variant: 'destructive',
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleSendLoginLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailLinkAddress.trim()) return;
    setEmailLinkSending(true);
    try {
      await sendLoginLink({ baseUrl: debouncedLookupUrl, email: emailLinkAddress.trim() });
      setEmailLinkSent(true);
      toast({
        title: 'Login link sent',
        description: 'Check your email for a one-time sign-in link.',
      });
    } catch (error: unknown) {
      const description =
        error instanceof Error && error.message ? error.message : 'Unable to send login link.';
      toast({
        title: 'Request Failed',
        description,
        variant: 'destructive',
      });
    } finally {
      setEmailLinkSending(false);
    }
  };

  const brandName = shell.brand?.name ?? effectiveOptions.appName ?? DEFAULT_BRAND_NAME;
  const showPasswordForm = !effectiveOptions.disableUserPassLogin && !emailLinkMode;
  const showSocialDivider =
    effectiveOptions.providers.length > 0 &&
    (showPasswordForm || (effectiveOptions.loginWithEmailLink && emailLinkMode));
  const showSignupFooter = !effectiveOptions.disableSignup && Boolean(effectiveOptions.signupUrl);

  return (
    <div className="flex min-h-svh flex-col items-center justify-center bg-muted p-6 md:p-10">
      <div className="w-full max-w-sm md:max-w-3xl">
        <Card className="overflow-hidden p-0 shadow-sm">
          <CardContent className="grid p-0 md:grid-cols-2">
            <div className="flex flex-col justify-center gap-6 p-6 md:p-8">
              <div className="flex items-center gap-2 font-medium text-foreground">
                {shell.brand?.logo ? (
                  shell.brand.logo
                ) : effectiveOptions.logo ? (
                  <img
                    src={effectiveOptions.logo}
                    alt={brandName}
                    className="size-6 rounded-md object-contain"
                  />
                ) : (
                  <div className="flex size-6 items-center justify-center rounded-md bg-primary text-primary-foreground">
                    <GalleryVerticalEnd className="size-4" />
                  </div>
                )}
                <span>{brandName}</span>
              </div>

              <div className="flex flex-col gap-1">
                <h1 className="text-2xl font-bold tracking-tight text-foreground">Welcome back</h1>
                <p className="text-sm text-muted-foreground">
                  {shell.brand?.subtitle ?? 'Sign in to your account to continue'}
                </p>
              </div>

              {!lockBackendUrl && emailLinkMode && (
                <div className="flex flex-col gap-1.5">
                  <label className="text-sm font-medium text-foreground" htmlFor="email-link-url">
                    Instance URL
                  </label>
                  <Input
                    id="email-link-url"
                    type="url"
                    autoComplete="url"
                    placeholder="https://your-instance.erpnext.com"
                    value={watchedUrl ?? ''}
                    onChange={(e) => form.setValue('erpnextUrl', e.target.value)}
                  />
                </div>
              )}

              {showPasswordForm && (
                <Form {...form}>
                  <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
                    {!lockBackendUrl && (
                      <FormField
                        control={form.control}
                        name="erpnextUrl"
                        render={({ field }) => (
                          <FormItem className="flex flex-col gap-1.5">
                            <FormLabel>Instance URL</FormLabel>
                            <FormControl>
                              <Input
                                type="url"
                                autoComplete="url"
                                placeholder="https://your-instance.erpnext.com"
                                {...field}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    )}

                    <FormField
                      control={form.control}
                      name="username"
                      render={({ field }) => (
                        <FormItem className="flex flex-col gap-1.5">
                          <FormLabel>{effectiveOptions.loginLabel || 'Username'}</FormLabel>
                          <FormControl>
                            <Input
                              type="text"
                              autoComplete="username"
                              placeholder="Enter your username"
                              {...field}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="password"
                      render={({ field }) => (
                        <FormItem className="flex flex-col gap-1.5">
                          <FormLabel>Password</FormLabel>
                          <FormControl>
                            <Input
                              type="password"
                              autoComplete="current-password"
                              placeholder="••••••••"
                              {...field}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <Button type="submit" className="mt-1 w-full" disabled={isLoading}>
                      {isLoading ? (
                        <>
                          <Loader2 className="mr-2 size-4 animate-spin" />
                          Signing in...
                        </>
                      ) : (
                        'Sign in'
                      )}
                    </Button>
                  </form>
                </Form>
              )}

              {effectiveOptions.loginWithEmailLink &&
                (emailLinkMode || effectiveOptions.disableUserPassLogin) && (
                  <form onSubmit={handleSendLoginLink} className="flex flex-col gap-3">
                    {emailLinkSent ? (
                      <div className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/50 p-3 text-sm text-foreground">
                        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
                        <span>
                          If an account exists for <strong>{emailLinkAddress}</strong>, a sign-in
                          link has been sent.
                        </span>
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-col gap-1.5">
                          <label className="text-sm font-medium text-foreground" htmlFor="email-link-address">
                            Email
                          </label>
                          <Input
                            id="email-link-address"
                            type="email"
                            required
                            autoComplete="email"
                            placeholder="name@company.com"
                            value={emailLinkAddress}
                            onChange={(e) => setEmailLinkAddress(e.target.value)}
                          />
                        </div>
                        <Button
                          type="submit"
                          variant={showPasswordForm ? 'outline' : 'default'}
                          className="w-full"
                          disabled={emailLinkSending}
                        >
                          {emailLinkSending ? (
                            <>
                              <Loader2 className="mr-2 size-4 animate-spin" />
                              Sending link...
                            </>
                          ) : (
                            <>
                              <Mail className="mr-2 size-4" />
                              Send login link
                            </>
                          )}
                        </Button>
                      </>
                    )}
                  </form>
                )}

              {effectiveOptions.loginWithEmailLink && !effectiveOptions.disableUserPassLogin && (
                <div className="text-center">
                  <button
                    type="button"
                    className="text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                    onClick={() => {
                      setEmailLinkSent(false);
                      setEmailLinkMode((prev) => !prev);
                    }}
                  >
                    {emailLinkMode ? 'Back to password sign in' : 'Sign in with email link'}
                  </button>
                </div>
              )}

              {showSocialDivider && (
                <div className="relative text-center text-xs after:absolute after:inset-0 after:top-1/2 after:z-0 after:flex after:items-center after:border-t after:border-border">
                  <span className="relative z-10 bg-card px-2 text-muted-foreground">
                    Or continue with
                  </span>
                </div>
              )}

              {effectiveOptions.providers.length > 0 && (
                <div className="flex flex-col gap-2">
                  {effectiveOptions.providers.map((provider) => (
                    <Button
                      key={provider.name}
                      variant="outline"
                      className="w-full gap-2"
                      asChild
                    >
                      <a href={provider.auth_url}>
                        <ProviderGlyph provider={provider} />
                        <span>Continue with {provider.provider_name}</span>
                      </a>
                    </Button>
                  ))}
                </div>
              )}

              {showSignupFooter && effectiveOptions.signupUrl && (
                <p className="text-center text-xs text-muted-foreground">
                  Don&apos;t have an account?{' '}
                  <a
                    href={effectiveOptions.signupUrl}
                    className="font-medium text-foreground underline underline-offset-4"
                  >
                    Sign up
                  </a>
                </p>
              )}
            </div>

            <div className="relative hidden flex-col justify-between border-l border-border bg-muted/40 p-8 md:flex">
              {shell.auth?.hero ? (
                shell.auth.hero
              ) : (
                <>
                  <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    <ShieldCheck className="size-4 text-primary" />
                    <span>Enterprise Workspace</span>
                  </div>

                  <div className="space-y-4">
                    <div className="rounded-xl border border-border bg-card p-5 shadow-sm space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-muted-foreground">
                          Connected Workspace
                        </span>
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                          <span className="size-1.5 rounded-full bg-primary" />
                          Ready
                        </span>
                      </div>
                      <p className="text-base font-semibold text-foreground">
                        {shell.auth?.heroTitle ?? 'Unified Workspace'}
                      </p>
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        {shell.auth?.heroDescription ??
                          'Access records, workflows, approvals, and reports with role-based permissions and Frappe session security.'}
                      </p>
                    </div>
                  </div>

                  <p className="text-xs text-muted-foreground">
                    Protected by Frappe session authentication
                  </p>
                </>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default LoginForm;
