import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// Tipografías de Google Fonts servidas en local (subconjunto latino: cubre á, ñ, ¿, ¡, «»).
// Titulares y marcadores · crónica y citas · interfaz · cifras y reloj
import '@fontsource/big-shoulders-display/latin-700';
import '@fontsource/big-shoulders-display/latin-800';
import '@fontsource/big-shoulders-display/latin-900';
import '@fontsource/newsreader/latin-400.css';
import '@fontsource/newsreader/latin-400-italic.css';
import '@fontsource/newsreader/latin-600.css';
import '@fontsource/archivo/latin-400.css';
import '@fontsource/archivo/latin-500.css';
import '@fontsource/archivo/latin-600.css';
import '@fontsource/archivo/latin-700.css';
import '@fontsource/jetbrains-mono/latin-500.css';
import './styles.css';
import './scoreboard.css';
import App from './App';
import { applyPrefs } from './ui/prefs';
import { ErrorBoundary } from './ui/ErrorBoundary';

applyPrefs();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
