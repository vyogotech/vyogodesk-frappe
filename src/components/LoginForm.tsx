import React, { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { GalleryVerticalEnd, Loader2 } from 'lucide-react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from './ui/form';
import { useAuth } from '../contexts/AuthContext';
import { useShellConfig } from '../hooks/useShellConfig';
import { DEFAULT_BRAND_NAME } from '../core/registry/ShellRegistry';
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

const LoginForm: React.FC = () => {
  const { login, erpnextUrl, backendUrl, lockBackendUrl } = useAuth();
  const shell = useShellConfig();
  const { toast } = useToast();
  const [isLoading, setIsLoading] = useState(false);

  const loginSchema = useMemo(() => createLoginSchema(lockBackendUrl), [lockBackendUrl]);

  const form = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      username: '',
      password: '',
      erpnextUrl: backendUrl || erpnextUrl || '',
    },
  });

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

  const brandName = shell.brand?.name ?? DEFAULT_BRAND_NAME;

  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-6 bg-muted p-6 md:p-10">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <div className="flex items-center gap-2 self-center font-medium text-foreground">
          {shell.brand?.logo ? (
            shell.brand.logo
          ) : (
            <div className="flex size-6 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <GalleryVerticalEnd className="size-4" />
            </div>
          )}
          <span>{brandName}</span>
        </div>

        <Card>
          <CardHeader className="text-center">
            <CardTitle className="text-xl">Welcome back</CardTitle>
            <CardDescription>
              {shell.brand?.subtitle ?? 'Sign in to your account to continue'}
            </CardDescription>
          </CardHeader>
          <CardContent>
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
                      <FormLabel>Username</FormLabel>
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

                <Button type="submit" className="mt-2 w-full" disabled={isLoading}>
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
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default LoginForm;
