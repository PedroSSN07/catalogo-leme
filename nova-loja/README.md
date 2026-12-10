# Painel administrativo da LEME

- Loja principal: [`../index.html`](../index.html)
- Painel: [`admin.html`](admin.html)
- Acompanhamento de pedidos: [`acompanhar.html`](acompanhar.html)

Abra a raiz pelo Live Server para servir os arquivos na mesma origem. O painel, a vitrine e o provador compartilham a configuração de `firebase-config.js`. O catálogo da LEME lê produtos e categorias do Firestore. A sacola registra o pedido como novo no Firestore e mostra o código de acompanhamento antes de oferecer a conversa de confirmação pelo WhatsApp. Os orçamentos de personalização, inclusive os do provador, continuam pelo WhatsApp.

Em **Configurações → Entrega e retirada**, defina o pedido mínimo, a taxa padrão, o valor para frete grátis e os horários de retirada em Fortaleza. O mínimo e o frete grátis usam o subtotal dos produtos antes do desconto. O Pix desconta apenas dos produtos. O frete específico de uma região ativa tem prioridade sobre a taxa padrão, e a retirada não cobra frete. Após atualizar o painel, entre nele para disponibilizar ao catálogo as regiões de entrega já cadastradas.

## Estoque dos pedidos online

A sacola usa uma transação do Cloud Firestore no plano gratuito Spark para registrar juntos o pedido, o acompanhamento e o recibo. As regras verificam preços, quantidades e disponibilidade. O estoque é baixado quando o painel confirma o pedido. Se o saldo mudar entre o registro e a confirmação, o painel mantém o pedido como estava e informa que falta estoque.

Cada pedido comporta até quatro linhas de produtos ou variações diferentes. Cancelar um pedido confirmado devolve as unidades. Para pedidos com estoque já baixado pelo fluxo anterior, a confirmação reaproveita a baixa existente. O histórico de movimentações inclui essas baixas anteriores.

O arquivo [`firestore.rules`](firestore.rules) é a fonte única das regras do Firestore. Publique a vitrine, o painel e as regras atualizadas na mesma entrega. A partir de `nova-loja`, use `firebase deploy --only firestore:rules --project ID_DO_PROJETO`. Após a publicação, quem tiver uma aba antiga da vitrine aberta precisa recarregá-la antes de enviar pedidos.

## Login

O Firebase Authentication valida o e-mail e a senha. Depois de três erros de credenciais, o formulário espera 5 segundos. Cada novo grupo de três erros acrescenta 5 segundos à próxima espera. Um login bem-sucedido zera a contagem. O navegador guarda apenas a contagem e o prazo da espera, sem armazenar a senha nessa função. Esse controle cobre o formulário neste navegador; a autenticação e a autorização continuam no Firebase e nas regras do Firestore.

### Admins no Firestore

Antes de publicar as regras, crie a coleção privada `administradores` no banco padrão do mesmo projeto Firebase. Em **Authentication → Usuários**, copie o UID de cada conta que deve ter acesso. Em **Firestore Database → Dados**, crie um documento em `administradores` cujo ID seja esse UID. Use um campo descritivo, como `papel` do tipo string com valor `admin`. A existência do documento concede o acesso. Para revogar, exclua só o documento da conta correspondente.

Confira que a conta responsável pela loja está cadastrada antes da publicação. O painel e o catálogo não leem nem modificam a coleção diretamente. A manutenção dos acessos é feita no console do Firebase por uma conta com permissão no projeto.

Teste local do intervalo: `node --test nova-loja/tests/admin-login-cooldown.test.cjs`, a partir da raiz. Para testar as regras com o emulador, veja [tests/firestore/README.md](tests/firestore/README.md).
