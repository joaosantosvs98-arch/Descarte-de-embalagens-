// Supabase Edge Function: descarte-ia
// Recebe o contexto (JSON compacto montado no app) e devolve a análise do Gemini.
// Acesso: qualquer conta cadastrada no app (descarte_usuario_app) ou header x-teste igual ao segredo DESCARTE_IA_TESTE.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-teste',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const KEY = () => Deno.env.get('GEMINI_API_KEY') || '';
const GROQ = () => Deno.env.get('GROQ_API_KEY') || '';
const GROQ_MODELO = 'openai/gpt-oss-120b';

// Groq (reserva quando o Gemini trava). Limite grátis: 8 mil tokens/min, então o contexto vai enxuto.
async function groq(texto: string, jsonMode: boolean, maxTokens: number): Promise<{ texto?: string; erro?: string }> {
  if (!GROQ()) return { erro: 'groq: sem chave' };
  try {
    const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST', signal: AbortSignal.timeout(45000), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${GROQ()}` },
      body: JSON.stringify({ model: GROQ_MODELO, messages: [{ role: 'user', content: texto }], temperature: 0.3, max_tokens: maxTokens, reasoning_effort: 'low', ...(jsonMode ? { response_format: { type: 'json_object' } } : {}) }),
    });
    if (!r.ok) return { erro: `groq: ${r.status} ${(await r.text()).slice(0, 200)}` };
    const d = await r.json();
    return { texto: (d.choices?.[0]?.message?.content || '').trim() };
  } catch (e) { return { erro: `groq: ${e}` }; }
}
function enxugar(ctx: any) {
  const c = JSON.parse(JSON.stringify(ctx));
  if (Array.isArray(c.meses)) c.meses.forEach((m: any, i: number) => {
    if (i < c.meses.length - 1) { delete m.serie_diaria; if (Array.isArray(m.top_cortes)) m.top_cortes = m.top_cortes.slice(0, 5); delete m.tamanho_x_motivo; }
    else if (Array.isArray(m.top_cortes)) m.top_cortes = m.top_cortes.slice(0, 10);
  });
  return c;
}

async function permitido(req: Request) {
  const teste = Deno.env.get('DESCARTE_IA_TESTE');
  if (teste && req.headers.get('x-teste') === teste) return true;
  const auth = req.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return false;
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
  const { data: u } = await sb.auth.getUser();
  if (!u?.user) return false;
  const { data } = await sb.rpc('descarte_usuario_app');
  return !!data;
}

async function listarModelos() {
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': KEY() } });
  const d = await r.json();
  return (d.models || []).filter((m: any) => (m.supportedGenerationMethods || []).includes('generateContent')).map((m: any) => m.name.replace('models/', ''));
}

// Ordem de preferência: Pro mais novo (melhor raciocínio), depois Flash mais novo.
// Victor escolheu o Flash (gratuito). Pro só entra se DESCARTE_IA_MODELO for definido.
const PREF = ['gemini-pro-latest', 'gemini-3.1-pro-preview', 'gemini-3.8-flash', 'gemini-flash-latest', 'gemini-3.5-flash', 'gemini-3-flash-preview'];
function ordenar(ms: string[]) { return PREF.filter((m) => ms.includes(m)); }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    if (!(await permitido(req))) return json({ ok: false, erro: 'Entre no app com sua conta para usar a IA.' }, 403);
    const body = await req.json().catch(() => ({}));
    const ia = ['gemini', 'groq'].includes(body.ia) ? body.ia : 'auto'; // escolha do usuário no app
    const todos = ia === 'groq' ? [] : await listarModelos();
    if (body.acao === 'diag') {
      const out: any[] = [];
      for (const modelo of ['gemini-3.8-flash', 'gemini-flash-latest']) for (const busca of [false, true]) {
        const t0 = Date.now();
        try {
          const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, { method: 'POST', signal: AbortSignal.timeout(25000), headers: { 'Content-Type': 'application/json', 'x-goog-api-key': KEY() },
            body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Diga oi' }] }], ...(busca ? { tools: [{ google_search: {} }] } : {}) }) });
          out.push({ modelo, busca, status: r.status, ms: Date.now() - t0, txt: (await r.text()).slice(0, 150) });
        } catch (e) { out.push({ modelo, busca, erro: String(e), ms: Date.now() - t0 }); }
      }
      return json({ ok: true, out });
    }
    if (body.acao === 'modelos') return json({ ok: true, modelos: todos, ordem: ordenar(todos) });
    if (body.acao === 'solucoes') {
      const { problemas, contexto_curto } = body;
      if (!problemas?.length) return json({ ok: false, erro: 'Faltaram os problemas.' }, 400);
      const fila = ia === 'groq' ? [] as string[] : [...new Set([Deno.env.get('DESCARTE_IA_MODELO'), ...ordenar(todos)].filter(Boolean))].slice(0, 5) as string[];
      const prompt = `Você é consultor de embalagem a vácuo para frigoríficos (sacos termoencolhíveis tipo Cryovac/Valgroup, seladoras de câmara e esteira, túnel de encolhimento, protetor de osso).
Contexto real desta fábrica (Mercúrio Alimentos): furos e rasgos nos sacos NÃO vêm só de osso; geralmente vêm da esteira (rebarbas, emendas, partes cortantes, guias laterais, atrito entre peças na esteira). Não existe etapa de transporte entre setores, então não cite transporte. Para furo/rasgo, priorize inspeção e manutenção da esteira, e trate osso como uma das causas.
Pesquise na internet (fabricantes de embalagem, manuais de seladora, artigos técnicos, boas práticas de frigoríficos) soluções REAIS e práticas para estes problemas de descarte de embalagens:
${problemas.map((p: string, i: number) => `${i + 1}. ${p}`).join('\n')}
Contexto: ${contexto_curto || ''}

Para CADA problema, responda em português do Brasil, simples, no formato:
### <problema>
- **O que fazer:** 2 a 4 ações concretas no chão de fábrica
- **Como conferir:** o teste ou medição que mostra se resolveu
- **Produto/ajuste que ajuda:** (ex.: protetor de osso, saco de maior espessura/resistência a perfuração, ajuste de temperatura/tempo de solda), sem inventar marcas ou números que você não encontrou
Seja direto. Não repita o problema. Máximo ~120 palavras por problema.`;
      let ultimo = '';
      // Busca no Google exige plano pago na chave; sem ele, a IA responde com o próprio conhecimento.
      const t0 = Date.now();
      for (const modelo of fila) for (const busca of [true, false]) {
        if (Date.now() - t0 > 60000) break;
        let r: Response;
        try {
          r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
            method: 'POST', signal: AbortSignal.timeout(Math.max(8000, 70000 - (Date.now() - t0))), headers: { 'Content-Type': 'application/json', 'x-goog-api-key': KEY() },
            body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: busca ? prompt : prompt.replace('Pesquise na internet (fabricantes de embalagem, manuais de seladora, artigos técnicos, boas práticas de frigoríficos)', 'Com base em boas práticas conhecidas de fabricantes de embalagem e frigoríficos, proponha') }] }], ...(busca ? { tools: [{ google_search: {} }] } : {}), generationConfig: { temperature: 0.4 } }),
          });
        } catch (e) { ultimo += ` | ${modelo}: ${e}`; break; }
        if (!r.ok) { ultimo += ` | ${modelo}${busca ? '+busca' : ''}: ${r.status}`; if (r.status === 429 && busca) continue; break; }
        const d = await r.json();
        const c = d.candidates?.[0];
        const texto = (c?.content?.parts || []).filter((p: any) => !p.thought).map((p: any) => p.text || '').join('').trim();
        if (!texto) { ultimo += ` | ${modelo}: vazio`; break; }
        const vistos = new Set<string>();
        const fontes = (c?.groundingMetadata?.groundingChunks || []).map((g: any) => g.web).filter((w: any) => w?.uri && !vistos.has(w.title) && vistos.add(w.title)).slice(0, 10).map((w: any) => ({ titulo: w.title, url: w.uri }));
        return json({ ok: true, modelo, internet: busca, texto, fontes });
      }
      if (ia !== 'gemini') { const g = await groq(prompt.replace('Pesquise na internet (fabricantes de embalagem, manuais de seladora, artigos técnicos, boas práticas de frigoríficos)', 'Com base em boas práticas conhecidas de fabricantes de embalagem e frigoríficos, proponha'), false, 2200);
        if (g.texto) return json({ ok: true, modelo: 'groq ' + GROQ_MODELO, internet: false, texto: g.texto, fontes: [] });
        ultimo += ' | ' + g.erro; }
      return json({ ok: false, erro: 'A IA não conseguiu pesquisar agora. Tente de novo em alguns minutos.', detalhe: ultimo }, 502);
    }
    const { contexto, prompt } = body;
    if (!contexto || !prompt) return json({ ok: false, erro: 'Faltou o contexto.' }, 400);
    const fila = ia === 'groq' ? [] as string[] : [...new Set([Deno.env.get('DESCARTE_IA_MODELO'), ...ordenar(todos)].filter(Boolean))].slice(0, 6) as string[];
    let ultimoErro = ''; const tentativas: string[] = []; const t0 = Date.now();
    for (const modelo of fila.slice(0, 5)) {
      const resta = Math.min(45000, 100000 - (Date.now() - t0));
      if (resta < 10000) break;
      let r: Response;
      try { r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
        method: 'POST', signal: AbortSignal.timeout(resta), headers: { 'Content-Type': 'application/json', 'x-goog-api-key': KEY() },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt + '\n\nDADOS:\n' + JSON.stringify(contexto) }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.3 },
        }),
      }); } catch (e) { ultimoErro = `${modelo}: demorou demais`; tentativas.push(ultimoErro); break; }
      if (!r.ok) { ultimoErro = `${modelo}: ${r.status} ${(await r.text()).slice(0, 160)}`; tentativas.push(ultimoErro); continue; }
      const d = await r.json();
      const txt = (d.candidates?.[0]?.content?.parts || []).filter((p: any) => !p.thought).map((p: any) => p.text || '').join('');
      try {
        return json({ ok: true, modelo, tentativas, analise: JSON.parse(txt.replace(/^```(json)?|```$/g, '').trim()) });
      } catch { ultimoErro = `${modelo}: resposta não era JSON`; }
    }
    const g: { texto?: string; erro?: string } = ia === 'gemini' ? { erro: 'groq: não escolhida' } : await groq(prompt + '\n\nResponda somente com o objeto JSON pedido.\n\nDADOS:\n' + JSON.stringify(enxugar(contexto)), true, 2600);
    if (g.texto) { try { return json({ ok: true, modelo: 'groq ' + GROQ_MODELO, tentativas, analise: JSON.parse(g.texto.replace(/^```(json)?|```$/g, '').trim()) }); } catch { ultimoErro += ' | groq: resposta não era JSON'; } }
    else ultimoErro += ' | ' + g.erro;
    return json({ ok: false, erro: 'A IA não respondeu agora. Tente de novo em alguns minutos.', detalhe: ultimoErro }, 502);
  } catch (e) {
    return json({ ok: false, erro: String(e) }, 500);
  }
});
