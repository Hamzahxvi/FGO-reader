import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/liquid-glass-tokens.css';
import './index.css';
import './lib/refraction.js';
import { initRefractionObserver } from './lib/refractionSync';
import App from './App';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

initRefractionObserver();
