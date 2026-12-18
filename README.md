# Planetário Estúdio

Aplicativo pessoal para clientes, projetos, agenda, anamnese com login Google, orçamentos, caixa e estoque. O frontend roda localmente com Vite e é publicado pelo GitHub Pages. Os dados ficam no Firebase Auth/Firestore. Fotos e arquivos ficam para uma fase posterior.

## Rodar localmente

Requisitos: Node.js 22 ou superior, npm e um projeto Firebase próprio.

1. `npm install`
2. Copie `.env.example` para `.env.local` e preencha os valores do aplicativo Web do Firebase. Use `VITE_OWNER_EMAIL=planetariomkt@gmail.com`.
3. `npm run dev` e abra `http://localhost:5173`.

O app não mostra dados sem a configuração. O arquivo `.env.local` não entra no Git. A configuração Web do Firebase pode aparecer no frontend; nenhuma chave de conta de serviço deve ser colocada ali.

## Configurar Firebase e Google

1. Entre em [Firebase Console](https://console.firebase.google.com/) com a conta que administrará o projeto. Crie o projeto **Planetário Estúdio** e registre um aplicativo **Web**. Copie os campos `apiKey`, `authDomain`, `projectId`, `appId` e `messagingSenderId` para `.env.local` com os nomes de `.env.example`.
2. Em **Authentication → Sign-in method**, ative **Google** e defina o email de suporte solicitado. Em **Authentication → Settings → Authorized domains**, adicione `localhost`. Projetos criados após abril de 2025 não incluem `localhost` automaticamente. Para usar o Pages, adicione também `planetarioestudio.github.io`.
3. Em **Firestore Database**, crie o banco `(default)` em **Production mode** e escolha a região antes de salvar. O modo de produção começa bloqueado.
4. Instale/deixe disponível o Firebase CLI, entre com `npx firebase login`, e publique as regras deste repositório: `npx firebase deploy --only firestore:rules,firestore:indexes --project SEU_PROJECT_ID`. Confira no Console que as regras publicadas correspondem a `firestore.rules` **antes** de usar o app.
5. Inicie o app e entre com `planetariomkt@gmail.com`. Essa é a única conta Google com acesso administrativo. Qualquer outra conta Google verificada entra como cliente e pode concluir o próprio cadastro pelos links públicos.
6. Publique perguntas e termos revisados em **Anamnese**. Para clientes que já existiam antes do portal, use **Configurações → Sincronizar dados existentes** depois de baixar o backup. Novos clientes não dependem dessa sincronização.
7. Em **Agenda**, crie os horários disponíveis, defina quantas vagas cada um aceita e compartilhe `https://planetarioestudio.github.io/app/#/agendar`. A página pública mostra somente horários ativos com vaga; os pedidos ficam pendentes na Agenda até serem confirmados, movidos, recusados ou cancelados.
8. Compartilhe `https://planetarioestudio.github.io/app/#/anamnese` para a anamnese. A pessoa entra com Google; se o e-mail já pertencer a um cliente único, o perfil é identificado automaticamente. Caso contrário, ela conclui o cadastro e segue para o formulário. A ficha assinada aparece dentro do perfil do cliente e o cliente reautentica com Google ao acionar **Concordo e assino**.

O formulário público de agendamento aceita dados sem login e usa uma transação para não exceder a quantidade de vagas. Antes de divulgar amplamente, habilite o Firebase App Check para reduzir automações abusivas e publique as regras atualizadas do Firestore.

**Antes de dados reais de saúde:** valide termos, perguntas, retenção, menores e exigências locais; teste regras com duas contas distintas; exporte um backup e ensaie a restauração em projeto isolado. O login Google registra um aceite eletrônico associado à conta, sem substituir avaliação jurídica da assinatura.

## Verificações

- `npm run typecheck`
- `npm run lint`
- `npm test`
- `npm run build`
- `npm run firebase:rules:test` (requer Java 21 e Emulator Suite)

## Backups

Baixe o JSON em **Configurações** e guarde fora do Git. Para restaurar, use um ambiente local com `firebase-admin` e credenciais administrativas em arquivo protegido:

```powershell
$env:GOOGLE_APPLICATION_CREDENTIALS='C:\caminho\seguro\firebase-admin-key.json'
npm run backup:restore -- --file backups\planetario-backup.json --project SEU_PROJECT_ID
npm run backup:restore -- --file backups\planetario-backup.json --project SEU_PROJECT_ID --confirm SEU_PROJECT_ID
```

O primeiro comando só mostra a prévia. A restauração recusa banco com registros existentes. Para ensaiar em outro projeto vazio, acrescente `--allow-different-project` ao comando confirmado. Contas Auth não são recriadas pelo backup; num projeto diferente, os UIDs de clientes precisarão ser vinculados novamente. Nunca envie o arquivo de credenciais ou backup ao GitHub.

## GitHub Pages

O workflow `.github/workflows/pages.yml` constrói o site quando o repositório receber um push na `main`. Configure no GitHub **Settings → Secrets and variables → Actions → Variables** os campos `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_PROJECT_ID`, `FIREBASE_APP_ID` e `FIREBASE_MESSAGING_SENDER_ID`. Em **Settings → Pages**, selecione **GitHub Actions**. A URL do app será `https://planetarioestudio.github.io/app/`. O Firebase precisa autorizar `planetarioestudio.github.io` para login. Na conta GitHub Free, o Pages exige repositório público. Publique regras Firestore antes de compartilhar a URL com clientes.

### Ordem de lançamento do portal

1. Execute `npm run firebase:rules:test` no emulador e publique primeiro regras e índices: `npx firebase deploy --only firestore:rules,firestore:indexes --project planetario-estudio`.
2. Publique o app via push na `main`. O cadastro permanece indisponível até a ativação no painel.
3. Confirme que `planetarioestudio.github.io` está nos domínios autorizados do Firebase Authentication. Se houver clientes antigos, baixe o backup em **Configurações**, revise os e-mails e use **Sincronizar dados existentes**.
4. Com uma segunda conta Google, teste no site e no celular: cadastro, anamnese inicial, projetos, pagamentos, devolução e anulação. Só então compartilhe o link com clientes.
