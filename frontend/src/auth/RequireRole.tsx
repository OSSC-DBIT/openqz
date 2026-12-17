import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import type { Role } from '../api/types';
import { useOnline } from '../api/connection';
import { Spinner } from '../components/ui';
import { homeFor, useAuth } from './AuthProvider';

export function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { user, ready } = useAuth();
  const loc = useLocation();
  const online = useOnline();
  if (!ready) {
    return (
      <div className="grid min-h-dvh place-items-center p-6 text-center">
        <div>
          <Spinner />
          {!online && (
            <p role="status" className="mt-3 max-w-sm text-sm text-muted">
              No internet connection. Waiting for it to come back: you stay signed in, and a quiz carries on where it stopped.
            </p>
          )}
        </div>
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  if (user.must_change_password) return <Navigate to="/change-password" replace />;
  if (!roles.includes(user.role)) return <Navigate to={homeFor(user.role)} replace />;
  return <>{children}</>;
}
