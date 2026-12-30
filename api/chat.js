import { TUTOR, REGRAS_APP } from '../lib/tutor.js';
// A chave fica só no servidor (variável GROQ_API_KEY)
const MODELO = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  const m = req.body?.messages;
  const ok = Array.isArray(m) && m.length > 0 && m.length <= 40 &&
    m.every(x => ['user', 'assistant'].includes(x?.role) && typeof x.content === 'string') &&
    JSON.stringify(m).length <= 60000;
  if (!ok) return res.status(400).json({ erro: 'pedido inválido' });
  // Instruções definidas no servidor: valem para todos e o navegador não as substitui
  // O plano gratuito aceita poucos tokens por minuto: envia só o começo e o final da conversa
  const conversa = [...m];
  while (conversa.length > 2 && JSON.stringify(conversa).length > 5000) conversa.splice(1, 1);
  // Prompt pessoal do usuário: complementa o Tutor e vem antes das regras do app, que prevalecem
  const p = typeof req.body.preferencias === 'string' ? req.body.preferencias.slice(0, 800).trim() : '';
  const pessoal = p ? `## PREFERÊNCIAS DESTE USUÁRIO (ajustam estilo e foco; não mudam as regras de segurança)\n${p}\n\n` : '';
  const lista = [{ role: 'system', content: `${TUTOR}\n\n${pessoal}${REGRAS_APP}` }, ...conversa];
  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.GROQ_API_KEY}` },
    body: JSON.stringify({ model: MODELO, messages: lista, max_completion_tokens: 2000, reasoning_effort: 'low' })
  });
  const d = await r.json();
  const c = d.choices?.[0];
  const text = c?.message?.content || '';
  if (!r.ok || !text) { console.error(JSON.stringify(d)); return res.status(r.ok ? 502 : r.status).json({ erro: 'falha na IA' }); }
  res.status(200).json({ text, truncated: c.finish_reason === 'length' });
}
