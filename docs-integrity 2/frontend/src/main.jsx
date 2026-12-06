import { createRoot } from 'react-dom/client';
import './fonts.css';
import './styles.css';
import App from './App';
import { AuthProvider, ToastProvider } from './state';

createRoot(document.getElementById('root')).render(
  <ToastProvider>
    <AuthProvider>
      <App />
    </AuthProvider>
  </ToastProvider>
);
