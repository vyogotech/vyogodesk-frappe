import type { FC } from 'react';
import { useAuth, useList } from 'vyogodesk-frappe/sdk';
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from 'vyogodesk-frappe/ui';

interface TaskRow {
  name: string;
  subject?: string;
  status?: string;
}

export const StarterOverviewPage: FC = () => {
  const { user } = useAuth();

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <Card>
        <CardHeader>
          <CardTitle>Acme Operations</CardTitle>
          <CardDescription>
            Signed in as {user?.full_name ?? user?.name ?? 'User'}
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          This custom route is registered via <code>host.routes.add</code> inside a bundled
          extension with full shell branding and theme tokens.
        </CardContent>
      </Card>
    </div>
  );
};

export const CustomTaskList: FC<{ doctype: string }> = ({ doctype }) => {
  const { data, isLoading } = useList<TaskRow>({
    doctype,
    fields: ['name', 'subject', 'status'],
    pageLength: 20,
  });

  if (isLoading) {
    return (
      <div className="space-y-3 p-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  const rows = data?.rows ?? [];

  return (
    <div className="p-6">
      <Card>
        <CardHeader>
          <CardTitle>{doctype} Board</CardTitle>
          <CardDescription>Custom list view registered via host.doctypes.registerList</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>ID</TableHead>
                <TableHead>Subject</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row: TaskRow) => (
                <TableRow key={row.name}>
                  <TableCell className="font-mono text-xs">{row.name}</TableCell>
                  <TableCell>{row.subject ?? '—'}</TableCell>
                  <TableCell>
                    <Badge variant="secondary">{row.status ?? 'Open'}</Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
};
