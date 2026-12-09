import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { PrintReport } from './pages/PrintReport';
import './styles.css';

// #/print/<run id> is the printable sign-off report on its own (also what the PDF is made from).
const printRun = /^#\/print\/([^/?#]+)/.exec(window.location.hash)?.[1];

createRoot(document.getElementById('root')!).render(
  <StrictMode>{printRun ? <PrintReport runId={decodeURIComponent(printRun)} /> : <App />}</StrictMode>,
);
