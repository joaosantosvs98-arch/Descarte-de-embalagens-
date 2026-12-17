// Monta o contexto compacto que vai para a IA (Análise com IA).
// Usado no app (Analise.jsx) e no script de teste (scripts/ia-teste.mjs).
import { evolucao, rateio, monthRange, diasProducao, ehDiaProducao, pad } from './calc.js';

const r2 = (v) => Math.round(v * 100) / 100;
const DOW = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const norm = (s) => (s || '').trim().replace(/\s+/g, ' ');

function resumoMes(key, diario, pso, emb, motMap, fMap, feriados, historico = []) {
  const embMap = Object.fromEntries(emb.map((e) => [e.id, e]));
  const ev = evolucao(key, diario, feriados);
  const dias = {};
  for (const r of diario) {
    const o = (dias[r.data] ||= { data: r.data, dia_semana: DOW[new Date(r.data + 'T12:00').getDay()], embalagens_unid: 0, custo_RS: 0, unid_por_tamanho: {} });
    const q = Number(r.quantidade || 0), c = q * Number(r.valor_unitario || 0);
    o.embalagens_unid += q; o.custo_RS += c;
    const t = embMap[r.embalagem_id]?.tamanho || '?';
    o.unid_por_tamanho[t] = (o.unid_por_tamanho[t] || 0) + q;
  }
  const psoDia = {};
  for (const p of pso) if (p.data) psoDia[p.data] = (psoDia[p.data] || 0) + Number(p.quantidade || 0);
  const serie = Object.values(dias).sort((a, b) => a.data.localeCompare(b.data)).map((d) => ({ ...d, custo_RS: r2(d.custo_RS), pecas_pso: psoDia[d.data] || 0 }));

  const tam = {};
  for (const r of diario) {
    const t = embMap[r.embalagem_id]?.tamanho || '?';
    const o = (tam[t] ||= { tamanho: t, qtd: 0, custo: 0, fornecedores: new Set(), precos: new Set() });
    o.qtd += Number(r.quantidade || 0); o.custo += Number(r.quantidade || 0) * Number(r.valor_unitario || 0);
    o.fornecedores.add(fMap[r.fornecedor_id]?.nome || '—'); o.precos.add(Number(r.valor_unitario));
  }
  const porTamanho = Object.values(tam).sort((a, b) => b.custo - a.custo).map((o) => ({
    tamanho: o.tamanho, unid: o.qtd, custo_RS: r2(o.custo), pct_custo: ev.custo ? r2((o.custo / ev.custo) * 100) : 0,
    media_unid_dia: ev.dias ? r2(o.qtd / ev.dias) : 0, fornecedores: [...o.fornecedores], precos_unit_RS: [...o.precos].map(r2),
  }));

  const rat = rateio(pso, diario, historico);
  const mot = {}, cor = {}, tm = {};
  for (const r of rat) {
    const mn = motMap[r.motivo_id]?.nome || '—', t = embMap[r.embalagem_id]?.tamanho || '?', cn = norm(r.corte);
    const m = (mot[mn] ||= { motivo: mn, pecas: 0, custo_rateado: 0, qtd_registrada: 0, qtd_estimada: 0 }); m.pecas += Number(r.quantidade); m.custo_rateado += r.custoRegistrado; m.qtd_registrada += r.qtdRegistrada;
    const c = (cor[cn.toLowerCase()] ||= { corte: cn, pecas: 0, custo_rateado: 0, motivos: {}, tamanhos: new Set() });
    c.pecas += Number(r.quantidade); c.custo_rateado += r.custoRegistrado; c.motivos[mn] = (c.motivos[mn] || 0) + Number(r.quantidade); c.tamanhos.add(t);
    const k = t + '|' + mn; const x = (tm[k] ||= { tamanho: t, motivo: mn, pecas: 0 }); x.pecas += Number(r.quantidade);
  }
  for (const r of rat.estimados || []) {
    const mn = motMap[r.motivo_id]?.nome || '—', t = embMap[r.embalagem_id]?.tamanho || '?', cn = norm(r.corte);
    const m = (mot[mn] ||= { motivo: mn, pecas: 0, custo_rateado: 0, qtd_registrada: 0, qtd_estimada: 0 }); m.custo_rateado += r.custo; m.qtd_estimada += r.qtd;
    const c = (cor[cn.toLowerCase()] ||= { corte: cn, pecas: 0, custo_rateado: 0, motivos: {}, tamanhos: new Set() });
    c.custo_rateado += r.custo; c.tamanhos.add(t);
  }
  const semQ = (rat.semPso || []).reduce((s2, x) => s2 + x.qtd, 0), semC = (rat.semPso || []).reduce((s2, x) => s2 + x.custo, 0);
  if (semQ || semC) mot['Sem classificação'] = { motivo: 'Sem classificação', pecas: 0, custo_rateado: semC, qtd_registrada: 0, qtd_estimada: 0, qtd_sem_classificacao: semQ };
  const motivos = Object.values(mot).sort((a, b) => b.custo_rateado - a.custo_rateado).map((m) => ({ ...m, custo_rateado: r2(m.custo_rateado), qtd_registrada: r2(m.qtd_registrada || 0), qtd_estimada: r2(m.qtd_estimada || 0) }));
  const cortes = Object.values(cor).sort((a, b) => b.custo_rateado - a.custo_rateado).slice(0, 15)
    .map((c) => ({ corte: c.corte, pecas: c.pecas, custo_rateado: r2(c.custo_rateado), tamanhos: [...c.tamanhos], motivos: c.motivos }));

  // dias de produção sem lançamento (até ontem)
  const { y, m, nd } = monthRange(key);
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Belem' }).format(new Date());
  const ferSet = new Set(feriados);
  const faltando = [];
  for (let d = 1; d <= nd; d++) {
    const iso = `${key}-${pad(d)}`;
    if (iso >= hoje) break;
    if (ehDiaProducao(iso, ferSet) && !dias[iso]) faltando.push(iso);
  }

  return {
    mes: key,
    custo_total_RS: r2(ev.custo), embalagens_total_unid: ev.emb, dias_lancados: ev.dias, media_custo_dia_RS: r2(ev.media), media_embalagens_dia_unid: ev.dias ? r2(ev.emb / ev.dias) : 0,
    dias_producao_mes: ev.prodMes, projecao_custo_mes_RS: r2(ev.projCusto), projecao_embalagens_mes_unid: ev.projEmb,
    tendencia_5x5: r2(ev.tendencia * 100) + '%', dias_sem_lancamento: faltando,
    pso: { pecas: pso.reduce((s, p) => s + Number(p.quantidade || 0), 0), linhas_com_data: pso.filter((p) => p.data).length, linhas: pso.length },
    serie_diaria: serie, por_tamanho: porTamanho, motivos, top_cortes: cortes,
    tamanho_x_motivo: Object.values(tm).sort((a, b) => b.pecas - a.pecas).slice(0, 25),
  };
}

// meses: [{ key, diario, pso }] do mais antigo ao mais recente
export function montarContextoIA(meses, cad) {
  const motMap = Object.fromEntries(cad.motivos.map((m) => [m.id, m]));
  const fMap = Object.fromEntries((cad.fornecedores || []).map((f) => [f.id, f]));
  const fer = (cad.feriados || []).map((f) => f.data || f);
  const embMap = Object.fromEntries(cad.embalagens.map((e) => [e.id, e]));
  const precos = (cad.precos || []).map((p) => ({ tamanho: embMap[p.embalagem_id]?.tamanho, fornecedor: fMap[p.fornecedor_id]?.nome, valor: Number(p.valor_unitario), desde: p.vale_a_partir }));
  return {
    empresa: 'Frigorífico (setor de embalagem a vácuo, desossa). Descarte = embalagens plásticas perdidas/retrabalho.',
    hoje: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Belem' }).format(new Date()),
    observacoes: [
      'Produção de segunda a sábado até 13/12/2026; a partir de 14/12/2026, escala 5x2 de segunda a sexta, com sábado e domingo de folga. Sábados a partir de 14/12/2026, domingos e feriados não contam como dia de produção.',
      'PSO = peças avaliadas com problema na embalagem (corte, motivo, tamanho). O custo por motivo/corte separa registrado (proporção do PSO do próprio dia, amostra menor que 30 peças só vale até esse limite) de estimado pela média dos motivos dos últimos 7 dias com PSO daquele tamanho; sem histórico anterior, vai para Sem classificação. Nunca usa dias futuros do mês.',
      'Em outubro a maioria das linhas PSO não tem data; em novembro todas têm.',
    ],
    tabela_precos: precos,
    meses: meses.map((x, i) => resumoMes(x.key, x.diario, x.pso, cad.embalagens, motMap, fMap, fer, i > 0 ? meses[i - 1].pso : (x.psoHistorico || []))),
  };
}

export const PROMPT_IA = `Você é um analista sênior de processos e custos de um frigorífico, especialista em embalagem a vácuo (sacos termoencolhíveis, seladoras, túnel de encolhimento, desossa). Recebe os dados de descarte de embalagens em JSON.

Faça uma análise PROFUNDA e PRÁTICA para o PCP (Victor), em português do Brasil, simples e direto, sem jargão de estatística.
Regras:
- Use SOMENTE os números do JSON. Não invente dados. Quando algo for hipótese, diga "provável" ou "hipótese".
- Compare o mês atual com o anterior (média por dia, custo, mix de tamanhos, motivos), olhe dias fora da curva e o dia da semana, tamanhos que pesam mais, cortes (peças) e motivos que se repetem, mudança de fornecedor/preço.
- Ligue motivo → causa provável no chão de fábrica (ex.: furo/rasgo → ATENÇÃO, conhecimento da fábrica: na Mercúrio os furos e rasgos geralmente vêm da ESTEIRA (não existe etapa de transporte, não cite transporte; rebarbas, emendas e partes cortantes da esteira, guias e laterais, atrito entre peças na esteira), e não só de osso. Osso é uma causa entre outras, não a principal por padrão; só atribua a osso quando o motivo lançado for "Presença de osso" ou o corte tiver osso, e sempre cite a esteira como hipótese a inspecionar; solda → seladora, temperatura, sujeira na boca do saco; vácuo → tempo/pressão, dobra; tamanho errado → escolha do saco).
- Ações concretas, priorizadas, com economia estimada em R$/mês (explique a conta em 1 linha).
- Nunca confunda R$ com unidades: campos terminados em _RS são reais; _unid são embalagens. Toda comparação deve ser na mesma unidade.
- Confira cada número que citar contra o JSON antes de responder.
- Aponte falhas nos próprios dados (dias sem lançamento, PSO sem data) que atrapalham a análise.

Responda APENAS um JSON válido neste formato:
{
 "manchete": "1 frase com o principal achado",
 "nota_mes": "ótimo|bom|atenção|crítico",
 "numeros_chave": [{"rotulo":"","valor":"","comparacao":""}],
 "achados": [{"titulo":"","detalhe":"","evidencia":""}],
 "causas_provaveis": [{"motivo":"","causa":"","onde_verificar":""}],
 "acoes": [{"prioridade":1,"acao":"","responsavel_sugerido":"","economia_estimada_mes":"R$ ...","conta":""}],
 "alertas": [""],
 "qualidade_dos_dados": [""],
 "perguntas_para_o_time": [""]
}
Limites: até 5 números-chave, 6 achados, 5 causas, 5 ações, 4 alertas, 4 itens de qualidade, 4 perguntas.`;
