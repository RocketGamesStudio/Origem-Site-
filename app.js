// Origem AI: lógica da página
//
// 1. Constantes            5. Barra lateral (histórico)
// 2. Dados salvos          6. Telas
// 3. Funções auxiliares    7. Conversa com a IA
// 4. Animação do universo  8. Eventos e início

// ============================================================
// 1. Constantes
// ============================================================

const CHAVE_CONVERSAS = 'origem.v1';
const CHAVE_CONFIG = 'origem.cfg';
const CHAVE_AVISO = 'origem-aviso';

const PRAZOS = [
  'Hoje',
  'Até 7 dias',
  'De 2 a 4 semanas',
  'De 1 a 3 meses',
  'Mais de 3 meses',
  'Sem prazo definido',
  'Personalizado',
];

const TEMPOS = [
  'Até 30 minutos por dia',
  'De 30 minutos a 1 hora por dia',
  'De 1 a 2 horas por dia',
  'Mais de 2 horas por dia',
  'Algumas horas por semana',
  'Disponibilidade variável',
  'Personalizado',
];

const NIVEIS = ['Ensino fundamental', 'Ensino médio', 'Ensino superior', 'Pós-graduação'];

const SUGESTOES = [
  'Não entendi uma matéria.',
  'Quero ajuda com um exercício.',
  'Tenho uma prova chegando.',
  'Preciso organizar um trabalho.',
];

const TITULOS_DO_PLANO = [
  'O que está errado?',
  'Por que acontece?',
  'O que pode resolver?',
  'Como fazer?',
  'Como saber se funcionou?',
];
const BLOCO_DAS_ACOES = 3; // as ações aparecem dentro de "Como fazer?"

const PEDIDO_DE_PLANO =
  'Com base na conversa, responda só com JSON ' +
  '{"blocos":[[["subtítulo","texto"]]],"acoes":["ação com quando e tempo estimado"]}. ' +
  'São 5 blocos: o que está errado (problema, sintomas, impacto); ' +
  'por que acontece (hipóteses, a verificar); ' +
  'o que pode resolver (principal, alternativas, riscos); ' +
  'como fazer (etapas, recursos, cronograma); ' +
  'como saber se funcionou (indicadores, metas). ' +
  'Respeite prazo, tempo, recursos e limitações; não prometa resultados. ' +
  'Seja conciso: até 3 itens por bloco, até 2 frases por item, e de 4 a 8 ações.';

const MENSAGENS_DE_ERRO = {
  limite: 'Limite de uso da IA atingido. Espere um pouco e tente de novo.',
  plano_cortado: 'O plano ficou longo demais e veio cortado. Tente de novo.',
  plano_invalido: 'A IA devolveu um plano incompleto. Tente de novo.',
};
const ERRO_PADRAO = 'Não consegui obter a resposta da IA. Sua mensagem ficou salva.';

// Limites do que é enviado ao servidor
const MAX_MENSAGENS = 30;
const MAX_POR_MENSAGEM = 8000;
const MAX_DO_PEDIDO = 100000;

// ============================================================
// 2. Dados salvos (localStorage deste navegador)
// ============================================================
//
// Formato de cada conversa:
//   id       data de criação (número)
//   em       data da última alteração (número)
//   titulo, problema
//   msgs     lista de { eu, t }: "eu" existe quando a mensagem é da pessoa; "t" é o texto
//   prazo, tempo, outro: { p, t }   ("outro" guarda os valores personalizados)
//   plano    { blocos: [[[subtítulo, texto]]], acoes: [{ t, ok }] }, só depois de gerado

function lerConversas() {
  try {
    return JSON.parse(localStorage.getItem(CHAVE_CONVERSAS)) || [];
  } catch {
    return [];
  }
}

function salvarConversas() {
  try {
    localStorage.setItem(CHAVE_CONVERSAS, JSON.stringify(conversas));
  } catch {
    $('#tit').textContent = 'Não foi possível salvar neste navegador';
  }
}

const config = {
  prompt: '',
  resposta: '',
  nivel: '',
  letra: '15.5',
  enter: true,
  prazo: 'Sem prazo definido',
  tempo: 'Disponibilidade variável',
};
try {
  Object.assign(config, JSON.parse(localStorage.getItem(CHAVE_CONFIG)));
} catch {
  // Sem configuração salva: usa os valores padrão
}

function salvarConfig() {
  try {
    localStorage.setItem(CHAVE_CONFIG, JSON.stringify(config));
    return true;
  } catch {
    return false;
  }
}

function aplicarTamanhoDaLetra() {
  document.body.style.fontSize = config.letra + 'px';
}

// Estado da página
let conversas = lerConversas();
let idAberto = null; // conversa aberta; null = conversa nova
let tela = 'chat'; // 'chat', 'solucoes' ou 'config'
let pedidoAtual = null; // pedido à IA em andamento
let erroAtual = null; // { id, texto, repetir }
let mostrarPrazo = false;

const conversaAberta = () => conversas.find(c => c.id === idAberto);

// ============================================================
// 3. Funções auxiliares
// ============================================================

function $(seletor) {
  return document.querySelector(seletor);
}

// Cria um elemento. O texto entra sempre como texto puro, nunca como HTML.
function criar(tag, texto, propriedades = {}) {
  const elemento = document.createElement(tag);
  if (texto != null) elemento.textContent = texto;
  return Object.assign(elemento, propriedades);
}

function criarBotao(texto, aoClicar, classe = 'mini') {
  return criar('button', texto, { type: 'button', className: classe, onclick: aoClicar });
}

// Botão de exclusão: o primeiro toque pede confirmação, o segundo exclui
function criarBotaoExcluir(texto, excluir) {
  const botao = criarBotao(texto, () => {
    if (botao.dataset.confirmar) {
      excluir();
    } else {
      botao.dataset.confirmar = 1;
      botao.textContent = 'Confirmar exclusão';
    }
  });
  return botao;
}

async function copiar(texto, botao) {
  try {
    await navigator.clipboard.writeText(texto);
    botao.textContent = 'Copiado';
  } catch {
    // Sem acesso à área de transferência: mostra o texto já selecionado
    const area = criar('textarea', null, { value: texto, rows: 5 });
    botao.after(area);
    area.select();
    botao.textContent = 'Selecionado: copie o texto';
  }
}

function formatarData(data) {
  return new Date(data).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

function progresso(conversa) {
  const acoes = conversa.plano?.acoes;
  if (!acoes?.length) return 0;
  return Math.round((100 * acoes.filter(acao => acao.ok).length) / acoes.length);
}

function situacao(conversa) {
  if (!conversa.plano) return 'Em análise';
  const porcento = progresso(conversa);
  if (porcento === 100) return 'Concluído';
  return porcento ? 'Em andamento' : 'Plano criado';
}

function criarBarraDeProgresso(conversa) {
  return criar('progress', null, { max: 100, value: progresso(conversa) });
}

const menosMovimento = () => matchMedia('(prefers-reduced-motion:reduce)').matches;

// ============================================================
// 4. Animação do universo
// ============================================================

// Desenha a galáxia no <canvas> que está dentro de "caixa".
// A velocidade muda se a caixa tiver a classe "pensa".
function animarUniverso(caixa) {
  const canvas = caixa.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const TAMANHO = 144;
  const CENTRO = TAMANHO / 2;
  const CORES = ['#fff', '#009c3b', '#3b7bff', '#7fb0ff', '#5fe08f'];

  const estrelas = Array.from({ length: 130 }, (_, i) => ({
    raio: 8 + Math.random() ** 1.4 * 60,
    angulo: (i % 3) * 2.1 + Math.random(), // três braços
    tamanho: Math.random() * 1.7 + 0.5,
    cor: CORES[i % 17 ? i % 4 : 4],
  }));
  const parado = menosMovimento();
  let tempo = 0;
  let impulso = 0; // um toque na galáxia a acelera por um instante
  canvas.onpointerdown = () => {
    impulso = 1;
  };

  function desenharNucleo(pensando) {
    const luz = ctx.createRadialGradient(CENTRO, CENTRO, 0, CENTRO, CENTRO, pensando ? 34 : 24);
    luz.addColorStop(0, '#fff');
    luz.addColorStop(0.35, pensando ? '#5fe08f' : '#009c3b');
    luz.addColorStop(1, 'transparent');
    ctx.globalAlpha = 1;
    ctx.fillStyle = luz;
    ctx.fillRect(0, 0, TAMANHO, TAMANHO);
  }

  function desenharEstrela(estrela, escala) {
    const { raio, tamanho, cor } = estrela;
    const angulo = estrela.angulo + raio * 0.045 + tempo * (1.7 - raio / 60);
    const x = Math.cos(angulo) * raio;
    const y = Math.sin(angulo) * raio * 0.52 + Math.cos(angulo) * raio * 0.22;
    const profundidade = Math.sin(angulo) > 0 ? 1 : 0.45;
    const cintilar = 0.75 + 0.25 * Math.sin(tempo * 40 * tamanho + raio);
    ctx.fillStyle = cor;
    ctx.globalAlpha = profundidade * cintilar;
    ctx.beginPath();
    ctx.arc(CENTRO + x * escala, CENTRO + y * escala, tamanho, 0, 7);
    ctx.fill();
  }

  function quadro() {
    if (!canvas.isConnected) return; // a tela mudou: encerra a animação
    const pensando = caixa.classList.contains('pensa');
    tempo += (pensando ? 0.05 : 0.005) + impulso * 0.12;
    impulso *= 0.96;

    ctx.clearRect(0, 0, TAMANHO, TAMANHO);
    for (const estrela of estrelas) desenharEstrela(estrela, 1 + impulso * 0.07);
    desenharNucleo(pensando);
    if (!parado) requestAnimationFrame(quadro);
  }
  quadro();
}

const criarCanvas = () => criar('canvas', null, { width: 144, height: 144 });

// ============================================================
// 5. Barra lateral (histórico)
// ============================================================

function desenharHistorico() {
  const lista = $('#hist');
  const busca = $('#busca').value.toLowerCase();
  const encontradas = conversas
    .filter(c => (c.titulo + c.msgs.map(m => m.t).join(' ')).toLowerCase().includes(busca))
    .sort((a, b) => b.em - a.em);

  lista.textContent = '';
  if (!encontradas.length) {
    lista.append(criar('li', busca ? 'Nada encontrado.' : 'Suas conversas aparecem aqui.'));
  }
  for (const conversa of encontradas) lista.append(criarItemDoHistorico(conversa));
}

function criarItemDoHistorico(conversa) {
  const item = criar('li', null, { className: conversa.id === idAberto ? 'on' : '' });
  const acoes = criar('div', null, { className: 'ac' });
  acoes.append(
    criarBotao('Renomear', () => editarTitulo(conversa, acoes), ''),
    criarBotaoExcluir('Excluir', () => excluirConversa(conversa)),
  );
  item.append(
    criarBotao(conversa.titulo, () => abrir(conversa.id), ''),
    criar('small', conversa.msgs.at(-1).t.replace(/\n/g, ' ').slice(0, 55)),
    criar('small', `${formatarData(conversa.em)}, ${situacao(conversa)}`),
    acoes,
  );
  return item;
}

function editarTitulo(conversa, lugar) {
  const campo = criar('input', null, { value: conversa.titulo, maxLength: 70 });
  const confirmar = () => {
    conversa.titulo = campo.value.trim() || conversa.titulo;
    salvarConversas();
    desenhar();
  };
  campo.onkeydown = evento => {
    if (evento.key === 'Enter') confirmar();
  };
  lugar.replaceChildren(campo, criarBotao('Salvar', confirmar));
  campo.focus();
}

function excluirConversa(conversa) {
  conversas = conversas.filter(c => c !== conversa);
  salvarConversas();
  if (idAberto === conversa.id) idAberto = null;
  desenhar();
}

// ============================================================
// 6. Telas
// ============================================================

function abrir(id, novaTela = 'chat') {
  idAberto = id;
  tela = novaTela;
  document.body.classList.remove('aberto');
  desenhar();
}

// Redesenha a página toda. Com manterPosicao, não anima nem muda a rolagem.
// Devolve o balão da última mensagem, quando há uma conversa na tela.
function desenhar(manterPosicao) {
  const area = $('#tela');
  const rolagem = area.scrollTop;
  const conversa = conversaAberta();

  area.classList.toggle('entra', !manterPosicao);
  area.textContent = '';
  desenharCabecalho(conversa);
  desenharHistorico();

  if (tela === 'solucoes') return void area.append(criarTelaSolucoes());
  if (tela === 'config') return void area.append(criarTelaConfig());
  if (!conversa) return void mostrarTelaInicial(area);

  const ultimoBalao = mostrarConversa(area, conversa);
  area.scrollTop = manterPosicao ? rolagem : area.scrollHeight;
  return ultimoBalao;
}

function desenharCabecalho(conversa) {
  const titulos = { solucoes: 'Minhas soluções', config: 'Configurações' };
  $('#tit').textContent = titulos[tela] || conversa?.titulo || 'Nova conversa';
  $('#caixa').hidden = tela !== 'chat';
  $('#vertempo').hidden = !conversa;

  const gerar = $('#gerar');
  gerar.hidden = !conversa?.msgs.some(m => !m.eu);
  gerar.textContent = conversa?.plano ? 'Atualizar plano' : 'Transformar em plano';
  gerar.disabled = !!pedidoAtual;
}

// ---------- Tela inicial ----------

function mostrarTelaInicial(area) {
  const inicio = criar('div', null, { className: 'inicio' });
  const universo = criar('div');
  const sugestoes = criar('div', null, { className: 'sug' });

  universo.append(criarCanvas());
  for (const sugestao of SUGESTOES) {
    sugestoes.append(criarBotao(sugestao, () => preencherMensagem(sugestao), ''));
  }
  inicio.append(
    universo,
    criar('h1', 'O que vamos estudar hoje?'),
    criar('p', 'Toda dúvida merece uma nova origem.'),
    sugestoes,
  );
  area.append(inicio);
  animarUniverso(universo);
}

// ---------- Conversa ----------

function mostrarConversa(area, conversa) {
  let ultimoBalao;
  for (const mensagem of conversa.msgs) {
    ultimoBalao = criarBalao(mensagem);
    area.append(ultimoBalao);
  }
  if (mostrarPrazo) area.append(criarControlesDePrazo(conversa));
  if (conversa.plano) area.append(criarPlano(conversa));
  if (pedidoAtual?.id === conversa.id) mostrarPedidoEmAndamento(area);
  if (erroAtual?.id === conversa.id) area.append(criarAvisoDeErro());
  return ultimoBalao;
}

function criarBalao(mensagem, emAndamento) {
  const balao = criar('div', null, { className: 'msg ' + (mensagem.eu ? 'eu' : 'ia') });
  if (!mensagem.eu) balao.append(criar('span', 'origem', { className: 'quem' }));
  balao.append(criar('span', mensagem.t, { className: 'texto' }));
  if (!mensagem.eu && !emAndamento) {
    const botao = criarBotao('Copiar resposta', () => copiar(mensagem.t, botao));
    balao.append(criar('br'), botao);
  }
  return balao;
}

function mostrarPedidoEmAndamento(area) {
  if (pedidoAtual.texto) {
    pedidoAtual.balao = criarBalao({ t: pedidoAtual.texto }, true);
    area.append(pedidoAtual.balao);
    return;
  }
  const espera = criar('div', null, { className: 'pensa-linha pensa' });
  const aviso = pedidoAtual.ehPlano ? 'Montando seu plano…' : 'Pensando no que você disse…';
  espera.append(criarCanvas(), criar('span', aviso));
  area.append(espera);
  animarUniverso(espera);
}

function criarAvisoDeErro() {
  const aviso = criar('div', erroAtual.texto, { className: 'erro', role: 'alert' });
  aviso.append(criar('br'), criarBotao('Tentar de novo', erroAtual.repetir));
  return aviso;
}

function criarControlesDePrazo(conversa) {
  conversa.outro ||= {};
  const controles = criar('div', null, { className: 'ctl' });
  const perguntas = [
    {
      campo: 'prazo',
      campoOutro: 'p',
      opcoes: PRAZOS,
      pergunta: 'Quanto tempo você tem para resolver isso?',
      dica: 'Ex.: 45 dias',
    },
    {
      campo: 'tempo',
      campoOutro: 't',
      opcoes: TEMPOS,
      pergunta: 'Quanto tempo você consegue dedicar?',
      dica: 'Ex.: sábados à tarde',
    },
  ];

  for (const { campo, campoOutro, opcoes, pergunta, dica } of perguntas) {
    const rotulo = criar('label', pergunta);
    const lista = criar('select');
    for (const opcao of opcoes) lista.add(new Option(opcao, opcao));
    lista.value = conversa[campo];
    const personalizado = criar('input', null, {
      value: conversa.outro[campoOutro] || '',
      placeholder: dica,
      hidden: conversa[campo] !== 'Personalizado',
    });
    const mudar = () => {
      conversa[campo] = lista.value;
      conversa.outro[campoOutro] = lista.value === 'Personalizado' ? personalizado.value : '';
      salvarConversas();
      desenhar(true);
    };
    lista.onchange = mudar;
    personalizado.onchange = mudar;
    rotulo.append(lista, personalizado);
    controles.append(rotulo);
  }
  return controles;
}

// ---------- Plano ----------

function criarPlano(conversa) {
  const { plano } = conversa;
  const documento = criar('article', null, { className: 'plano' });
  documento.append(
    criar('h2', 'Documento de solução'),
    criarBarraDeProgresso(conversa),
    criar('small', `${progresso(conversa)}% concluído, ${situacao(conversa)}`),
  );

  TITULOS_DO_PLANO.forEach((titulo, i) => {
    const secao = criar('section');
    const conteudo = criar('div');
    conteudo.append(criar('h3', titulo));
    for (const [subtitulo, texto] of plano.blocos[i]) {
      conteudo.append(criar('h4', subtitulo), criar('p', texto));
    }
    if (i === BLOCO_DAS_ACOES) {
      for (const acao of plano.acoes) conteudo.append(criarAcao(conversa, acao));
    }
    secao.append(criar('b', '0' + (i + 1)), conteudo);
    documento.append(secao);
  });

  const botao = criarBotao('Copiar plano', () => copiar(planoComoTexto(plano), botao), 'b');
  documento.append(botao);
  return documento;
}

function criarAcao(conversa, acao) {
  const rotulo = criar('label');
  const marcar = evento => {
    acao.ok = evento.target.checked;
    conversa.em = Date.now();
    salvarConversas();
    desenhar(true);
  };
  rotulo.append(
    criar('input', null, { type: 'checkbox', checked: acao.ok, onchange: marcar }),
    criar('span', acao.t),
  );
  return rotulo;
}

function planoComoTexto(plano) {
  const blocos = plano.blocos.map((bloco, i) => {
    const itens = bloco.map(([subtitulo, texto]) => `${subtitulo}: ${texto}`);
    return `0${i + 1}\n${itens.join('\n')}`;
  });
  const acoes = plano.acoes.map(acao => (acao.ok ? '[x] ' : '[ ] ') + acao.t);
  return `${blocos.join('\n\n')}\n\nAções:\n${acoes.join('\n')}`;
}

// ---------- Minhas soluções ----------

function criarTelaSolucoes() {
  const pagina = criar('div');
  pagina.append(criar('h1', 'Minhas soluções'));
  if (!conversas.length) {
    pagina.append(criar('p', 'Nenhum problema ainda. Comece uma nova origem.'));
  }
  for (const conversa of conversas) {
    const renomear = evento => {
      conversa.titulo = evento.target.value.trim() || conversa.titulo;
      salvarConversas();
      desenharHistorico();
    };
    const resumo =
      `Criada em ${formatarData(conversa.id)}. ${situacao(conversa)}, ${progresso(conversa)}%.`;
    const solucao = criar('div', null, { className: 'sol' });
    solucao.append(
      criar('input', null, {
        value: conversa.titulo,
        ariaLabel: 'Nome da solução',
        onchange: renomear,
      }),
      criar('p', 'Problema: ' + conversa.problema),
      criar('p', resumo),
      criarBarraDeProgresso(conversa),
      criarBotao('Abrir conversa e plano', () => abrir(conversa.id), 'b'),
    );
    pagina.append(solucao);
  }
  return pagina;
}

// ---------- Configurações ----------

function criarTelaConfig() {
  const pagina = criar('div');
  pagina.append(
    criar('h1', 'Configurações'),

    criar('h3', 'Meu prompt padrão'),
    criar(
      'p',
      'Vale para todas as suas conversas neste navegador. É enviado à Groq junto com as ' +
        'mensagens; não inclua dados sensíveis.',
    ),
    ...criarEditorDePrompt(),

    criar('h3', 'Respostas'),
    criarGrupo(
      criarOpcao('Tamanho', 'resposta', [
        ['', 'Automático'],
        ['curtas e diretas', 'Curtas'],
        ['detalhadas', 'Detalhadas'],
      ]),
      criarOpcao('Nível de estudo', 'nivel', [['', 'Não informar'], ...comoOpcoes(NIVEIS)]),
    ),

    criar('h3', 'Novas conversas'),
    criarGrupo(
      // slice(0, -1) tira "Personalizado", que só existe dentro de cada conversa
      criarOpcao('Prazo padrão', 'prazo', comoOpcoes(PRAZOS.slice(0, -1))),
      criarOpcao('Tempo disponível padrão', 'tempo', comoOpcoes(TEMPOS.slice(0, -1))),
    ),

    criar('h3', 'Aparência e teclado'),
    criarGrupo(
      criarOpcao('Tamanho da letra', 'letra', [
        ['15.5', 'Normal'],
        ['18', 'Grande'],
        ['20', 'Muito grande'],
      ]),
      criarOpcaoEnter(),
    ),

    criar('h3', 'Seus dados'),
    criar(
      'p',
      'As conversas e configurações ficam salvas neste navegador (localStorage), sem ' +
        'criptografia pelo app. Para responder, o texto é enviado à Groq por meio do servidor ' +
        'deste site. A conformidade com a LGPD e o Marco Civil ainda não foi verificada. ' +
        'A IA pode errar: confira informações importantes.',
    ),
    criarGrupo(
      criarBotao('Baixar minhas conversas', baixarConversas, 'b'),
      criarBotaoExcluir('Limpar todo o histórico', limparHistorico),
    ),
  );
  return pagina;
}

function criarGrupo(...itens) {
  const grupo = criar('div', null, { className: 'ctl' });
  grupo.append(...itens);
  return grupo;
}

// Transforma ['a', 'b'] em [['a', 'a'], ['b', 'b']]: valor e nome iguais
const comoOpcoes = lista => lista.map(item => [item, item]);

function criarOpcao(texto, campo, opcoes) {
  const rotulo = criar('label', texto);
  const lista = criar('select');
  for (const [valor, nome] of opcoes) lista.add(new Option(nome, valor));
  lista.value = config[campo];
  lista.onchange = () => {
    config[campo] = lista.value;
    salvarConfig();
    aplicarTamanhoDaLetra();
  };
  rotulo.append(lista);
  return rotulo;
}

function criarOpcaoEnter() {
  const rotulo = criar('label', null, { className: 'linha' });
  const mudar = evento => {
    config.enter = evento.target.checked;
    salvarConfig();
  };
  rotulo.append(
    criar('input', null, { type: 'checkbox', checked: config.enter, onchange: mudar }),
    criar('span', 'Enter envia a mensagem (Shift+Enter pula linha)'),
  );
  return rotulo;
}

function criarEditorDePrompt() {
  const campo = criar('textarea', null, {
    value: config.prompt,
    rows: 5,
    maxLength: 600,
    className: 'prompt',
    ariaLabel: 'Meu prompt padrão',
    placeholder:
      'Ex.: Estudo para o ENEM. Use exemplos do dia a dia e termine com uma pergunta.',
  });
  const aviso = criar('small', '', { role: 'status' });
  const gravar = () => {
    config.prompt = campo.value.trim();
    aviso.textContent = salvarConfig() ? ' Salvo' : ' Não foi possível salvar';
  };
  const apagar = () => {
    campo.value = '';
    gravar();
  };
  campo.oninput = () => {
    aviso.textContent = '';
  };

  const botoes = criar('div', null, { className: 'acoes' });
  botoes.append(
    criarBotao('Salvar prompt', gravar, 'b'),
    ' ',
    criarBotao('Apagar', apagar),
    aviso,
  );
  return [campo, botoes];
}

function baixarConversas() {
  const arquivo = new Blob([JSON.stringify(conversas, null, 2)], { type: 'application/json' });
  const link = criar('a', null, {
    href: URL.createObjectURL(arquivo),
    download: 'origem-conversas.json',
  });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function limparHistorico() {
  pedidoAtual?.controle.abort();
  conversas = [];
  salvarConversas();
  abrir(null, 'config');
}

// ============================================================
// 7. Conversa com a IA
// ============================================================

// Preferências das Configurações, em texto, para o servidor juntar às instruções
function preferenciasComoTexto() {
  return [
    config.nivel && `Nível de estudo: ${config.nivel}.`,
    config.resposta && `Tamanho das respostas: ${config.resposta}.`,
    config.prompt.trim(),
  ]
    .filter(Boolean)
    .join('\n');
}

// Envia as mensagens ao servidor e devolve { texto, cortado }.
// aoReceber(texto) é chamado a cada pedaço, com todo o texto recebido até ali.
async function chamarIA(mensagens, { sinal, ehPlano = false, aoReceber } = {}) {
  const resposta = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      messages: mensagens,
      preferencias: preferenciasComoTexto(),
      plano: ehPlano,
    }),
    signal: sinal,
  });
  if (!resposta.ok) throw { codigo: resposta.status === 429 ? 'limite' : 'erro' };

  // A resposta chega aos poucos, uma linha JSON por pedaço; a última é {"fim":true}
  const leitor = resposta.body.getReader();
  const decodificador = new TextDecoder();
  let resto = '';
  let texto = '';
  let fim = null;
  while (true) {
    const { done, value } = await leitor.read();
    if (done) break;
    resto += decodificador.decode(value, { stream: true });
    const linhas = resto.split('\n');
    resto = linhas.pop(); // pode estar incompleta: espera o próximo pedaço
    for (const linha of linhas) {
      if (!linha) continue;
      const dados = JSON.parse(linha);
      if (dados.t) {
        texto += dados.t;
        aoReceber?.(texto);
      }
      if (dados.fim) fim = dados;
    }
  }
  if (!texto) throw { codigo: 'erro' };
  return { texto, cortado: !fim || fim.truncated };
}

// Pede o plano e confere se veio completo. Devolve { blocos, acoes }.
async function pedirPlano(conversa, sinal) {
  const mensagens = montarMensagens(conversa, PEDIDO_DE_PLANO);
  const { texto, cortado } = await chamarIA(mensagens, { sinal, ehPlano: true });
  let plano;
  try {
    plano = JSON.parse(texto.slice(texto.indexOf('{'), texto.lastIndexOf('}') + 1));
  } catch {
    throw { codigo: cortado ? 'plano_cortado' : 'plano_invalido' };
  }

  const { blocos, acoes } = plano;
  const blocosValidos =
    blocos?.length === TITULOS_DO_PLANO.length &&
    blocos.every(bloco => Array.isArray(bloco) && bloco.every(Array.isArray));
  if (!blocosValidos || !Array.isArray(acoes) || !acoes.length) {
    throw { codigo: 'plano_invalido' };
  }

  // Ao atualizar um plano, mantém marcadas as ações que já estavam concluídas
  const jaFeita = texto => conversa.plano?.acoes.some(a => a.ok && a.t === texto) || false;
  return {
    blocos,
    acoes: acoes.map(acao => {
      const ehObjeto = acao && typeof acao === 'object';
      const texto = ehObjeto ? Object.values(acao).join(', ') : String(acao);
      return { t: texto, ok: jaFeita(texto) };
    }),
  };
}

function contextoDaPessoa(conversa) {
  const { prazo, tempo, outro, plano } = conversa;
  const contexto =
    `Prazo da pessoa: ${prazo} ${outro?.p || ''}. ` +
    `Tempo disponível: ${tempo} ${outro?.t || ''}.`;
  return plano ? `${contexto}\nPlano atual: ${JSON.stringify(plano)}` : contexto;
}

// Converte a conversa salva no formato da IA. pedidoFinal é acrescentado no fim.
function montarMensagens(conversa, pedidoFinal) {
  const lista = [];
  const acrescentar = (role, texto, separador) => {
    const ultima = lista.at(-1);
    // Mensagens seguidas da mesma pessoa viram uma só
    if (ultima?.role === role) ultima.content += separador + texto;
    else lista.push({ role, content: texto });
  };

  for (const mensagem of conversa.msgs.slice(-MAX_MENSAGENS)) {
    acrescentar(mensagem.eu ? 'user' : 'assistant', mensagem.t, '\n');
  }
  if (lista[0].role !== 'user') lista.unshift({ role: 'user', content: conversa.problema });
  lista[0].content = `${contextoDaPessoa(conversa)}\n\nMensagem: ${lista[0].content}`;
  if (pedidoFinal) acrescentar('user', pedidoFinal, '\n\n');

  // Mantém o pedido abaixo do limite do servidor:
  // encurta textos longos e, se preciso, descarta os mais antigos (menos o primeiro)
  for (const mensagem of lista) {
    const texto = mensagem.content;
    if (texto.length > MAX_POR_MENSAGEM) {
      const metade = MAX_POR_MENSAGEM / 2;
      mensagem.content = `${texto.slice(0, metade)}\n[…]\n${texto.slice(-metade)}`;
    }
  }
  while (lista.length > 2 && JSON.stringify(lista).length > MAX_DO_PEDIDO) lista.splice(1, 1);
  return lista;
}

// Pede uma resposta (ou um plano) à IA e cuida da tela durante a espera
async function pedir(conversa, ehPlano = false) {
  if (pedidoAtual) return;
  const pedido = {
    id: conversa.id,
    texto: '',
    balao: null,
    controle: new AbortController(),
    ehPlano,
  };
  const sinal = pedido.controle.signal;
  pedidoAtual = pedido;
  erroAtual = null;

  botaoEnviar.className = 'envia';
  botaoEnviar.ariaLabel = 'Parar resposta';
  setTimeout(() => {
    if (pedidoAtual === pedido) botaoEnviar.className = 'pensa';
  }, 600);
  const ultimoBalao = desenhar();
  if (!ehPlano && ultimoBalao) animarEnvio(ultimoBalao);

  try {
    if (ehPlano) {
      conversa.plano = await pedirPlano(conversa, sinal);
    } else {
      const { texto, cortado } = await chamarIA(montarMensagens(conversa), {
        sinal,
        aoReceber: parcial => mostrarParcial(pedido, parcial),
      });
      const aviso = cortado ? '\n(resposta cortada; peça para continuar)' : '';
      conversa.msgs.push({ t: texto + aviso });
    }
    conversa.em = Date.now();
  } catch (erro) {
    if (sinal.aborted) {
      if (pedido.texto) conversa.msgs.push({ t: pedido.texto + ' (interrompida)' });
    } else {
      erroAtual = {
        id: conversa.id,
        texto: MENSAGENS_DE_ERRO[erro?.codigo] || ERRO_PADRAO,
        repetir: () => pedir(conversa, ehPlano),
      };
    }
  }
  encerrarPedido(conversa, ehPlano);
}

function encerrarPedido(conversa, ehPlano) {
  // A conversa pode ter sido excluída durante a espera
  if (conversas.includes(conversa)) salvarConversas();
  pedidoAtual = null;
  botaoEnviar.ariaLabel = 'Enviar mensagem';
  ajustarCampo();

  if (idAberto === conversa.id && tela === 'chat') {
    desenhar(true);
    if (ehPlano && conversa.plano) $('#tela .plano')?.scrollIntoView({ block: 'start' });
  } else {
    desenharHistorico();
  }
  $('#gerar').disabled = false;
}

// Mostra o texto que já chegou, enquanto a IA ainda escreve
function mostrarParcial(pedido, texto) {
  pedido.texto = texto;
  if (idAberto !== pedido.id || tela !== 'chat') return;
  if (!pedido.balao) desenhar(true);

  const area = $('#tela');
  const pertoDoFim = area.scrollHeight - area.scrollTop - area.clientHeight < 90;
  pedido.balao.querySelector('.texto').textContent = texto;
  if (pertoDoFim) area.scrollTop = area.scrollHeight;
}

// O balão enviado sobe da caixa de texto até o lugar dele
function animarEnvio(balao) {
  if (menosMovimento()) return;
  const distancia = $('#caixa').getBoundingClientRect().top - balao.getBoundingClientRect().top;
  balao.animate(
    [
      { transform: `translateY(${Math.max(40, distancia)}px)`, opacity: 0.2 },
      { transform: 'none', opacity: 1 },
    ],
    { duration: 650, easing: 'cubic-bezier(.2,.8,.2,1)' },
  );
}

// ============================================================
// 8. Eventos e início
// ============================================================

const campoMensagem = $('#txt');
const botaoEnviar = $('#uni');

// A altura do campo acompanha o texto
function ajustarCampo() {
  campoMensagem.style.height = 'auto';
  campoMensagem.style.height = campoMensagem.scrollHeight + 'px';
  if (!pedidoAtual) botaoEnviar.className = '';
}

function preencherMensagem(texto) {
  campoMensagem.value = texto;
  ajustarCampo();
  campoMensagem.focus();
}

function criarConversa(mensagem) {
  const primeiraFrase = mensagem.split(/[.!?\n]/)[0];
  const titulo = primeiraFrase.length > 44 ? primeiraFrase.slice(0, 44) + '…' : primeiraFrase;
  const conversa = {
    id: Date.now(),
    titulo: titulo || 'Nova conversa',
    problema: mensagem,
    msgs: [],
    prazo: config.prazo,
    tempo: config.tempo,
  };
  conversas.push(conversa);
  idAberto = conversa.id;
  return conversa;
}

function novaConversa() {
  mostrarPrazo = false;
  abrir(null);
  preencherMensagem('');
}

campoMensagem.oninput = ajustarCampo;
campoMensagem.onkeydown = evento => {
  if (!config.enter || evento.key !== 'Enter' || evento.shiftKey || evento.isComposing) return;
  evento.preventDefault();
  if (!pedidoAtual) $('#caixa').requestSubmit();
};

$('#caixa').onsubmit = evento => {
  evento.preventDefault();
  // Durante uma resposta, o mesmo botão serve para parar
  if (pedidoAtual) return pedidoAtual.controle.abort();

  const mensagem = campoMensagem.value.trim();
  if (!mensagem) return campoMensagem.focus();

  const conversa = conversaAberta() || criarConversa(mensagem);
  conversa.msgs.push({ eu: 1, t: mensagem });
  conversa.em = Date.now();
  salvarConversas();
  campoMensagem.value = '';
  ajustarCampo();
  pedir(conversa);
};

$('#gerar').onclick = () => {
  const conversa = conversaAberta();
  if (conversa) pedir(conversa, true);
};
$('#vertempo').onclick = () => {
  mostrarPrazo = !mostrarPrazo;
  desenhar();
};

$('#nova').onclick = novaConversa;
$('#topo').onclick = novaConversa;
$('#busca').oninput = desenharHistorico;
$('#irS').onclick = () => abrir(idAberto, 'solucoes');
$('#irC').onclick = () => abrir(idAberto, 'config');

// No computador a barra lateral começa aberta; no celular, fechada
$('#menu').onclick = () => {
  document.body.classList.toggle(innerWidth > 800 ? 'fechado' : 'aberto');
};
$('main').addEventListener('click', evento => {
  if (!evento.target.closest('#menu')) document.body.classList.remove('aberto');
});

// Aviso inicial: só fecha depois do aceite
function mostrarAviso() {
  const aviso = $('#aviso');
  let aceito = false;
  try {
    aceito = localStorage.getItem(CHAVE_AVISO) === '1';
  } catch {
    // Sem acesso ao armazenamento: mostra o aviso
  }
  if (aceito) return;

  aviso.addEventListener('cancel', evento => evento.preventDefault());
  aviso.addEventListener('close', () => {
    if (!aceito) aviso.showModal();
  });
  $('#aceito').onclick = () => {
    aceito = true;
    try {
      localStorage.setItem(CHAVE_AVISO, '1');
    } catch {
      // O aviso voltará a aparecer na próxima visita
    }
    aviso.close();
  };
  aviso.showModal();
}

// Início: abre a conversa mais recente
aplicarTamanhoDaLetra();
idAberto = [...conversas].sort((a, b) => b.em - a.em)[0]?.id ?? null;
desenhar();
mostrarAviso();
