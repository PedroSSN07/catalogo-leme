# Contrato Firestore (ambiente isolado)

Requisitos: Node 20 ou 22, JDK 21 e acesso ao npm/servidor de download do emulador. Na pasta `tests/firestore`, executar `npm install` e `npm test`. O comando inicia somente o emulador, no projeto fictício `demo-leme-contract`, porta 8085. O teste recusa execução sem `FIRESTORE_EMULATOR_HOST`. Use somente o projeto isolado dos testes. O emulador carrega as regras diretamente de `firestore.rules`.

Os testes exercitam o motor real de regras do Firestore, incluindo a transação da vitrine no plano Spark, baixa por produto ou variação, bloqueio de alterações de estoque avulsas, privacidade e devolução de estoque no cancelamento. Os testes de `catalog-live.test.cjs` exercitam também a interface com um Firestore simulado.

## Contrato

- `administradores/{uid}`: lista privada de admins. Somente um operador do console ou um servidor com IAM pode gerenciar esses documentos. O emulador usa contas fictícias para testar concessão e revogação de acesso.
- `pedidos/{codigo}`: privado; contém `tentativa` hexadecimal aleatória de 128 bits e `resumo`, a projeção exata do documento público.
- `acompanhamento/{codigo}`: somente `codigo,status,tipo,criadoEm,atualizadoEm,total,itens`. Cada item permite somente `nome,qtd`. De 1 a 50 itens. Nenhum campo do cliente.
- `recibos/{codigo}`: somente `codigo,tentativa,estado`; imutável. O estado `registrado` exige que os três documentos não existissem e existam juntos após a escrita, com conteúdo correspondente. Uma tentativa repetida deve consultar o recibo e comparar o token, sem sobrescrever documentos. O estado `cancelado` pode ser criado sem pedido/acompanhamento somente quando ambos continuam ausentes após a escrita; impede definitivamente uma gravação atrasada daquele código. Não é prova de registro. Um recibo cancelado não pode ser alterado nem apagado pelo administrador.
- `reservasEstoque/{tentativa}`: histórico privado de baixas feitas pelo checkout anterior. Pedidos novos não escrevem nessa coleção. O painel registra as novas baixas em `movimentos` ao confirmar o pedido.
- O token no recibo é público: identifica a tentativa, não autentica uma pessoa. O código compartilhável permite ler o resumo. Não registrar PII em códigos, tokens, nomes de produtos ou datas. Tipos/whitelists não identificam semanticamente dados pessoais inseridos deliberadamente em campos de texto.
- Administrador mantém `pedido.resumo` e o documento público sincronizados. Atualização de resumo valida novamente todos os campos; não usar merge, pois preserva dados legados.

## Saneamento legado — preparação, sem execução em produção

1. Antes de publicar o novo cliente ou regras, agendar manutenção e exportar backup privado de Firestore com acesso restrito. Inventariar somente via conta administrativa os IDs de pedidos e acompanhamentos. Nunca salvar PII em logs de inspeção.
2. Em ambiente isolado, reconstruir cada resumo exclusivamente do pedido privado: código, status, modalidade, datas ISO, total e itens projetados em `{nome,qtd}`; não copiar campos arbitrários do resumo anterior. Investigar registros sem pedido privado; não legitimar acompanhamentos órfãos.
3. Para cada pedido, usar batch administrativo com substituição integral do acompanhamento (`set` sem merge) e atualização de `pedido.resumo` para o mesmo mapa. Preservar todos os demais dados privados. Validar a forma completa de todos os itens e todos os documentos, inclusive os que nunca recebem mudança de status.
4. Pedidos legados não devem receber recibos falsos para tentativas desconhecidas. O recibo serve apenas para novas tentativas criadas atomicamente. A atualização administrativa permite criar/reparar resumo de pedido legado existente sem recibo.
5. Comparar a lista de chaves de todos os resumos com a whitelist e checar cada item. Confirmar que nome, telefone, endereço, e-mail, CPF e observações não permanecem no documento público. Publicar regras não apaga nem oculta campos de documentos antigos; a limpeza integral é pré-condição de privacidade.
6. Repetir a matriz do emulador e revisar o resultado antes de solicitar autorização separada para manutenção, saneamento e publicação. Nenhuma dessas operações de produção foi executada por este trabalho.

O checkout valida o preço, a disponibilidade e o saldo de cada item, sem modificar produtos. A confirmação revalida o estoque em uma transação administrativa. Resumos legados de até 50 itens continuam disponíveis para leitura e para atualizações administrativas. A recuperação da tentativa guarda somente o código, o token e os itens da sacola no armazenamento da sessão.
