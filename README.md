# FlowBoard - Trello Clone SaaS (Next.js + Express + Prisma)

Application web collaborative type Trello (Kanban) prête pour un déploiement production.

## 1) Architecture complète

```text
.
├─ apps/
│  ├─ api/                  # Backend Express + Prisma + JWT
│  │  ├─ prisma/schema.prisma
│  │  └─ src/
│  │     ├─ routes/         # auth, boards, lists, cards, notifications, activities
│  │     ├─ middleware/     # auth + gestion erreurs
│  │     ├─ services/       # permissions + activité/notifications
│  │     └─ utils/          # jwt, hash password/token
│  └─ web/                  # Frontend Next.js App Router + Tailwind + dnd-kit
│     └─ src/
│        ├─ app/            # pages login/register/boards/board-detail
│        ├─ components/     # Kanban, Card modal, Activity feed, Notifications
│        ├─ lib/            # client API + types
│        └─ store/          # auth store (Zustand)
├─ docker-compose.yml       # PostgreSQL dev local
├─ docker-compose.prod.yml  # Stack prod (postgres + api + web)
└─ package.json             # Workspaces + scripts globaux
```

## 2) Modèle de base de données (Prisma/PostgreSQL)

Le schéma est dans [`apps/api/prisma/schema.prisma`](./apps/api/prisma/schema.prisma).

Entités principales:
- `User`, `Session`
- `Board`, `BoardMember` (roles `OWNER/ADMIN/MEMBER/VIEWER`)
- `BoardList` (colonnes)
- `Card`, `CardAssignee`
- `Label`, `CardLabel`
- `Checklist`, `ChecklistItem`
- `Activity`
- `Notification`

Ce modèle couvre:
- Auth + sessions refresh token
- Collaboration multi-membres
- Permissions par rôle
- Historique d’activité
- Notifications

## 3) API backend

Base URL: `http://localhost:4000/api/v1`

Routes clés:
- Auth:
  - `POST /auth/register`
  - `POST /auth/login`
  - `POST /auth/verify-email`
  - `POST /auth/resend-verification`
  - `POST /auth/refresh`
  - `POST /auth/logout`
  - `GET /auth/me`
- Billing:
  - `POST /billing/checkout-session`
  - `POST /billing/portal-session`
  - `POST /billing/sync`
  - `POST /billing/webhook`
- Boards:
  - `GET /boards`, `POST /boards`
  - `GET/PATCH/DELETE /boards/:boardId`
  - `POST /boards/:boardId/invite`
  - `PATCH/DELETE /boards/:boardId/members/:memberId`
  - `POST /boards/:boardId/lists`
  - `POST /boards/:boardId/lists/reorder`
  - `GET/POST /boards/:boardId/labels`
- Lists:
  - `PATCH/DELETE /lists/:listId`
- Cards:
  - `GET /cards/search`
  - `POST /lists/:listId/cards`
  - `PATCH/DELETE /cards/:cardId`
  - `POST /cards/:cardId/assignees`
  - `DELETE /cards/:cardId/assignees/:userId`
  - `POST /cards/:cardId/labels`
  - `DELETE /cards/:cardId/labels/:labelId`
  - `POST /cards/:cardId/checklists`
  - `PATCH/DELETE /checklists/:checklistId`
  - `POST /checklists/:checklistId/items`
  - `PATCH/DELETE /checklist-items/:itemId`
- Collaboration:
  - `GET /boards/:boardId/activities`
  - `GET /notifications`
  - `POST /notifications/:notificationId/read`
  - `POST /notifications/read-all`

## 4) Frontend

Pages:
- `/login`, `/register`
- `/boards` (liste des boards + création)
- `/boards/[boardId]` (Kanban complet)

Composants clés:
- [`KanbanBoard`](./apps/web/src/components/kanban-board.tsx)
- [`CardModal`](./apps/web/src/components/card-modal.tsx)
- [`ActivityFeed`](./apps/web/src/components/activity-feed.tsx)
- [`NotificationsPopover`](./apps/web/src/components/notifications-popover.tsx)

## 5) Drag-and-drop

Implémenté avec `dnd-kit`:
- Reorder des listes (horizontal)
- Reorder/move des cartes (intra-liste + inter-listes)
- Stratégie de positionnement numérique (`position`) pour persister sans réindexation totale
- Synchronisation backend immédiate via API (`/boards/:id/lists/reorder`, `PATCH /cards/:id`)

## 6) Sécurité (bonnes pratiques appliquées)

- JWT access + refresh token
- Refresh stocké hashé en DB (`Session.refreshTokenHash`)
- Cookies `httpOnly`, `sameSite=lax`, `secure` en prod
- Contrôles d’accès par board et rôle (OWNER/ADMIN/MEMBER/VIEWER)
- Validation stricte `zod` sur payloads
- `helmet` + `cors` + gestion d’erreurs centralisée
- Journalisation d’activité auditable

## 7) Lancement local (étape par étape)

### Étape A - Prérequis
- Node.js 20+
- Docker Desktop

### Étape B - Variables d’environnement

Copier:
- `apps/api/.env.example` -> `apps/api/.env`
- `apps/web/.env.example` -> `apps/web/.env.local`

Pour activer l'auth GitHub et l'ajout auto des membres du repo:
- créer une OAuth App GitHub
- callback: `http://localhost:4000/api/v1/auth/github/callback`
- renseigner dans `apps/api/.env`:
  - `GITHUB_CLIENT_ID`
  - `GITHUB_CLIENT_SECRET`
  - `GITHUB_CALLBACK_URL`
  - `GITHUB_OAUTH_SCOPES` (par défaut: `read:user user:email repo`)

Pour activer les emails (validation de compte + invitation board):
- configurer dans `apps/api/.env`:
  - `SMTP_HOST`
  - `SMTP_PORT` (ex: `465`)
  - `SMTP_SECURE` (`true` pour 465)
  - `SMTP_USER`
  - `SMTP_PASS`
  - `SMTP_FROM_NAME`
  - `SMTP_FROM_EMAIL`
  - `EMAIL_VERIFICATION_TOKEN_TTL_HOURS` (ex: `24`)

Pour vendre des abonnements Pro avec Stripe:
- créer un produit/prix récurrent Stripe
- configurer dans `apps/api/.env`:
  - `STRIPE_SECRET_KEY`
  - `STRIPE_WEBHOOK_SECRET`
  - `STRIPE_PRO_PRICE_ID`
- configurer un webhook Stripe vers:
  - `POST /api/v1/billing/webhook`
- événements à envoyer:
  - `checkout.session.completed`
  - `customer.subscription.created`
  - `customer.subscription.updated`
  - `customer.subscription.deleted`

### Étape C - Base PostgreSQL

```bash
docker compose up -d
```

### Étape D - Installation + Prisma

```bash
npm install
npm run db:generate
npm run db:migrate:init
npm run db:seed
```

Comptes seed:
- `owner@demo.com` / `Demo1234!`
  - plan `Pro` actif
- `member@demo.com` / `Demo1234!`
  - plan `Free`

### Étape E - Démarrage

```bash
npm run dev
```

- Web: `http://localhost:3000`
- API: `http://localhost:4000/api/v1/health`

## 8) Déploiement production

### Option Docker (self-hosted)

```bash
set JWT_ACCESS_SECRET=change-me-super-secret
set JWT_REFRESH_SECRET=change-me-super-secret-2
docker compose -f docker-compose.prod.yml up --build -d
```

Puis exécuter les migrations:

```bash
docker compose -f docker-compose.prod.yml exec api npx prisma migrate deploy
```

### Option Vercel + Railway

- Déployer `apps/web` sur Vercel (`NEXT_PUBLIC_API_URL` vers API publique)
- Déployer `apps/api` sur Railway (PostgreSQL managé)
- Exécuter `prisma migrate deploy` au release
- Configurer CORS `WEB_ORIGIN` avec l’URL Vercel

## 9) Validation effectuée

- `npm run lint` OK
- `npm run build` OK

Projet prêt pour itération produit et mise en production.

## 10) Dépannage rapide

- Si le login affiche `Failed to fetch`:
  - Vérifier que l'API répond: `http://localhost:4000/api/v1/health`
  - Lancer le projet complet: `npm run dev`
- Si `npm run dev` échoue avec `@esbuild/win32-x64 could not be found`:
  - Exécuter: `npm install -D esbuild`
  - Relancer: `npm run dev`

## 11) GitHub Login + Sync repo members

- Sur login/inscription, utiliser `Continuer avec GitHub`.
- L'option GitHub est visible uniquement avec un abonnement Pro actif.
- À la création du board:
  - cocher `Activer GitHub pour ce board`
  - saisir `owner/repo`
- Le backend ajoute automatiquement les collaborateurs GitHub du repo comme membres du board.

## 13) Billing Pro + GitHub

- Le plan Pro débloque l'option GitHub sur la page `Boards`.
- Sans abonnement Pro actif:
  - l'option GitHub n'est plus affichée dans la création de board
  - les boutons de synchronisation GitHub sont masqués
  - les actions locales restent possibles, mais la synchro GitHub est refusée côté API
- Après paiement Stripe:
  - retour utilisateur sur `Boards`
  - synchronisation de l'état d'abonnement
  - l'accès GitHub est activé automatiquement

## 12) Emails transactionnels

- Après inscription par email/mot de passe:
  - un email de confirmation est envoyé
  - la connexion est bloquée tant que l'email n'est pas vérifié
- Lien de validation:
  - page web: `/verify-email?token=...`
  - endpoint API: `POST /auth/verify-email`
- Si besoin:
  - endpoint de renvoi: `POST /auth/resend-verification`
- Lors d'une invitation board:
  - un email est envoyé au membre ajouté avec un lien direct vers le board
