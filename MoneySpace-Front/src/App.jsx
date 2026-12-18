// ========================================
// 🎯 APP PRINCIPAL
// ========================================
// Estrutura mínima: contextos globais + rotas (login público e a tela de
// boas-vindas protegida). Base para crescer o app a partir daqui.

import { lazy, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import { Toast } from '@heroui/react';
import TravaFaceId from './components/TravaFaceId';

// Provedores de contexto
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { PrivacidadeProvider } from './context/PrivacidadeContext';

// Login e layout entram no carregamento inicial
import Login from './pages/Login/Login';
import AppLayout from './components/Layout/AppLayout';

// Demais telas: cada uma vira um arquivo à parte, baixado só quando a rota é aberta
// (o Suspense que mostra o "carregando" fica no AppLayout, em volta do Outlet)
const Conta = lazy(() => import('./pages/Conta/Conta'));
const Faturas = lazy(() => import('./pages/Faturas/Faturas'));
const Relatorios = lazy(() => import('./pages/Relatorios/Relatorios'));
const EmBreve = lazy(() => import('./pages/EmBreve/EmBreve'));
const Usuarios = lazy(() => import('./pages/Usuarios/Usuarios'));
const Cartoes = lazy(() => import('./pages/Cartoes/Cartoes'));
const Familias = lazy(() => import('./pages/Familias/Familias'));
const Cadastros = lazy(() => import('./pages/Cadastros/Cadastros'));
const Categorias = lazy(() => import('./pages/Categorias/Categorias'));
const Dashboard = lazy(() => import('./pages/Dashboard/Dashboard'));

function App() {
  return (
    <AuthProvider>
      <ThemeProvider>
        <PrivacidadeProvider>
        <BrowserRouter>
          {/* Toast do HeroUI: toast.success('...'), toast.danger('...').
              Aparece no topo, logo abaixo do cabeçalho (3,5rem + área do notch do iPhone + folga), para não ficar atrás da barra de baixo. */}
          <Toast.Provider placement="top" className="top-[calc(env(safe-area-inset-top)+4rem)]" />
          <AppRoutes />
        </BrowserRouter>
        </PrivacidadeProvider>
      </ThemeProvider>
    </AuthProvider>
  );
}

// Toque na notificação com o app já aberto: o service worker pede para abrir a tela (ex.: /faturas?lancar=1).
// Navega por dentro do app (sem recarregar). Só aceita caminhos do próprio app.
function OuvirServiceWorker() {
  const navigate = useNavigate();
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return undefined;
    const aoReceber = (evento) => {
      const { tipo, url } = evento.data ?? {};
      if (tipo === 'abrir' && typeof url === 'string' && url.startsWith('/') && !url.startsWith('//')) navigate(url);
    };
    navigator.serviceWorker.addEventListener('message', aoReceber);
    return () => navigator.serviceWorker.removeEventListener('message', aoReceber);
  }, [navigate]);
  return null;
}

// ========================================
// ROTAS (login público + welcome protegida)
// ========================================
function AppRoutes() {
  const { isAuthenticated: autenticado, loading } = useAuth();
  // VITE_MODO_DEMO=true libera as telas sem backend (só para ver o front com mock).
  const isAuthenticated = autenticado || import.meta.env.VITE_MODO_DEMO === 'true';

  // Aguarda carregar os dados de autenticação (evita "piscar" o login).
  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <p>Carregando...</p>
      </div>
    );
  }

  return (
    <>
    <OuvirServiceWorker />
    {/* Face ID ao abrir o app (só no aparelho que ativou). Cobre a tela inteira até o servidor confirmar. */}
    {autenticado && <TravaFaceId />}
    <Routes>
      {/* Login - público */}
      <Route
        path="/login"
        element={isAuthenticated ? <Navigate to="/" /> : <Login />}
      />

      {/* Minha conta - protegida */}
      {isAuthenticated ? (
        <Route element={<AppLayout />}>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/faturas" element={<Faturas />} />
          <Route path="/relatorios" element={<Relatorios />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/cadastros" element={<Cadastros />} />
          <Route path="/cadastros/usuarios" element={<Usuarios />} />
          <Route path="/cadastros/cartoes" element={<Cartoes />} />
          <Route path="/cadastros/familias" element={<Familias />} />
          <Route path="/cadastros/contas" element={<EmBreve titulo="Contas" />} />
          <Route path="/cadastros/categorias" element={<Categorias />} />
          <Route path="/perfil" element={<Conta />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Route>
      ) : (
        <Route path="*" element={<Navigate to="/login" />} />
      )}
    </Routes>
    </>
  );
}

export default App;
