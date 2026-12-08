import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth';
import Login, { NovaSenha } from './pages/Login';
import Painel from './pages/Painel';
import Lancar from './pages/Lancar';
import Pso from './pages/Pso';
import Cadastros from './pages/Cadastros';
import Historico from './pages/Historico';
import Analise from './pages/Analise';
import Reprocesso from './pages/Reprocesso';
import Usuarios from './pages/Usuarios';

const I = {
  painel: <path d="M4 19V10M10 19V5M16 19v-7M22 19H2" />,
  analise: <path d="M3 3v18h18M7 15l4-4 3 3 6-6" />,
  lancar: <path d="M12 5v14M5 12h14" />,
  pso: <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />,
  hist: <path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2" />,
  users: <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" />,
  rep: <path d="M9 3h6v4H9zM5 5h4M15 5h4v16H5V5M8 12h8M8 16h5" />,
  cad: <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-2.7-1.1l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.6 1.6 0 0 0 3.6 15H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.1-2.7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.6 1.6 0 0 0 9.7 4.6V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.7 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.1 2.7H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1.3z" />,
};
const Ico = ({ d }) => <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{d}</svg>;

export default function App() {
  const { session, profile, isAdmin, signOut, recovery, soReprocesso, carregandoAcesso, acesso, contaAtiva, podeLancar } = useAuth();
  if (session === undefined) return <div className="center"><div className="spinner" /></div>;
  if (!session) return <Login />;
  if (recovery) return <NovaSenha />;
  if (carregandoAcesso) return <div className="center"><div className="spinner" /></div>;
  if (!contaAtiva) return (
    <div className="login"><div className="card loginbox">
      <h1>Conta desativada</h1>
      <p className="muted">Sua conta foi desativada por um administrador e não pode mais entrar neste aplicativo. Fale com o administrador para reativar.</p>
      <button className="btn primary big" onClick={signOut}>Sair</button>
    </div></div>
  );
  const tabs = [
    ['/', 'Painel', I.painel],
    ['/analise', 'Análise', I.analise],
    ...((isAdmin || podeLancar) ? [['/lancar', 'Lançar', I.lancar]] : []),
    ...(isAdmin || soReprocesso ? [['/reprocesso', 'Reprocesso', I.rep]] : []),
    ['/pso', 'PSO', I.pso],
    ['/historico', 'Histórico', I.hist],
    ['/cadastros', 'Cadastros', I.cad],
    ...(isAdmin ? [['/usuarios', 'Usuários', I.users]] : []),
  ];
  return (
    <div className="app">
      <header className="top no-print">
        <div className="brand"><img src="/icon.svg" alt="" /><div><b>Descarte de Embalagens</b><small>Mercúrio Alimentos · PCP</small></div></div>
        <div className="who">
          <span className={'role ' + (isAdmin ? 'adm' : '')}>{isAdmin ? 'Admin' : soReprocesso ? 'Reprocesso' : 'Leitura'}</span>
          <button className="link" onClick={signOut} title={profile?.email}>Sair</button>
        </div>
      </header>
      <nav className="tabs no-print">
        {tabs.map(([to, label, ic]) => (
          <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => (isActive ? 'on' : '')}><Ico d={ic} /><span>{label}</span></NavLink>
        ))}
      </nav>
      <main>
        <Routes>
          <Route path="/" element={<Painel />} />
          <Route path="/analise" element={<Analise />} />
          <Route path="/lancar" element={(isAdmin || podeLancar) ? <Lancar /> : <Navigate to="/" />} />
 <Route path="/usuarios" element={isAdmin ? <Usuarios /> : <Navigate to="/" />} />
          <Route path="/reprocesso" element={isAdmin || soReprocesso ? <Reprocesso /> : <Navigate to="/" />} />
          <Route path="/pso" element={<Pso />} />
          <Route path="/historico" element={<Historico />} />
          <Route path="/cadastros" element={<Cadastros />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </main>
    </div>
  );
}
