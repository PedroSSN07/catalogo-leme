(() => {
  const { fs, pedidos, config: configuracoes, fretes, recebimento } = window.DB;
  // Mesmo limite de itens validado pelas regras do Firestore.
  const limiteItens = 4;
  const pagamentos = { Pix: "pix", "Cartão de crédito": "credito", "Cartão de débito": "debito", Dinheiro: "dinheiro" };
  const centavos = valor => Math.round(valor * 100);
  const falhar = (message, code = "pedido-invalido") => { throw Object.assign(new Error(message), { code }); };

  function descontoCupom(cupom, subtotal) {
    if (!cupom || cupom.ativo === false || typeof cupom.codigo !== "string" || !cupom.codigo ||
        !Number.isFinite(cupom.valor) || cupom.valor <= 0 || subtotal < recebimento.centavos(cupom.minimo)) return 0;
    if (cupom.tipo === "fixo") return Math.min(subtotal, centavos(cupom.valor));
    return cupom.tipo === "percentual" && cupom.valor <= 100
      ? Math.round(subtotal * centavos(cupom.valor) / 10000) : 0;
  }

  function totalNoPix(subtotal, taxa) {
    const percentual = Number.isFinite(taxa) && taxa >= 0 && taxa <= 100 ? centavos(taxa) : 0;
    return Math.round(subtotal * (10000 - percentual) / 10000);
  }

  function validarItens(produtos, itens) {
    const quantidades = new Map();
    const linhas = new Set();
    return itens.map(item => {
      const produto = produtos.get(item.id);
      if (!produto || produto.ativo === false || !Number.isFinite(produto.preco) || produto.preco < 0) {
        falhar("Um produto da sacola ficou indisponível.");
      }
      if (produto.preco !== item.preco) falhar("O preço mudou. Revise a sacola.");
      const variantes = produto.variantes ?? [];
      const posicao = variantes.findIndex(v => item.vid && v.id === item.vid);
      if (variantes.length ? posicao < 0 : item.vid !== "") falhar("Uma variação da sacola ficou indisponível.");
      const variante = variantes[posicao];
      if (!Number.isSafeInteger(item.qtd) || item.qtd < 1 || item.qtd > 99) falhar("Quantidade inválida.");
      const chave = JSON.stringify([item.id, item.vid]);
      if (linhas.has(chave)) falhar("A sacola contém um item repetido.");
      linhas.add(chave);
      const qtdProduto = (quantidades.get(item.id) ?? 0) + item.qtd;
      const saldo = variante ? variante.estoque : produto.estoque;
      if (!Number.isSafeInteger(saldo) || saldo < item.qtd ||
          !Number.isSafeInteger(produto.estoque) || produto.estoque < qtdProduto) {
        falhar("Estoque insuficiente para " + produto.nome + ".");
      }
      quantidades.set(item.id, qtdProduto);
      return {
        id: item.id, vid: item.vid, nome: produto.nome, variante: variante?.nome ?? "",
        qtd: item.qtd, preco: produto.preco, posicao
      };
    });
  }

  pedidos.limiteItens = limiteItens;
  pedidos.descontoCupom = descontoCupom;
  pedidos.totalNoPix = totalNoPix;
  pedidos.criar = async (dados) => {
    const { codigo, tentativa, tipo, pagamento, cliente, endereco } = dados;
    const cupomId = dados.cupomId ?? "";
    if (!/^[A-Z0-9]{12}$/.test(codigo) || !/^[a-f0-9]{32}$/.test(tentativa) ||
        !["entrega", "retirada"].includes(tipo) || !Object.hasOwn(pagamentos, pagamento) ||
        typeof cupomId !== "string" || cupomId.includes("/") ||
        !dados.itens.length || dados.itens.length > limiteItens) falhar("Revise os dados do pedido.");
    const recibo = fs.collection("recibos").doc(codigo);
    try {
      return await fs.runTransaction(async tx => {
        const doc = await tx.get(recibo);
        if (doc.exists) {
          const anterior = doc.data();
          if (anterior.tentativa !== tentativa) falhar("O código já está em uso.");
          if (anterior.estado !== "registrado") falhar("Esta tentativa está cancelada.");
          return codigo;
        }
        const ids = [...new Set(dados.itens.map(i => i.id))];
        const refs = ids.map(id => fs.collection("produtos").doc(id));
        const [config, politica, cupomDoc, ...produtos] = await Promise.all([
          tx.get(fs.collection("configuracoes").doc("geral")),
          tipo === "entrega" ? tx.get(fretes.referencia()) : null,
          cupomId ? tx.get(fs.collection("cupons").doc(cupomId)) : null,
          ...refs.map(ref => tx.get(ref))
        ]);
        const c = { ...configuracoes.padrao(), ...config.data() };
        if ((c[tipo + "Ativa"] ?? true) !== true || (c.pagamentos?.[pagamentos[pagamento]] ?? true) !== true) {
          falhar("A forma de pagamento ou recebimento mudou. Revise o pedido.");
        }
        const itens = validarItens(new Map(produtos.map(p => [p.id, p.data()])), dados.itens);
        const subtotal = itens.reduce((soma, item) => soma + centavos(item.preco) * item.qtd, 0);
        if (subtotal < recebimento.centavos(c.pedidoMinimo)) falhar("O pedido não atingiu o valor mínimo.");
        if (tipo === "entrega" && !politica?.exists) falhar("O cálculo do frete está temporariamente indisponível.");
        const regiaoId = tipo === "entrega" ? dados.regiaoId || "" : "";
        const envio = recebimento.cotar(c, politica?.data()?.regioes || {}, tipo, regiaoId, subtotal);
        if (!envio) falhar("A região de entrega mudou. Selecione outra região.");
        const retirada = tipo === "retirada" ? dados.retirada || "" : "";
        if (tipo === "retirada") {
          const [dia, hora] = retirada.split(" ");
          if (!recebimento.horariosRetirada(c, dia).includes(hora)) falhar("Escolha um horário de retirada disponível.");
        }
        const cupom = cupomDoc?.data();
        const abatimento = descontoCupom(cupom, subtotal);
        if (cupomId && (!abatimento || cupom.codigo !== dados.cupom)) {
          falhar("O cupom mudou ou ficou indisponível. Revise a sacola.");
        }
        const liquido = subtotal - abatimento;
        const produtosComDesconto = pagamento === "Pix" ? totalNoPix(liquido, c.pixDesconto) : liquido;
        const total = produtosComDesconto + envio.valor;
        if (!Number.isSafeInteger(subtotal) || centavos(dados.total) !== total ||
            (dados.frete !== undefined && centavos(dados.frete) !== envio.valor) ||
            (dados.descontoCupom !== undefined && centavos(dados.descontoCupom) !== abatimento) ||
            (dados.descontoPix !== undefined && centavos(dados.descontoPix) !== liquido - produtosComDesconto) ||
            (dados.desconto !== undefined && centavos(dados.desconto) !== subtotal - produtosComDesconto) ||
            (dados.regiao !== undefined && dados.regiao !== envio.regiao)) {
          falhar("O valor do pedido mudou. Revise a sacola.");
        }
        const { troco } = dados;
        if (troco !== undefined && (pagamento !== "Dinheiro" || typeof troco !== "number" ||
            !Number.isSafeInteger(centavos(troco)) || troco !== centavos(troco) / 100 || centavos(troco) <= total)) {
          falhar("Informe um valor para troco maior que o total do pedido em dinheiro.");
        }
        const criadoEm = new Date().toISOString();
        const resumo = { codigo, status: "novo", tipo, criadoEm, atualizadoEm: criadoEm, total: total / 100,
          itens: itens.map(i => ({ nome: i.nome + (i.variante ? " (" + i.variante + ")" : ""), qtd: i.qtd })) };
        const pedido = { codigo, tentativa, status: "novo", tipo, criadoEm, cliente, endereco,
          retirada, regiaoId, regiao: envio.regiao, pagamento, itens,
          subtotal: subtotal / 100, desconto: (subtotal - produtosComDesconto) / 100,
          cupom: cupomId ? cupom.codigo : subtotal > produtosComDesconto ? "Pix" : "",
          ...(cupomId ? { cupomId, descontoCupom: abatimento / 100, descontoPix: (liquido - produtosComDesconto) / 100 } : {}),
          ...(troco !== undefined ? { troco } : {}),
          frete: envio.valor / 100, fretePendente: false, total: total / 100, estoqueBaixado: false, estoqueNaCriacao: false,
          registroEm: firebase.firestore.FieldValue.serverTimestamp(), resumo };

        tx.set(fs.collection("pedidos").doc(codigo), pedido);
        tx.set(fs.collection("acompanhamento").doc(codigo), resumo);
        tx.set(recibo, { codigo, tentativa, estado: "registrado" });
        return codigo;
      });
    } catch (error) {
      if (error.code !== "pedido-invalido") {
        try {
          if ((await pedidos.verificar(codigo, tentativa)).estado === "registrado") return codigo;
        } catch { /* O recibo ainda pode ser verificado no checkout. */ }
      }
      throw error;
    }
  };
})();
