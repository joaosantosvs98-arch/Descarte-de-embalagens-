import { useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { errMsg } from '../data';
import { useAuth } from '../auth';
import { ConfirmButton, Loading, Toast } from '../ui';

const PERMS = [
  ['reprocesso', 'Pode lançar reprocesso'],
  ['pode_lancar', 'Pode lançar descarte'],
  ['pode_pso', 'Pode lançar PSO'],
  ['pode_cadastros', 'Pode editar cadastros'],
];

function ultimoAcesso(c) {
  if (!c.ultimo_acesso) return 'nunca acessou';
  return new Date(c.ultimo_acesso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

function Acessos({ setToast }) {
  const { user } = useAuth();
  const [contas, setContas] = useState(null);
  const [filtro, setFiltro] = useState('');
  const carregar = () => supabase.rpc('descarte_contas').then(({ data, error }) => { if (error) setToast({ m: errMsg(error), k: 'bad' }); else setContas(data); });
  useEffect(() => { carregar(); /* eslint-disable-next-line */ }, []);
  const nAdmins = (contas || []).filter((c) => c.admin && c.ativo !== false).length;

  const alternar = async (c, campo) => {
    const { error } = await supabase.from('descarte_acesso').upsert({ user_id: c.id, email: c.email, [campo]: !c[campo], updated_at: new Date().toISOString() });
    if (error) return setToast({ m: errMsg(error), k: 'bad' });
    const rotulo = PERMS.find(([k]) => k === campo)?.[1] || campo;
    setToast({ m: `${c.email}: ${!c[campo] ? rotulo.toLowerCase() : 'permissão removida'}` });
    carregar();
  };

  const desativar = async (c) => {
    const { error } = await supabase.rpc('descarte_desativar_usuario', { p_user_id: c.id, p_ativo: !(c.ativo !== false) });
    if (error) {
      const m = /does not exist|function public/i.test(error.message || '')
        ? 'Para desativar usuários, aplique o arquivo supabase/usuarios.sql no painel do Supabase e recarregue.'
        : errMsg(error);
      return setToast({ m, k: 'bad' });
    }
    setToast({ m: c.ativo !== false ? `${c.email} desativado.` : `${c.email} reativado.` });
    carregar();
  };

  const lista = (contas || []).filter((c) => !filtro || (c.email + ' ' + (c.nome || '')).toLowerCase().includes(filtro.toLowerCase()));
  return (
    <div className="card">
      <h3>Contas deste app <small className="muted">({(contas || []).length})</small></h3>
      <p className="tiny muted">Quem já entrou neste app. Conta nova aparece aqui depois do primeiro acesso. <b>Leitura</b> (sem nenhuma permissão abaixo) só olha as telas e não muda nada. Desativar bloqueia o acesso da conta; a exclusão definitiva da conta é feita no painel do Supabase.</p>
      <input placeholder="Buscar por nome ou e-mail" value={filtro} onChange={(e) => setFiltro(e.target.value)} style={{ margin: '8px 0' }} />
      {!contas ? <Loading /> : lista.map((c) => {
        const ativo = c.ativo !== false;
        const eu = user?.id === c.id;
        const ultimoAdmin = c.admin && nAdmins <= 1;
        return (
          <div key={c.id} className={'rank' + (ativo ? '' : ' off')} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span><b>{c.nome || c.email}</b><br /><small className="muted">{c.email}{c.admin ? ' · admin' : ''}{!ativo ? ' · desativado' : ''}</small></span>
              <span className="tiny muted">Último acesso: {ultimoAcesso(c)}</span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {PERMS.map(([k, rotulo]) => (
                <button key={k} className={'btn sm ' + (c[k] ? 'primary' : '')} disabled={!ativo || c.admin} title={c.admin ? 'Admin já pode tudo' : rotulo} onClick={() => alternar(c, k)}>
                  {c[k] ? '✔ ' : ''}{rotulo.replace('Pode ', '')}
                </button>
              ))}
              {!eu && !ultimoAdmin && (
                <ConfirmButton className="btn sm danger" onConfirm={() => desativar(c)} confirmText={ativo ? 'Desativar?' : 'Reativar?'}>
                  {ativo ? 'Desativar' : 'Reativar'}
                </ConfirmButton>
              )}
              {eu && <span className="tiny muted">Sua conta — não dá para desativar a si mesmo.</span>}
              {ultimoAdmin && !eu && <span className="tiny muted">Último admin — não dá para desativar.</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function Usuarios() {
  const [toast, setToast] = useState(null);
  return (
    <div className="page narrow">
      <h2>Usuários</h2>
      <Acessos setToast={setToast} />
      <Toast msg={toast?.m} kind={toast?.k} onDone={() => setToast(null)} />
    </div>
  );
}
