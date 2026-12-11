import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import App from '@/App';
import { normalizeAppBasePath } from '@/shared/lib/basePath';
import { ErrorBoundary } from '@/shared/ui/ErrorBoundary';

import './index.css';

const rootElement = document.getElementById('root');
const routerBasename = normalizeAppBasePath() || undefined;

if (rootElement) {
  createRoot(rootElement).render(
    <StrictMode>
      <ErrorBoundary>
        <BrowserRouter basename={routerBasename}>
          <App />
        </BrowserRouter>
      </ErrorBoundary>
    </StrictMode>,
  );
}
