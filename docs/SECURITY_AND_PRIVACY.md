# Planetário Estúdio — segurança, anamnese e privacidade

## 1. Duas áreas, uma base privada

O GitHub Pages publica HTML/CSS/JS para todos. O [lista-queeridas](https://github.com/MaximusGugu/lista-queeridas/blob/main/firestore.rules) inspira a separação entre **área privada de administração** e **entrada pública de formulário**. O Planetário usa regras próprias: o formulário é alcançável por URL, mas **não é anônimo**. Cliente precisa entrar com Google e obter um vínculo autorizado ao próprio cadastro, por índice único do e-mail verificado ou autocadastro. Firebase Authentication identifica a conta; [Firestore Security Rules](https://firebase.google.com/docs/firestore/security/overview) autorizam cada leitura/gravação. Esconder menus não protege dados.

| Ação | Proprietário Google autorizado | Cliente Google vinculado | Pendente/outro UID/visitante |
|---|---|---|---|
| Clientes, projetos, agenda, financeiro e estoque | Ler/gravar | Negado | Negado |
| Cadastro e vínculo | Ler todos os clientes | Reivindicar índice único do próprio e-mail Google ou criar o próprio perfil | Visitante negado |
| Solicitação/modelo de anamnese | Configurar e revisar | Criar/ler somente solicitação inicial própria e modelo publicado | Negado |
| Respostas e aceite | Ler; não sobrescrever submissão assinada | Criar uma vez para a própria solicitação; ler própria cópia | Negado |
| Fotos/arquivos da fase 5 | Ler/gravar | Negado por padrão | Negado |

## 2. Vínculo Google → cliente

Login usa provedor Google via [Firebase Auth](https://firebase.google.com/docs/auth/web/google-signin). Verificar `email_verified`, provedor Google e UID. `planetariomkt@gmail.com` é a única conta administrativa; todas as demais são clientes. Um índice hash de e-mail permite localizar automaticamente um cadastro único. Sem correspondência, a pessoa cria o próprio perfil. Não vincular por nome, e-mail digitado no formulário ou posse do link.

Configurar domínio GitHub Pages no Auth e OAuth próprio do Planetário Estúdio; não reutilizar o client ID do outro app. Proteger conta do proprietário e console Google com MFA. Configuração web Firebase pode ser pública; credenciais de serviço, tokens de sessão e dados de clientes não entram no Git ou build.

## 3. Regras Firestore e integridade

- Começar com **deny all**. A regra administrativa exige diretamente a conta Google verificada `planetariomkt@gmail.com`; qualquer outro e-mail recebe apenas as permissões limitadas de cliente. Não usar `request.auth != null` como autorização geral.
- Cliente só pode reivindicar um índice correspondente ao próprio e-mail Google verificado ou criar o próprio cadastro com campos estritamente validados. A criação de `clientAccess` precisa ocorrer na mesma operação autorizada; projetos e modelos continuam bloqueados.
- A solicitação inicial `anamneseRequests/initial_{uid}` é criada pelo próprio cliente somente depois do vínculo ativo e usa exclusivamente o modelo indicado em `portalSettings`. Cliente só faz `get` quando `clientAccess/{uid}` aponta ao mesmo `clientId` e `assignedUid == uid`. Link sozinho não autoriza.
- Submissão `anamneseSubmissions/{requestId}` aceita **create somente uma vez**, pelo UID vinculado, com `clientId`, `projectId`, versão e pedido coerentes. Regras limitam chaves/tipos/tamanho e exigem `signedAt == request.time`; `update`/`delete` do cliente são negados. O proprietário registra revisão em documento separado, sem editar a resposta assinada.
- A ação final exige login Google recente. O app solicita reautenticação antes de “Concordo e assino”; regras devem conferir `auth_time` recente, com teste no emulador. O token do usuário é validado pelo Firebase nas regras, e o horário de assinatura vem do servidor. Sessão velha ou rede indisponível impedem confirmar.
- Templates publicados são versionados e imutáveis; a submissão referencia o template exato e guarda escolhas separadas. Regras conferem que versão e pedido coincidem. A cópia combina submissão e texto desse template. Não armazenar senha, token OAuth ou foto de documento de identidade como substituto de validação jurídica.

## 4. O que a “assinatura” registra

Guardar UID Firebase, email Google verificado, método de login, momento de autenticação, horário de envio do servidor, solicitação, `clientId`, respostas, ID/versão do termo imutável e aceite explícito. Gerar cópia imprimível que reúna respostas e texto daquela versão para cliente e estúdio. Autorização de uso de imagem é escolha separada, opcional e não pré-marcada. Registrar eventual revogação posterior sem apagar o aceite histórico.

Esse processo documenta um **aceite eletrônico associado a uma conta Google**. Login não comprova sozinho identidade civil, autoria incontestável ou assinatura qualificada. A [MP 2.200-2/2001, art. 10, §2º](https://www.gov.br/iti/pt-br/acesso-a-informacao/perguntas-frequentes/certificacao-digital) admite outros meios de comprovação de autoria/integridade sob condições; um profissional jurídico deve avaliar o termo e a prova adequada para o caso concreto antes do uso real. Se for exigida modalidade mais forte, integrar provedor apropriado ou mudar o fluxo antes do lançamento.

## 5. LGPD, retenção e operação

Respostas de saúde são dados pessoais sensíveis pela [LGPD](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm). Definir finalidade, hipótese do art. 11, aviso de privacidade, perguntas mínimas, prazo de guarda, acesso/correção/exclusão e tratamento de menores antes de publicar o formulário. Não copiar respostas para observações gerais, analytics, logs ou URL. Proprietário revisa ficha por finalidade de atendimento; cliente vê somente a própria. A [Anvisa](https://www.gov.br/anvisa/pt-br/assuntos/servicosdesaude/saloes-tatuagens-creches/tatuagem-e-piercing) indica que exigências sanitárias de tatuagem podem ser estaduais/municipais; validar localmente.

Backup JSON de saúde deve ser separado ou claramente identificado, guardado pelo proprietário em local protegido. Testar exportação e restauração em projeto isolado **antes da primeira anamnese real**. Fotos da fase 5 ficam em Firebase Storage privado, sem URL permanente; [Storage exige Blaze](https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024).

## 6. Testes mínimos para lançamento

No Emulator Suite: proprietário lê e revisa; cliente A só acessa cadastro público, portal, pedido e submissão próprios; cliente B, conta não Google e visitante são negados. Testar autocadastro com diferentes e-mails, dupla submissão, template trocado, `clientId` forjado, texto alterado, timestamp falso, sessão antiga e perda de conexão. Em E2E móvel, confirmar login, cadastro, formulário, aceite e cópia. Validar que o artefato GitHub Pages e logs não contêm saúde ou credenciais.
