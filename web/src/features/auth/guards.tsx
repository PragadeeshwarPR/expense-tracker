import { Navigate, Outlet, useLocation } from 'react-router';

import { LogoMark } from '@/components/layout/Logo';
import { useAuth } from '@/lib/auth';

function Splash() {
  return (
    <div className="flex min-h-dvh items-center justify-center" role="status" aria-label="Loading">
      <LogoMark className="size-12 animate-pulse" />
    </div>
  );
}

/** Everything under this route needs a signed-in user. */
export function RequireAuth() {
  const { status } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <Splash />;
  if (status === 'signedOut') return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <Outlet />;
}

/** Login / register pages bounce signed-in users to the app. */
export function PublicOnly() {
  const { status } = useAuth();
  if (status === 'loading') return <Splash />;
  if (status === 'signedIn') return <Navigate to="/" replace />;
  return <Outlet />;
}
