import { useState } from 'react';
import { supabase } from '../supabase';
import { useAuth } from '../auth';

const traduz = (m = '') => {
  if (/Invalid login credentials/i.test(m)) return 'E-mail ou senha incorretos.';
  if (/already registered|already been registered/i.test(m)) return 'Este e-mail já tem conta. Use "Entrar" (é a mesma senha do ScalaMeat, se você já usa).';
  if (/Password should be at least/i.test(m)) return 'A senha precisa ter pelo menos 6 caracteres.';
  if (/Email not confirmed/i.test(m)) return 'Confirme seu e-mail antes de entrar.';
  if (/rate limit/i.test(m)) return 'Muitas tentativas. Aguarde alguns minutos.';
  if (/valid email|invalid format/i.test(m)) return 'E-mail inválido.';
  return m;
};

export default function Login() {
  const [modo, setModo] = useState('entrar');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [nome, setNome] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault(); setMsg(null); setBusy(true);
    try {
      if (modo === 'entrar') {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: senha });
        if (error) throw error;
      } else if (modo === 'cadastrar') {
        const { data, error } = await supabase.auth.signUp({ email: email.trim(), password: senha, options: { data: { full_name: nome, app: 'descarte' }, emailRedirectTo: window.location.origin } });
        if (error) throw error;
        if (!data.session) setMsg({ ok: true, t: 'Conta criada. Confira seu e-mail para confirmar e depois entre.' });
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin });
        if (error) throw error;
        setMsg({ ok: true, t: 'Enviamos um link para redefinir a senha. Abra o e-mail neste aparelho.' });
      }
    } catch (err) { setMsg({ ok: false, t: traduz(err.message) }); }
    setBusy(false);
  }

  return (
    <div className="login">
      <form className="card loginbox" onSubmit={submit}>
        <img src="/icon.svg" alt="" className="logo" />
        <h1>Descarte de Embalagens</h1>
        <p className="muted">Relatório de Descarte e PSO · Mercúrio Alimentos</p>
        {modo !== 'senha' && (
          <div className="seg">
            <button type="button" className={modo === 'entrar' ? 'on' : ''} onClick={() => setModo('entrar')}>Entrar</button>
            <button type="button" className={modo === 'cadastrar' ? 'on' : ''} onClick={() => setModo('cadastrar')}>Criar conta</button>
          </div>
        )}
        {modo === 'cadastrar' && <label>Nome<input value={nome} onChange={(e) => setNome(e.target.value)} autoComplete="name" /></label>}
        <label>E-mail<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" inputMode="email" autoCapitalize="none" /></label>
        {modo !== 'senha' && <label>Senha<input type="password" required minLength={6} value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete={modo === 'entrar' ? 'current-password' : 'new-password'} /></label>}
        {msg && <div className={'alert ' + (msg.ok ? 'good' : 'bad')}>{msg.t}</div>}
        <button className="btn primary big" disabled={busy}>{busy ? 'Aguarde…' : modo === 'entrar' ? 'Entrar' : modo === 'cadastrar' ? 'Criar conta' : 'Enviar link'}</button>
        {modo === 'entrar' && <button type="button" className="link" onClick={() => setModo('senha')}>Esqueci minha senha</button>}
        {modo === 'senha' && <button type="button" className="link" onClick={() => setModo('entrar')}>Voltar</button>}
        <p className="tiny muted">Quem não é administrador entra só para consultar.</p>
      </form>
    </div>
  );
}

export function NovaSenha() {
  const { clearRecovery } = useAuth();
  const [s, setS] = useState(''); const [msg, setMsg] = useState(null);
  async function go(e) {
    e.preventDefault();
    const { error } = await supabase.auth.updateUser({ password: s });
    if (error) setMsg(traduz(error.message)); else clearRecovery();
  }
  return (
    <div className="login"><form className="card loginbox" onSubmit={go}>
      <h1>Nova senha</h1>
      <label>Nova senha<input type="password" minLength={6} required value={s} onChange={(e) => setS(e.target.value)} autoComplete="new-password" /></label>
      {msg && <div className="alert bad">{msg}</div>}
      <button className="btn primary big">Salvar senha</button>
    </form></div>
  );
}
