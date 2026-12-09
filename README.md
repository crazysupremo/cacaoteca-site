# Lary Cakes — site de doces artesanais

Site em português, espanhol e inglês com trufas e bolos no pote.
Os dados (preços, sabores, contactos, assinantes) ficam guardados no **Turso**.
O servidor corre no **Render**.

## Variáveis de ambiente (no Render)

| Nome | O que é |
|---|---|
| `TURSO_DATABASE_URL` | URL da base no Turso (começa com `libsql://`) |
| `TURSO_AUTH_TOKEN` | Token da base no Turso |
| `SETUP_CODE` | Código de convite para criar a conta de administrador (8 ou mais caracteres) |
| `SESSION_SECRET` | Texto aleatório comprido |

Nunca ponha estes valores no GitHub.

## Render

- Build command: `npm install`
- Start command: `npm start`

## Painel de administração

Abra `https://SEU-SITE.onrender.com/#admin` ou clique em "Admin" no rodapé.

No painel há separadores: **Doces e preços** (categorias, doces, preço de cada um, desenho e cor), **Contato**, **Assinantes** e **Conta**.

Na primeira vez aparece "Criar conta de administrador": e-mail, senha e o código de convite (`SETUP_CODE`).
Depois de criada a conta, o cadastro fecha e passa a aparecer só "Entrar".

## Editar o código

O código legível está em `src/index.html`. O ficheiro `public/index.html` é gerado e comprimido (para ficar difícil de ler no F12).
Depois de mudar `src/index.html`, corra `npm install` e `npm run build`, e envie os dois ficheiros.
