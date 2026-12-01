import { CURRENCIES, type ThemePreference, type UserDTO } from '@expense-tracker/shared';
import { Bell, FlaskConical, KeyRound, LogOut, Palette, ShieldAlert, Trash2, User } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';

import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { ErrorState, errorMessage, PageHeader } from '@/components/common/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Label, Select } from '@/components/ui/input';
import { Segmented } from '@/components/ui/tabs-lite';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/theme';

import { deleteAccountData, useLoadDemoData, useMe, useRemoveDemoData, useUpdateMe } from './api';

function Section({ icon: Icon, title, description, children }: { icon: typeof User; title: string; description: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><Icon className="size-4" /> {title}</CardTitle><CardDescription>{description}</CardDescription></CardHeader>
      <CardContent className="space-y-4">{children}</CardContent>
    </Card>
  );
}

const NOTIFICATION_ROWS: { key: keyof UserDTO['preferences']['notifications']; title: string; hint: string }[] = [
  { key: 'budgetAlerts', title: 'Budget alerts', hint: 'When spending nears or passes a budget limit.' },
  { key: 'goalMilestones', title: 'Goal milestones', hint: 'At 25%, 50%, 75% and when a goal is reached.' },
  { key: 'importComplete', title: 'Import complete', hint: 'When a statement import finishes.' },
  { key: 'weeklySummary', title: 'Weekly summary', hint: 'Saved as a preference; weekly summaries are not sent yet.' },
];

export function SettingsPage() {
  const { client, user } = useAuth();
  const { setTheme } = useTheme();
  const navigate = useNavigate();
  const { data: me, isPending, isError, error, refetch } = useMe();
  const update = useUpdateMe();
  const loadDemo = useLoadDemoData();
  const removeDemo = useRemoveDemoData();

  const [name, setName] = useState('');
  useEffect(() => { if (me) setName(me.displayName); }, [me?.displayName]); // eslint-disable-line react-hooks/exhaustive-deps

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [typed, setTyped] = useState('');
  const [password, setPassword] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [resetSent, setResetSent] = useState(false);

  const usesPassword = !!user?.providers.includes('email');
  const patch = (body: Parameters<typeof update.mutate>[0], ok?: string) => update.mutate(body, { onSuccess: () => ok && toast.success(ok), onError: (e) => toast.error(errorMessage(e)) });

  async function deleteAccount() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await client.reauthenticate(usesPassword ? password : undefined); // proves it's really them
      const result = await deleteAccountData(); // removes every record, and the login too when the server can
      await client.deleteIdentity(); // ends this browser's session
      if (result.identityDeleted) toast.success('Your account and data have been deleted');
      else toast.success('Your data has been deleted. Your sign-in itself was kept; signing in again starts a blank account.');
      navigate('/login', { replace: true });
    } catch (e) {
      setDeleteError(errorMessage(e));
    } finally {
      setDeleting(false);
    }
  }

  if (isError) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (isPending || !me) return <div className="space-y-4"><Skeleton className="h-48" /><Skeleton className="h-48" /><Skeleton className="h-48" /></div>;

  const nameChanged = name.trim() !== me.displayName && name.trim().length > 0;

  return (
    <div className="max-w-3xl space-y-5 animate-in fade-in-0 duration-300">
      <PageHeader title="Settings" description="Profile, preferences and security." />

      <Section icon={User} title="Profile" description="How you appear in the app.">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5"><Label htmlFor="s-name">Name</Label><Input id="s-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="s-email">Email</Label><Input id="s-email" value={me.email} readOnly disabled /></div>
        </div>
        <Button disabled={!nameChanged || update.isPending} onClick={() => patch({ displayName: name.trim() }, 'Profile saved')}>Save profile</Button>
      </Section>

      <Section icon={Palette} title="Appearance & currency" description="Theme applies on all your devices.">
        <div className="space-y-1.5"><Label>Theme</Label>
          <div><Segmented label="Theme" value={me.preferences.theme} onChange={(t: ThemePreference) => { setTheme(t); patch({ preferences: { theme: t } }); }} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'system', label: 'System' }]} /></div>
        </div>
        <div className="max-w-xs space-y-1.5"><Label htmlFor="s-cur">Display currency</Label>
          <Select id="s-cur" value={me.preferences.currency} onChange={(e) => patch({ preferences: { currency: e.target.value as UserDTO['preferences']['currency'] } }, 'Currency updated')}>
            {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
          <p className="text-xs text-muted-foreground">Changes the symbol and format only — amounts are not converted. Default is INR (₹).</p>
        </div>
      </Section>

      <Section icon={Bell} title="Notifications" description="Choose what shows up in your notification bell.">
        <ul className="divide-y">
          {NOTIFICATION_ROWS.map((r) => (
            <li key={r.key} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
              <div><Label htmlFor={`n-${r.key}`}>{r.title}</Label><p className="text-xs text-muted-foreground">{r.hint}</p></div>
              <Switch id={`n-${r.key}`} checked={me.preferences.notifications[r.key]} onCheckedChange={(v) => patch({ preferences: { notifications: { [r.key]: v } } })} />
            </li>
          ))}
        </ul>
      </Section>

      <Section icon={FlaskConical} title="Demo data" description="Clearly labelled sample data to explore the app. It is never mixed into your real totals once removed.">
        {me.hasDemoData ? (
          <div className="flex flex-wrap items-center gap-3"><Badge variant="demo">Demo data is on</Badge><Button variant="outline" disabled={removeDemo.isPending} onClick={() => removeDemo.mutate(undefined, { onSuccess: (r) => toast.success(`Removed ${r.transactions} demo transactions`), onError: (e) => toast.error(errorMessage(e)) })}>{removeDemo.isPending ? 'Removing…' : 'Remove demo data'}</Button><span className="text-xs text-muted-foreground">Only items marked “Demo” are removed. Anything you edited or added stays.</span></div>
        ) : (
          <div className="flex flex-wrap items-center gap-3"><Button variant="outline" disabled={loadDemo.isPending} onClick={() => loadDemo.mutate(undefined, { onSuccess: () => toast.success('Demo data loaded'), onError: (e) => toast.error(errorMessage(e)) })}>{loadDemo.isPending ? 'Loading…' : 'Load demo data'}</Button><span className="text-xs text-muted-foreground">Adds ~3 months of sample transactions, budgets and goals, each marked “Demo”.</span></div>
        )}
      </Section>

      <Section icon={KeyRound} title="Security" description="Keep your account safe.">
        {usesPassword ? (
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="outline" disabled={resetSent} onClick={() => user?.email && client.sendPasswordReset(user.email).then(() => { setResetSent(true); toast.success('Password reset email sent'); }).catch((e: unknown) => toast.error(errorMessage(e)))}>{resetSent ? 'Reset email sent' : 'Email me a password reset link'}</Button>
            <span className="text-xs text-muted-foreground">Sent to {user?.email}.</span>
          </div>
        ) : <p className="text-sm text-muted-foreground">You sign in with Google, so your password is managed by your Google account.</p>}
        <p className="text-xs text-muted-foreground">We never ask for your UPI PIN, card details or bank password. Uploaded statements are read in memory and not stored.</p>
        <Button variant="outline" onClick={() => void client.signOut().then(() => navigate('/login'))}><LogOut /> Sign out</Button>
      </Section>

      <Card className="border-destructive/40">
        <CardHeader><CardTitle className="flex items-center gap-2 text-destructive"><ShieldAlert className="size-4" /> Delete account</CardTitle><CardDescription>Permanently deletes your account and every transaction, budget, goal, import and chat. This cannot be undone.</CardDescription></CardHeader>
        <CardContent><Button variant="destructive" onClick={() => { setTyped(''); setPassword(''); setDeleteError(null); setConfirmDelete(true); }}><Trash2 /> Delete my account…</Button></CardContent>
      </Card>

      <ConfirmDialog open={confirmDelete} onOpenChange={setConfirmDelete} title="Delete your account?" description="All your data will be erased immediately. Type DELETE to confirm." confirmLabel="Delete everything" pending={deleting} onConfirm={() => { if (typed === 'DELETE' && (!usesPassword || password)) void deleteAccount(); else setDeleteError(typed !== 'DELETE' ? 'Type DELETE in capitals to confirm.' : 'Enter your password to confirm.'); }}>
        <div className="space-y-3">
          <div className="space-y-1.5"><Label htmlFor="del-confirm">Type DELETE</Label><Input id="del-confirm" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} /></div>
          {usesPassword ? <div className="space-y-1.5"><Label htmlFor="del-pass">Your password</Label><Input id="del-pass" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></div> : <p className="text-xs text-muted-foreground">You&apos;ll be asked to confirm with Google.</p>}
          {deleteError ? <Alert variant="destructive">{deleteError}</Alert> : null}
        </div>
      </ConfirmDialog>
    </div>
  );
}
