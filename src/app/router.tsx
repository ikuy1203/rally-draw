import { Navigate, Route, Routes, useLocation } from 'react-router';
import { MatchPage } from '@/features/match';
import { SetupPage } from '@/features/setup';
import { AppShell } from './AppShell';

interface RedirectRouteProps {
  readonly to: string;
}

function RedirectRoute({ to }: RedirectRouteProps) {
  const location = useLocation();
  const locationState: unknown = location.state;

  // Defer to AppShell so ?share= URLs preserve location.state under React StrictMode.
  if (new URLSearchParams(location.search).has('share')) {
    return null;
  }

  return (
    <Navigate
      replace
      to={{ pathname: to, search: location.search }}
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
        <Route path="players" element={<RedirectRoute to="/match" />} />
        <Route path="history" element={<RedirectRoute to="/match" />} />
        <Route path="settings" element={<RedirectRoute to="/" />} />
        <Route path="*" element={<RedirectRoute to="/" />} />
      </Route>
    </Routes>
  );
}
