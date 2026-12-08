import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MESES, pad } from './calc';
import { mesAtual } from './data';

// Mês selecionado guardado na URL (?mes=2026-10), compartilhado entre as telas
export function useMes() {
  const [sp, setSp] = useSearchParams();
  const fromUrl = sp.get('mes');
  const [mes, set] = useState(() => (/^\d{4}-\d{2}$/.test(fromUrl || '') ? fromUrl : localStorage.getItem('descarte-mes') || mesAtual()));
  useEffect(() => { localStorage.setItem('descarte-mes', mes); }, [mes]);
  const setMes = (m) => { set(m); const n = new URLSearchParams(sp); n.set('mes', m); setSp(n, { replace: true }); };
  return [mes, setMes];
}

export function MesPicker({ value, onChange }) {
  const [y, m] = value.split('-').map(Number);
  const shift = (d) => { const dt = new Date(y, m - 1 + d, 1); onChange(`${dt.getFullYear()}-${pad(dt.getMonth() + 1)}`); };
  return (
    <div className="mespicker no-print">
      <button onClick={() => shift(-1)} aria-label="Mês anterior">‹</button>
      <label>
        <span>{MESES[m - 1]} {y}</span>
        <input type="month" value={value} onChange={(e) => e.target.value && onChange(e.target.value)} />
      </label>
      <button onClick={() => shift(1)} aria-label="Próximo mês">›</button>
    </div>
  );
}

export function Toast({ msg, kind = 'ok', onDone }) {
  useEffect(() => { if (msg) { const t = setTimeout(onDone, 4500); return () => clearTimeout(t); } }, [msg]);
  if (!msg) return null;
  return <div className={'toast ' + kind}>{msg}</div>;
}

export const Loading = () => <div className="center pad"><div className="spinner" /></div>;
export const Erro = ({ e }) => <div className="alert bad">Erro ao carregar: {e?.message || String(e)}</div>;

// Botão de confirmação em dois toques (sem confirm() nativo)
export function ConfirmButton({ onConfirm, children, confirmText = 'Toque de novo para confirmar', className = 'btn danger', disabled, ...rest }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (armed) { const t = setTimeout(() => setArmed(false), 4000); return () => clearTimeout(t); } }, [armed]);
  return (
    <button type="button" className={className + (armed ? ' armed' : '')} disabled={disabled} {...rest}
      onClick={() => { if (armed) { setArmed(false); onConfirm(); } else setArmed(true); }}>
      {armed ? confirmText : children}
    </button>
  );
}
