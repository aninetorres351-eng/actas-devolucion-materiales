import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if ('serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (registration) {
        void registration.update();
      }
    },
    onRegisterError() {
      // Silently ignore SW registration errors inside restricted preview sandboxes
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);
