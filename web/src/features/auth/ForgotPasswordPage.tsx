import { MailCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useAuth, useAuthAction } from '@/lib/auth';

import { AuthLayout } from './AuthLayout';
import { TextField } from './forms';

export function ForgotPasswordPage() {
  const { client } = useAuth();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const reset = useAuthAction((e: string) => client.sendPasswordReset(e));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if ((await reset.run(email.trim())).ok) setSent(true);
  }

  return (
    <AuthLayout title="Reset your password" subtitle="We'll email you a link to choose a new one.">
      {sent ? (
        <Alert variant="success">
          <MailCheck />
          <div>
            <p className="font-medium">Check your inbox</p>
            <p className="mt-1">If an account exists for {email}, a reset link is on its way. It may take a minute — check spam too.</p>
          </div>
        </Alert>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          {reset.error ? <Alert variant="destructive">{reset.error}</Alert> : null}
          <TextField id="email" label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          <Button type="submit" className="w-full" disabled={reset.pending || !email || !client.configured}>{reset.pending ? 'Sending…' : 'Send reset link'}</Button>
        </form>
      )}
      <p className="mt-6 text-center text-sm"><Link to="/login" className="font-medium underline-offset-4 hover:underline">← Back to sign in</Link></p>
    </AuthLayout>
  );
}
