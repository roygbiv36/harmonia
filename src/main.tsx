/**
 * Entry point: mounts the app with the real services. Imports the single stylesheet. The service
 * worker is registered by AppProvider once storage has loaded (registerServiceWorker in src/app/pwa.ts),
 * so it is not registered a second time here.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppProvider, createDefaultServices } from './app';
import { App } from './ui/App';
import './styles/app.css';
import { bootstrapPersonal } from './ui/calibrate/personalService';

const container = document.getElementById('root');
if (!container) throw new Error('Harmonia: #root element missing from index.html');

// Created once so the provider receives a stable value (no sound, no permissions: see services.ts).
const services = createDefaultServices();
// ADR 0019: load the learner's personal chord model and own-guitar voice, if this device has them (no-op otherwise).
void bootstrapPersonal();

createRoot(container).render(
  <StrictMode>
    <AppProvider services={services}>
      <App />
    </AppProvider>
  </StrictMode>,
);
