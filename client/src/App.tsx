import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { DashboardPage } from './pages/DashboardPage';
import { SuperAdminLoginPage } from './pages/SuperAdminLoginPage';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/super-admin/login" element={<SuperAdminLoginPage />} />
        <Route path="/" element={<Layout />}>
          <Route index element={<DashboardPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

export default App;
