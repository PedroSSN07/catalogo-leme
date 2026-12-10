(() => {
  const diaMs = 86400000;
  const fuso = 3 * 60 * 60 * 1000; // Horário de Fortaleza, UTC−3.
  const isoDia = ms => new Date(ms).toISOString().slice(0, 10);
  const centavos = valor => Math.round((Number.isFinite(valor) && valor > 0 ? valor : 0) * 100);
  const minutos = hora => {
    const [h, m] = hora.split(":").map(Number);
    return h * 60 + m;
  };
  const hhmm = minuto => [Math.floor(minuto / 60), minuto % 60].map(n => String(n).padStart(2, "0")).join(":");

  function limitesRetirada(c, agora = Date.now()) {
    const hoje = Math.floor((agora - fuso) / diaMs) * diaMs;
    return {
      min: isoDia(hoje + c.retiradaAntecedenciaDias * diaMs),
      max: isoDia(hoje + c.retiradaMaxDias * diaMs)
    };
  }

  function horariosRetirada(c, data, agora = Date.now()) {
    const { min, max } = limitesRetirada(c, agora);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || data < min || data > max) return [];
    const dia = Date.parse(data + "T00:00:00Z");
    if (!Number.isFinite(dia) || isoDia(dia) !== data || !c.retiradaDias.includes(new Date(dia).getUTCDay())) return [];
    const janela = [];
    const inicio = minutos(c.retiradaHoraInicio), fim = minutos(c.retiradaHoraFim), intervalo = c.retiradaIntervalo;
    if (!Number.isInteger(intervalo) || intervalo < 1 || inicio < 0 || fim > 1439) return janela;
    for (let minuto = inicio; minuto <= fim; minuto += intervalo) {
      if (dia + fuso + minuto * 60000 >= agora) janela.push(hhmm(minuto));
    }
    return janela;
  }

  function cotar(c, regioes, tipo, regiaoId, subtotal) {
    if (tipo !== "entrega") return { valor: 0, regiao: "" };
    const temRegioes = Object.keys(regioes).length > 0;
    if (temRegioes ? !Object.hasOwn(regioes, regiaoId) : Boolean(regiaoId)) return null;
    const zona = temRegioes ? regioes[regiaoId] : null;
    const gratis = centavos(c.freteGratisAcima);
    const valor = gratis > 0 && subtotal >= gratis ? 0 : centavos(zona?.valor ?? c.taxaEntrega);
    return { valor, regiao: zona?.nome ?? "", prazo: zona?.prazo ?? "" };
  }

  window.DB.recebimento = { centavos, limitesRetirada, horariosRetirada, cotar };
})();
