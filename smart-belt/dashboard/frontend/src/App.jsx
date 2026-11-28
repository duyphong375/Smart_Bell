import { Navigate, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext';
import { TooltipProvider } from './components/ui/tooltip';
import { Toaster } from './components/ui/sonner';
import { RealtimeProvider } from './context/RealtimeContext';
import { AlertProvider } from './context/AlertContext';
import Layout from './components/Layout';
import DashboardPage from './pages/DashboardPage';
import AlertsPage from './pages/AlertsPage';

export default function App() {
  return (
    <ThemeProvider>
      <TooltipProvider delayDuration={250}>
        <RealtimeProvider>
          <AlertProvider>
            <Routes>
              <Route element={<Layout />}>
                <Route index element={<DashboardPage />} />
                <Route path="alerts" element={<AlertsPage />} />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            <Toaster />
          </AlertProvider>
        </RealtimeProvider>
      </TooltipProvider>
    </ThemeProvider>
  );
}
