import { createRoot } from 'react-dom/client';
import './fonts.css';
import './styles.css';
import App from './App';
import { AuthProvider, ToastProvider } from './state';
import { I18nProvider } from './i18n';

createRoot(document.getElementById('root')).render(
  <I18nProvider>
    <ToastProvider>
      <AuthProvider>
        <App />
      </AuthProvider>
    </ToastProvider>
  </I18nProvider>
);
