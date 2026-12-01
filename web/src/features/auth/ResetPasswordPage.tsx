import { CheckCircle2, LinkIcon } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useAuth, useAuthAction } from '@/lib/auth';

import { AuthLayout } from './AuthLayout';
import { TextField } from './forms';
import { validatePassword } from './RegisterPage';

/**
 * Landing page for the emailed reset link. Following the link gives Supabase a short-lived recovery
 * session; with it the user may choose a new password. Without one, the link is missing, used or expired.
 */
export function ResetPasswordPage() {
  const { status, client } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [touched, setTouched] = useState(false);
  const [done, setDone] = useState(false);
  const update = useAuthAction((p: string) => client.updatePassword(p));

  const passwordError = touched ? validatePassword(password) : undefined;
  const mismatch = touched && confirm !== password ? 'The two passwords do not match.' : undefined;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (validatePassword(password) || confirm !== password) return;
    if ((await update.run(password)).ok) {
      setDone(true);
      setTimeout(() => navigate('/', { replace: true }), 1500);
    }
  }

  if (status === 'loading') return <AuthLayout title="Reset your password" subtitle="Checking your link…"><p role="status" className="text-sm text-muted-foreground">One moment…</p></AuthLayout>;

  if (status === 'signedOut') {
    return (
      <AuthLayout title="Reset link expired" subtitle="This password reset link is invalid, already used, or has expired.">
        <Alert variant="info"><LinkIcon /><span>Request a new link and open it within an hour.</span></Alert>
        <Button asChild className="mt-5 w-full"><Link to="/forgot-password">Send a new link</Link></Button>
      </AuthLayout>
    );
  }

  if (done) {
    return (
      <AuthLayout title="Password updated" subtitle="You're all set.">
        <Alert variant="success"><CheckCircle2 /><span>Your new password is saved. Taking you to your dashboard…</span></Alert>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Choose a new password" subtitle="Use at least 8 characters with a letter and a number.">
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {update.error ? <Alert variant="destructive">{update.error}</Alert> : null}
        <TextField id="new-password" label="New password" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} error={passwordError} />
        <TextField id="confirm-password" label="Confirm new password" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} error={mismatch} />
        <Button type="submit" className="w-full" disabled={update.pending || !password || !confirm}>{update.pending ? 'Saving…' : 'Save new password'}</Button>
      </form>
    </AuthLayout>
  );
}
