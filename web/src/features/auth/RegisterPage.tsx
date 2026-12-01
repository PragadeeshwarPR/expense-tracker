import { MailCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useAuth, useAuthAction } from '@/lib/auth';

import { AuthLayout } from './AuthLayout';
import { GoogleIcon, TextField } from './forms';

export function validatePassword(p: string): string | undefined {
  if (p.length < 8) return 'Use at least 8 characters.';
  if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) return 'Include at least one letter and one number.';
  return undefined;
}

export function RegisterPage() {
  const { client } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [touched, setTouched] = useState(false);
  const [confirmEmail, setConfirmEmail] = useState<string | null>(null);
  const signUp = useAuthAction((n: string, e: string, p: string) => client.signUp(n, e, p));
  const google = useAuthAction(() => client.signInWithGoogle());
  const passwordError = touched ? validatePassword(password) : undefined;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (validatePassword(password)) return;
    const result = await signUp.run(name.trim(), email.trim(), password);
    if (!result.ok) return;
    // Supabase emails a confirmation link first (unless the project turned that off).
    if (result.value.needsConfirmation) setConfirmEmail(email.trim());
    else navigate('/', { replace: true });
  }

  if (confirmEmail) {
    return (
      <AuthLayout title="Check your email" subtitle="One more step to finish creating your account.">
        <Alert variant="success">
          <MailCheck />
          <div>
            <p className="font-medium">Confirm your email address</p>
            <p className="mt-1">We sent a confirmation link to {confirmEmail}. Open it to activate your account, then sign in. Check spam if you don&apos;t see it within a minute.</p>
          </div>
        </Alert>
        <p className="mt-6 text-center text-sm"><Link to="/login" className="font-medium underline-offset-4 hover:underline">Go to sign in</Link></p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Create your account" subtitle="Start tracking your money in minutes.">
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {signUp.error || google.error ? <Alert variant="destructive">{signUp.error ?? google.error}</Alert> : null}
        <TextField id="name" label="Name" autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Asha Rao" />
        <TextField id="email" label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
        <TextField id="password" label="Password" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} error={passwordError} hint="At least 8 characters with a letter and a number." />
        <Button type="submit" className="w-full" disabled={signUp.pending || !name || !email || !password || !client.configured}>
          {signUp.pending ? 'Creating account…' : 'Create account'}
        </Button>
      </form>
      <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground"><span className="h-px flex-1 bg-border" />or<span className="h-px flex-1 bg-border" /></div>
      <Button variant="outline" className="w-full" disabled={google.pending || !client.configured} onClick={() => void google.run()}>
        <GoogleIcon /> Continue with Google
      </Button>
      <p className="mt-6 text-center text-sm text-muted-foreground">
        Already have an account? <Link to="/login" className="font-medium text-foreground underline-offset-4 hover:underline">Sign in</Link>
      </p>
    </AuthLayout>
  );
}
