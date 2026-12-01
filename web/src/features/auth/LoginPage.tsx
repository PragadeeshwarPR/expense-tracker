import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useAuth, useAuthAction } from '@/lib/auth';

import { AuthLayout } from './AuthLayout';
import { GoogleIcon, TextField } from './forms';

export function LoginPage() {
  const { client } = useAuth();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const signIn = useAuthAction((e: string, p: string) => client.signIn(e, p));
  const google = useAuthAction(() => client.signInWithGoogle());

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if ((await signIn.run(email.trim(), password)).ok) navigate(from, { replace: true });
  }

  return (
    <AuthLayout title="Welcome back" subtitle="Sign in to see where your money goes.">
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {signIn.error || google.error ? <Alert variant="destructive">{signIn.error ?? google.error}</Alert> : null}
        <TextField id="email" label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
        <TextField
          id="password"
          label="Password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          right={<Link to="/forgot-password" className="text-xs font-medium underline-offset-4 hover:underline">Forgot password?</Link>}
        />
        <Button type="submit" className="w-full" disabled={signIn.pending || !email || !password || !client.configured}>
          {signIn.pending ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
      <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground"><span className="h-px flex-1 bg-border" />or<span className="h-px flex-1 bg-border" /></div>
      <Button variant="outline" className="w-full" disabled={google.pending || !client.configured} onClick={async () => { if ((await google.run()).ok) navigate(from, { replace: true }); }}>
        <GoogleIcon /> Continue with Google
      </Button>
      <p className="mt-6 text-center text-sm text-muted-foreground">
        New here? <Link to="/register" className="font-medium text-foreground underline-offset-4 hover:underline">Create an account</Link>
      </p>
    </AuthLayout>
  );
}
