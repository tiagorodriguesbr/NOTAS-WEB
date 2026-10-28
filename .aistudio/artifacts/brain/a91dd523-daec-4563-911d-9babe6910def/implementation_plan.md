# Implantação no Firebase: Substituição pelo Projeto Planilha Fiscal & CMV

Guia passo a passo para baixar o código atualizado no VS Code, vincular ao seu projeto existente **StockCrepelocks** no Firebase e publicar o site no **Firebase Hosting** com banco de dados Firestore.

---

### Decisões Confirmadas & Resumo

> [!IMPORTANT]
> - **Ambiente de Trabalho**: VS Code no seu computador local, com o código integrado ao seu GitHub.
> - **Projeto Firebase de Destino**: `StockCrepelocks` (substituindo a versão antiga pela nova Planilha Fiscal Multilojas).
> - **Serviços Ativados**: Firebase Hosting (hospedagem rápida do site), Cloud Firestore (banco de dados em tempo real) e Firebase Authentication (Login Google).

---

## 1. Visão Geral da Arquitetura de Implantação

O aplicativo foi construído com **React 19 + Vite + Tailwind CSS** e exporta uma pasta de produção otimizada chamada `dist/`. O Firebase Hosting receberá essa pasta e servirá o site na web com certificado SSL automático e HTTPS.

```
┌───────────────────────────────────────────────────────────────┐
│               FLUXO DE IMPLANTAÇÃO NO FIREBASE                │
└───────────────────────────────────────────────────────────────┘

 [ GitHub / VS Code ] ────>  npm run build  ────>  Pasta dist/
                                                        │
                                                        ▼
 [ Firebase CLI ]     ────>  firebase deploy ────> [ Firebase Hosting ]
                                                        │
                                                        ▼
                                             Site no ar (HTTPS)
                                             Conectado ao Firestore
```

---

## 2. Passo a Passo de Execução

### Passo 1: Abrir o Projeto no VS Code
1. Abra o **VS Code** no seu computador.
2. Abra a pasta do repositório clonado do GitHub onde está o seu projeto.
3. Abra o terminal integrado do VS Code (`Ctrl + ~` ou menu *Terminal -> Novo Terminal*).
4. Certifique-se de que todas as dependências estão instaladas executando:
   ```bash
   npm install
   ```

---

### Passo 2: Registrar o App no Console do Firebase (Projeto StockCrepelocks)
1. Acesse o [Console do Firebase](https://console.firebase.google.com/) e selecione o seu projeto **StockCrepelocks**.
2. Na tela inicial do projeto, clique no ícone da engrenagem ⚙️ (*Configurações do projeto*).
3. Na aba **Geral**, desça até a seção **Seus aplicativos**:
   - Se ainda não tiver um aplicativo Web cadastrado, clique no ícone **Web (</>)**.
   - Digite o nome (ex: `Planilha Fiscal Multilojas`).
   - Marque a caixa **"Configurar também o Firebase Hosting para este aplicativo"**.
   - Clique em **Registrar aplicativo**.
4. O Firebase exibirá um bloco de código com o objeto `firebaseConfig` contendo:
   - `apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`.

---

### Passo 3: Adicionar a Configuração do SDK no seu Projeto
No VS Code, o arquivo de conexão `firebase-applet-config.json` na raiz do projeto (ou o arquivo `src/services/firebase.ts`) deve conter as credenciais do seu projeto `StockCrepelocks`:

```json
{
  "projectId": "SEU_PROJECT_ID_STOCKCREPELOCKS",
  "appId": "SEU_APP_ID",
  "apiKey": "SUA_API_KEY",
  "authDomain": "SEU_PROJECT_ID_STOCKCREPELOCKS.firebaseapp.com",
  "firestoreDatabaseId": "(default)",
  "storageBucket": "SEU_PROJECT_ID_STOCKCREPELOCKS.firebasestorage.app",
  "messagingSenderId": "SEU_MESSAGING_SENDER_ID"
}
```

> [!NOTE]
> No Console do Firebase, certifique-se de que o **Firestore Database** está ativado no menu lateral esquerdo e que a autenticação **Google** está ativada em *Authentication -> Sign-in method*.

---

### Passo 4: Instalar e Fazer Login na CLI do Firebase
No terminal do VS Code, execute:

1. **Instalar a ferramenta do Firebase** (caso ainda não tenha):
   ```bash
   npm install -g firebase-tools
   ```
2. **Conectar sua conta Google do Firebase**:
   ```bash
   firebase login
   ```
   *(Uma janela do navegador será aberta para você aprovar o acesso à sua conta).*

3. **Vincular a pasta ao projeto StockCrepelocks**:
   ```bash
   firebase use --add
   ```
   - Escolha o projeto **StockCrepelocks** na lista que aparecer.
   - Dê um apelido (pode ser `default`).

---

### Passo 5: Arquivo de Configuração do Firebase Hosting (`firebase.json`)
Certifique-se de que o arquivo `firebase.json` exista na raiz do projeto com o seguinte conteúdo para suportar SPA (Single Page Application):

```json
{
  "hosting": {
    "public": "dist",
    "ignore": [
      "firebase.json",
      "**/.*",
      "**/node_modules/**"
    ],
    "rewrites": [
      {
        "source": "**",
        "destination": "/index.html"
      }
    ]
  },
  "firestore": {
    "rules": "firestore.rules"
  }
}
```

---

### Passo 6: Gerar a Versão de Produção e Implantar (Deploy)
No terminal do VS Code, execute apenas estes dois comandos:

1. **Gerar os arquivos otimizados:**
   ```bash
   npm run build
   ```
2. **Publicar no Firebase Hosting e atualizar as regras de segurança do Firestore:**
   ```bash
   firebase deploy
   ```

Ao finalizar, o terminal exibirá:
```
✔ Deploy complete!
Hosting URL: https://stockcrepelocks.web.app
```

Basta clicar no link exibido para acessar o sistema no ar funcionando 100% com todas as lojas, leitor de código de barras, prevenção de duplicidade, cálculo de CMV e exportação em PDF!
