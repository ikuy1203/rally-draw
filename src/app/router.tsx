import { Navigate, Route, Routes, useLocation } from 'react-router';
import { MatchPage } from '@/features/match';
import { SetupPage } from '@/features/setup';
import { hasShareInLocation } from '@/shared/lib/shareUrl';
import { AppShell } from './AppShell';

interface RedirectRouteProps {
  readonly to: string;
}

function RedirectRoute({ to }: RedirectRouteProps) {
  const location = useLocation();
  const locationState: unknown = location.state;

  // Defer to AppShell so #share= URLs preserve location.state under React StrictMode.
  if (hasShareInLocation(location)) {
    return null;
  }

  return (
    <Navigate
      replace
      to={{ pathname: to, search: location.search, hash: location.hash }}
      state={locationState}
    />
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<AppShell />}>
        <Route index element={<SetupPage />} />
        <Route path="match" element={<MatchPage />} />
        <Route path="*" element={<RedirectRoute to="/" />} />
      </Route>
    </Routes>
  );
}
