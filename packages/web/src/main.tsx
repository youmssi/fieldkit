import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './app.tsx';
// The fonts a brand may choose, bundled so the page needs no outside host; a browser downloads
// only the one the brand uses.
import '@fontsource-variable/inter/wght.css';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource-variable/source-serif-4/wght.css';
import './styles.css';

// Only form owners open their account: the people who answer never download it.
const Account = lazy(() => import('./account.tsx').then((module) => ({ default: module.Account })));

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      {window.location.pathname.startsWith('/account') ? (
        <Suspense fallback={null}>
          <Account />
        </Suspense>
      ) : (
        <App />
      )}
    </StrictMode>,
  );
}
