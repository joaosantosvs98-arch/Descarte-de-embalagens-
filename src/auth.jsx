import { createContext, useContext, useEffect, useState } from 'react';
import { supabase } from './supabase';

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(undefined);
  const [profile, setProfile] = useState(null);
  const [recovery, setRecovery] = useState(false);
  const [acesso, setAcesso] = useState(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((ev, s) => {
      if (ev === 'PASSWORD_RECOVERY') setRecovery(true);
      setSession(s);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session?.user) { setProfile(null); setAcesso(null); return; }
    supabase.from('profiles').select('id,email,full_name,role').eq('id', session.user.id).maybeSingle()
      .then(({ data }) => setProfile(data || { role: 'user', email: session.user.email }));
    // Se as colunas de permissões ainda não existirem no banco (migração
    // supabase/usuarios.sql não aplicada), o select falha e cai no padrão:
    // sem permissões extras, conta ativa.
    supabase.rpc('descarte_registrar').then(() => supabase.from('descarte_acesso').select('reprocesso,ativo,pode_lancar,pode_pso,pode_cadastros').eq('user_id', session.user.id).maybeSingle()).then(({ data }) => setAcesso(data || { reprocesso: false, ativo: true, pode_lancar: false, pode_pso: false, pode_cadastros: false }));
  }, [session?.user?.id]);

  const isAdmin = profile?.role === 'admin';
  const value = {
    session, user: session?.user, profile, isAdmin,
    acesso, contaAtiva: acesso?.ativo !== false,
    podeLancar: isAdmin || !!acesso?.pode_lancar,
    podePso: isAdmin || !!acesso?.pode_pso,
    podeCadastros: isAdmin || !!acesso?.pode_cadastros,
    soReprocesso: profile?.role !== 'admin' && !!acesso?.reprocesso, carregandoAcesso: !!session && (!profile || !acesso),
    recovery, clearRecovery: () => setRecovery(false),
    signOut: () => supabase.auth.signOut(),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
