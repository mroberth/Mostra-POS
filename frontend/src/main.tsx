import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/jetbrains-mono';
import './index.css';
import { App } from './App';
import { ToastProvider } from './shared/components';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('No se encontró el nodo raíz #root en index.html.');
}

createRoot(rootElement).render(
  <StrictMode>
    <ToastProvider>
      <App />
    </ToastProvider>
  </StrictMode>,
);
