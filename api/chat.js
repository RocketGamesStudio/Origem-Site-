// A chave fica só no servidor (variável GROQ_API_KEY)
const MODELO = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  const m = req.body?.messages;
  const ok = Array.isArray(m) && m.length > 0 && m.length <= 40 &&
    m.every(x => ['user', 'assistant'].includes(x?.role) && typeof x.content === 'string') &&
    JSON.stringify(m).length <= 60000;
  if (!ok) return res.status(400).json({ erro: 'pedido inválido' });
  // O plano gratuito aceita poucos tokens por minuto: envia as instruções e só o final da conversa
  const lista = [...m];
  while (lista.length > 2 && JSON.stringify(lista).length > 12000) lista.splice(1, 1);
  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.GROQ_API_KEY}` },
    body: JSON.stringify({ model: MODELO, messages: lista, max_completion_tokens: 3500, reasoning_effort: 'low' })
  });
  const d = await r.json();
  const c = d.choices?.[0];
  const text = c?.message?.content || '';
  if (!r.ok || !text) { console.error(JSON.stringify(d)); return res.status(r.ok ? 502 : r.status).json({ erro: 'falha na IA' }); }
  res.status(200).json({ text, truncated: c.finish_reason === 'length' });
}
