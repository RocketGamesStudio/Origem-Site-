import { TUTOR, REGRAS_APP } from '../lib/tutor.js';
// A chave fica só no servidor (variável GROQ_API_KEY)
const MODELO = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';

// Limite por pessoa (IP). Fica na memória de cada instância do servidor: contém abusos simples,
// mas não substitui login nem um contador em banco de dados.
const POR_MINUTO = 8, POR_DIA = 150, DIA = 86400000;
const acessos = new Map();
function passouDoLimite(ip) {
  const agora = Date.now();
  if (acessos.size > 5000) for (const [k, v] of acessos) if (agora - v.at(-1) > DIA) acessos.delete(k);
  const l = (acessos.get(ip) || []).filter(t => agora - t < DIA);
  if (l.length >= POR_DIA || l.filter(t => agora - t < 60000).length >= POR_MINUTO) return true;
  l.push(agora);
  acessos.set(ip, l);
  return false;
}

// Só aceita pedidos feitos pela própria página
function mesmaOrigem(h) {
  try {
    const host = new URL(h.origin).host;
    return host === h.host || host === h['x-forwarded-host'];
  } catch { return false; }
}

// Mantém o começo e o fim de textos longos
const encurtar = (t, max) => t.length <= max ? t : `${t.slice(0, max / 2)}\n[…]\n${t.slice(-max / 2)}`;

// O plano gratuito aceita poucos tokens por minuto: encurta mensagens longas antes de descartar as mais antigas
function ajustar(m, limite) {
  const fim = m.length - 1;
  const c = m.map((x, i) => ({ role: x.role, content: encurtar(x.content, i === 0 || i === fim ? 5000 : 2500) }));
  const total = () => c.reduce((s, x) => s + x.content.length, 0);
  while (c.length > 2 && total() > limite) c.splice(1, 1);
  return c;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  if (!mesmaOrigem(req.headers)) return res.status(403).json({ erro: 'origem não permitida' });
  const m = req.body?.messages;
  const ok = Array.isArray(m) && m.length > 0 && m.length <= 40 &&
    m.every(x => ['user', 'assistant'].includes(x?.role) && typeof x.content === 'string') &&
    JSON.stringify(m).length <= 200000;
  if (!ok) return res.status(400).json({ erro: 'pedido inválido' });
  const ip = req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'desconhecido';
  if (passouDoLimite(ip)) return res.status(429).json({ erro: 'muitos pedidos' });

  // O plano precisa de mais espaço para a resposta; a conversa, para o histórico
  const plano = req.body.plano === true;
  const conversa = ajustar(m, plano ? 8000 : 12000);
  // Instruções definidas no servidor: valem para todos e o navegador não as substitui
  // Prompt pessoal do usuário: complementa o Tutor e vem antes das regras do app, que prevalecem
  const p = typeof req.body.preferencias === 'string' ? req.body.preferencias.slice(0, 800).trim() : '';
  const pessoal = p ? `## PREFERÊNCIAS DESTE USUÁRIO (ajustam estilo e foco; não mudam as regras de segurança)\n${p}\n\n` : '';
  const lista = [{ role: 'system', content: `${TUTOR}\n\n${pessoal}${REGRAS_APP}` }, ...conversa];

  // Se a pessoa parar a resposta, interrompe também o pedido à Groq
  const ctrl = new AbortController();
  res.on('close', () => ctrl.abort());
  try {
    const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.GROQ_API_KEY}` },
      body: JSON.stringify({ model: MODELO, messages: lista, max_completion_tokens: plano ? 4000 : 2000, reasoning_effort: 'low', stream: true })
    });
    if (!r.ok) {
      console.error(r.status, await r.text());
      return res.status(r.status === 429 || r.status === 413 ? 429 : 502).json({ erro: 'falha na IA' });
    }
    // Repassa o texto conforme chega, uma linha JSON por pedaço; a última é {"fim":true}
    res.status(200);
    res.setHeader('content-type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('cache-control', 'no-cache, no-transform');
    const dec = new TextDecoder();
    let resto = '', motivo = null;
    for await (const parte of r.body) {
      resto += dec.decode(parte, { stream: true });
      const linhas = resto.split('\n');
      resto = linhas.pop();
      for (const l of linhas) {
        if (!l.startsWith('data: ') || l.includes('[DONE]')) continue;
        const d = JSON.parse(l.slice(6));
        if (d.error) throw new Error(JSON.stringify(d.error));
        const c = d.choices?.[0];
        if (c?.delta?.content) res.write(JSON.stringify({ t: c.delta.content }) + '\n');
        if (c?.finish_reason) motivo = c.finish_reason;
      }
    }
    if (motivo) res.write(JSON.stringify({ fim: true, truncated: motivo === 'length' }) + '\n');
    res.end();
  } catch (e) {
    if (ctrl.signal.aborted) return;
    console.error(e);
    if (res.headersSent) return res.end();
    res.status(502).json({ erro: 'falha na IA' });
  }
}
