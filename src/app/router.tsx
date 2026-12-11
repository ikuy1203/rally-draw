import { Navigate, Route, Routes, useLocation } from 'react-router';
import { HistoryPage } from '@/features/history';
import { MatchPage } from '@/features/match';
import { PlayersPage } from '@/features/players';
import { SetupPage } from '@/features/setup';
import { AppShell } from './AppShell';

function RedirectToSettings() {
  const location = useLocation();
  const locationState: unknown = location.state;

  // Defer to AppShell so ?share= URLs land on /settings with location.state
  // preserved under React StrictMode.
  if (new URLSearchParams(location.search).has('share')) {
    return null;
  }

  return (
    <Navigate
      replace
      to={{ pathname: '/settings', search: location.search }}
      state={locationState}
    />
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<AppShell />}>
        <Route index element={<RedirectToSettings />} />
        <Route path="match" element={<MatchPage />} />
        <Route path="players" element={<PlayersPage />} />
        <Route path="history" element={<HistoryPage />} />
        <Route path="settings" element={<SetupPage />} />
        <Route path="*" element={<RedirectToSettings />} />
      </Route>
    </Routes>
  );
}
