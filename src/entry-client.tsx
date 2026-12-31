import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import '@fontsource-variable/geist/wght.css';
import '@fontsource-variable/geist-mono/wght.css';
import '@fontsource/cormorant-garamond/400.css';
import '@fontsource/cormorant-garamond/400-italic.css';
import '@fontsource/cormorant-garamond/500.css';
import './styles/index.css';
import { tidyPath } from './app/address';
import { AppRoutes } from './app/App';
import { matchRouteDef, preloadPathname } from './app/routes';
import { noteOpening, openedOn } from './lib/scroll-memory';

const container = document.getElementById('root')!;
const app = (
  <StrictMode>
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  </StrictMode>
);

// Load the current route's chunk before hydrating so the first client render
// matches the prerendered HTML exactly (no Suspense fallback, no flash). If the visitor has
// pressed Back meanwhile, the page they went back to is loaded and drawn afresh instead.
function start(path = window.location.pathname) {
  void preloadPathname(path).finally(() => {
    if (window.location.pathname !== path) start();
    else if (container.hasChildNodes() && path === openedOn()?.path) hydrateRoot(container, app);
    else createRoot(container).render(app);
  });
}

// An address typed another way opens the same page: "/work/index.html" and "//work" are
// corrected in place, and "/Work", which the server cannot find, is asked for as "/work".
const { pathname, search, hash } = window.location;
const tidy = tidyPath(pathname);
const lower = tidy.toLowerCase();
if (lower !== tidy && matchRouteDef(lower).path !== '*') {
  window.location.replace(`${lower}${search}${hash}`);
} else {
  if (tidy !== pathname) window.history.replaceState(window.history.state, '', `${tidy}${search}${hash}`);
  noteOpening();
  start();
}
