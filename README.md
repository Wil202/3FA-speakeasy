# 3FA Speakeasy

> Application web d'authentification à **triple facteur (3FA)** — Projet Bachelor 3

[![Node.js](https://img.shields.io/badge/Node.js-v18+-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![Express](https://img.shields.io/badge/Express-v5-000000?style=flat-square&logo=express&logoColor=white)](https://expressjs.com)
[![Jest](https://img.shields.io/badge/Tests-Jest-C21325?style=flat-square&logo=jest&logoColor=white)](https://jestjs.io)
[![Docker](https://img.shields.io/badge/Docker-ready-2496ED?style=flat-square&logo=docker&logoColor=white)](https://docker.com)
[![License](https://img.shields.io/badge/Licence-ISC-blue?style=flat-square)](LICENSE)

---

## Sommaire

- [Présentation](#présentation)
- [Les 3 facteurs d'authentification](#les-3-facteurs-dauthentification)
- [Architecture du projet](#architecture-du-projet)
- [Prérequis](#prérequis)
- [Installation](#installation)
- [Lancement](#lancement)
- [Docker](#docker)
- [Structure du projet](#structure-du-projet)
- [API — Endpoints](#api--endpoints)
- [Flux complets](#flux-complets)
- [Système SIEM](#système-siem)
- [Tests](#tests)
- [Base de données](#base-de-données)
- [Logs](#logs)
- [Variables d'environnement](#variables-denvironnement)
- [Sécurité](#sécurité)
- [Technologies](#technologies)
- [Auteur](#auteur)

---

## Présentation

L'authentification classique par mot de passe seul ne suffit plus face aux attaques modernes — brute-force, phishing, fuites de bases de données qui sont en évolution exponentielle. Ce projet implémente une authentification à **3 facteurs indépendants** : même si un facteur est compromis, les deux autres protègent le compte de l'utilisateur.

L'application est une **Single Page Application (SPA)** sans framework frontend — HTML/CSS/JS pur côté client, Node.js/Express côté serveur. Elle intègre également un **système SIEM** (Security Information and Event Management) léger pour détecter les comportements suspects en temps réel.

### Fonctionnalités clés

- Authentification séquentielle en 3 étapes indépendantes
- Hachage bcrypt pour les mots de passe **et** le schéma de points
- Code OTP TOTP compatible Google Authenticator / Authy
- Grille de points 3×3 — mot de passe gestuel unique
- Détection d'intrusion (SIEM) avec règles configurables
- Système de logs Winston — terminal + fichier persistant
- Interface de visualisation des logs en temps réel
- Déploiement Docker ready

---

## Les 3 facteurs d'authentification

### Facteur 1 — Mot de passe `(ce que tu sais)`

Le mot de passe est haché avec **bcrypt** avant d'être stocké. bcrypt est un algorithme intentionnellement lent qui intègre un salt aléatoire à chaque hash, le rendant résistant aux attaques par rainbow table et brute-force.

```
Mot de passe brut  →  bcrypt.hash(password, saltRounds)  →  $2b$08$xyz...
```

À la connexion, `bcrypt.compare()` recalcule et compare — le mot de passe en clair n'est **jamais stocké**.

---

### Facteur 2 — Code OTP TOTP `(ce que tu possèdes)`

Basé sur le standard **TOTP (Time-based One-Time Password)** via la bibliothèque Speakeasy qui est une librairie compatible à Google Authentificator.

```
Inscription                          Connexion
─────────────────────────────        ──────────────────────────────
1. Serveur génère secret base32  →   1. App mobile lit l'horloge
2. Encode en URL otpauth://      →   2. Calcule HMAC-SHA1(secret, time/30)
3. Affiche QR code               →   3. Génère code 6 chiffres
4. Utilisateur scanne avec app   →   4. speakeasy.totp.verify() ± 30s
```

- Le code change toutes les **30 secondes**
- `window: 1` tolère ±30 secondes de décalage d'horloge
- Compatible **Google Authenticator**, **Authy**, **Microsoft Authenticator**

---

### Facteur 3 — Schéma de points `(ce que tu es)`

Une grille de 9 points (3×3) sur laquelle l'utilisateur clique dans un ordre précis — similaire au schéma de déverrouillage Android, mais haché côté serveur.

```
┌───┬───┬───┐
│ 0 │ 1 │ 2 │
├───┼───┼───┤    Exemple de séquence : [0, 4, 8, 5, 2]
│ 3 │ 4 │ 5 │    → normalisée en string : "0-4-8-5-2"
├───┼───┼───┤    → hachée avec bcrypt et stockée
│ 6 │ 7 │ 8 │    → vérifiée via bcrypt.compare()
└───┴───┴───┘
```

- Minimum **4 points** requis
- L'ordre cliqué est crucial — `[0,4,8]` ≠ `[8,4,0]`
- Le hash stocké ne permet pas de retrouver la séquence originale

---

## Architecture du projet

```
┌─────────────────────────────────────────────────────┐
│                   NAVIGATEUR (SPA)                   │
│  index.html — Inscription / Connexion / Dashboard    │
│  logs.html  — Visualisation des logs en temps réel   │
└──────────────────────┬──────────────────────────────┘
                       │ HTTP / REST API
┌──────────────────────▼──────────────────────────────┐
│                  EXPRESS SERVER (index.js)            │
│                                                       │
│  POST /api/register        → Facteur 1 inscription   │
│  POST /api/register-schema → Facteur 3 inscription   │
│  POST /api/login           → Facteur 1 vérification  │
│  POST /api/verify          → Facteur 2 vérification  │
│  POST /api/verify-schema   → Facteur 3 vérification  │
│  GET  /api/logs            → Lecture des logs        │
└──┬──────────────┬──────────────────────┬────────────┘
   │              │                      │
   ▼              ▼                      ▼
┌──────┐    ┌──────────────┐    ┌────────────────┐
│bcrypt│    │  speakeasy   │    │  schemaService │
│uuid  │    │  (TOTP/OTP)  │    │  (normalise,   │
│      │    │              │    │   hash, verify)│
└──────┘    └──────────────┘    └────────────────┘
   │                                    │
   ▼                                    ▼
┌──────────────────┐         ┌─────────────────────┐
│  node-json-db    │         │    logService        │
│  myDataBase.json │         │    (Winston)         │
│                  │         │    ├── terminal      │
│  /users/{uuid}   │         │    └── logs/app.log  │
│    email         │         └─────────────────────┘
│    password hash │                    │
│    OTP secret    │                    ▼
│    schema hash   │         ┌─────────────────────┐
└──────────────────┘         │    siemService       │
                             │    (détection SIEM)  │
                             │    rules.json        │
                             │    dashboard.json    │
                             └─────────────────────┘
```

---

## Prérequis

- **Node.js** v18 ou supérieur
- **npm** v8 ou supérieur
- **Google Authenticator** ou **Authy** sur smartphone
- **Docker** + **Docker Compose** *(optionnel — pour le déploiement conteneurisé)*

Vérifier les versions :
```bash
node --version ou node -v
npm --version ou npm -v
```

---

## Installation

```bash
git clone <https://github.com/Wil202/3FA-Auth-/>
cd 3fa-Auth
npm install
```

Créer le fichier `.env` à la racine :

```bash
PORT=5000
SALT_ROUNDS=8
```

> Le fichier `.env` ne doit jamais être commité (déjà dans `.gitignore`).

---

## Lancement

### Mode développement (avec rechargement automatique)

```bash
npm start
```

Le terminal affiche :
```
Serveur wilfried démarré sur le port 5000
```

Ouvrir `http://localhost:5000` dans le navigateur.

### Mode production

```bash
node index.js
```

---

## Docker

Le projet est entièrement conteneurisé et prêt pour Docker.

### Lancer avec Docker Compose (recommandé)

```bash
docker-compose up --build
```

L'application est accessible sur `http://localhost:5000`.

Les **logs** et la **base de données** sont montés en volumes — les données persistent entre les redémarrages du conteneur.

### Lancer manuellement avec Docker

```bash
# Build de l'image
docker build -t 3fa-speakeasy .

# Lancer le conteneur
docker run -p 5000:5000 \
  -e PORT=5000 \
  -e SALT_ROUNDS=8 \
  -v $(pwd)/logs:/app/logs \
  -v $(pwd)/myDataBase.json:/app/myDataBase.json \
  3fa-speakeasy
```

### Variables d'environnement Docker

Les variables sont configurées directement dans `docker-compose.yml` :

```yaml
environment:
  - PORT=5000
  - SALT_ROUNDS=8
```

---

## Structure du projet

```
3fa-speakeasy/
│
├── config/
│   └── config.js                Paramètres centralisés via dotenv
│
├── services/
│   ├── schemaService.js         Normalisation, hash et vérification du schéma de points
│   ├── logService.js            Logger Winston (terminal + fichier)
│   └── siemService.js           Moteur de détection SIEM (règles, fenêtres, alertes)
│
├── siem/
│   ├── rules.json               Règles de détection (seuils, fenêtres, niveaux)
│   └── dashboard.json           Configuration des widgets de surveillance
│
├── public/
│   ├── index.html               Interface principale (inscription + connexion + dashboard)
│   └── logs.html                Visualiseur de logs temps réel
│
├── tests/
│   ├── api.test.js              Tests d'intégration — tous les endpoints REST
│   └── schemaService.test.js    Tests unitaires — normalisation, hash, vérification
│
├── logs/
│   └── app.log                  Historique des logs (généré automatiquement)
│
├── index.js                     Serveur Express — toutes les routes API
├── myDataBase.json              Base de données JSON locale (node-json-db)
├── Dockerfile                   Image Docker Node.js Alpine
├── docker-compose.yml           Orchestration avec volumes persistants
├── .env                         Variables d'environnement (non commité)
├── .gitignore
├── .dockerignore
├── package.json
└── README.md
```

---

## API — Endpoints

### `GET /api`
Vérification que le serveur est opérationnel.

**Réponse :**
```json
{ "message": "Bienvenue sur API 3FA" }
```

---

### `POST /api/register`
Créer un nouveau compte utilisateur (Facteur 1 — inscription).

**Corps de la requête :**
```json
{
  "email": "utilisateur@exemple.com",
  "password": "monmotdepasse"
}
```

**Réponse succès `200` :**
```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "secret": "JBSWY3DPEHPK3PXP",
  "otpauth_url": "otpauth://totp/3FA%20Speakeasy:utilisateur%40exemple.com?secret=..."
}
```

**Erreurs :**
| Code | Message |
|------|---------|
| `400` | Email invalide |
| `400` | Cet email est déjà utilisé |
| `500` | Erreur serveur |

---

### `POST /api/register-schema`
Enregistrer le schéma de points après l'inscription (Facteur 3 — inscription).

**Corps de la requête :**
```json
{
  "userId": "550e8400-e29b-41d4-a716-446655440000",
  "sequence": [0, 4, 8, 5, 2]
}
```

**Réponse succès `200` :**
```json
{ "message": "Schéma enregistré" }
```

---

### `POST /api/login`
Vérifier l'email et le mot de passe (Facteur 1 — connexion).

**Corps de la requête :**
```json
{
  "email": "utilisateur@exemple.com",
  "password": "monmotdepasse"
}
```

**Réponse succès `200` :**
```json
{ "success": true, "userId": "550e8400-e29b-41d4-a716-446655440000" }
```

**Erreurs :**
| Code | Message | SIEM déclenché |
|------|---------|----------------|
| `401` | Email introuvable | `email_not_found` |
| `401` | Mot de passe incorrect | `login_failed` |

---

### `POST /api/verify`
Vérifier le code OTP TOTP (Facteur 2 — connexion).

**Corps de la requête :**
```json
{
  "userId": "550e8400-e29b-41d4-a716-446655440000",
  "token": "123456"
}
```

**Réponse succès `200` :**
```json
{ "verified": true }
```

**Erreurs :**
| Code | Message | SIEM déclenché |
|------|---------|----------------|
| `401` | Code OTP incorrect ou expiré | `otp_failed` |

---

### `POST /api/verify-schema`
Vérifier le schéma de points (Facteur 3 — connexion).

**Corps de la requête :**
```json
{
  "userId": "550e8400-e29b-41d4-a716-446655440000",
  "sequence": [0, 4, 8, 5, 2]
}
```

**Réponse succès `200` :**
```json
{ "success": true, "message": "Authentification 3FA réussie !" }
```

**Erreurs :**
| Code | Message | SIEM déclenché |
|------|---------|----------------|
| `401` | Schéma incorrect | `schema_failed` |

---

### `GET /api/logs`
Récupérer l'historique des logs (du plus récent au plus ancien).

**Réponse `200` :**
```json
{
  "logs": [
    "[2026-03-25 14:32:30] [INFO] 3FA réussi pour 550e8400-...",
    "[2026-03-25 14:32:20] [INFO] Facteur 2 OK : OTP validé pour 550e8400-...",
    "[2026-03-25 14:32:10] [INFO] Facteur 1 OK : utilisateur@exemple.com"
  ]
}
```

---

## Flux complets

### Inscription (3 étapes)

```
┌──────────────────────────────────────────────────────────────────┐
│                        INSCRIPTION                               │
├──────────────────────────────────────────────────────────────────┤
│                                                                  │
│  Étape 1 — Email + Mot de passe                                  │
│  ┌──────────────┐   POST /api/register   ┌──────────────────┐   │
│  │  Formulaire  │ ─────────────────────► │  Hachage bcrypt  │   │
│  │  email       │                        │  Génération OTP  │   │
│  │  password    │ ◄───────────────────── │  secret base32   │   │
│  └──────────────┘   id + secret + URL    └──────────────────┘   │
│                                                                  │
│  Étape 2 — QR Code OTP                                           │
│  ┌──────────────┐                                                │
│  │  QR Code     │  ← otpauth_url encodée en QR                  │
│  │  affiché     │  → Scanner avec Google Authenticator / Authy  │
│  └──────────────┘                                                │
│                                                                  │
│  Étape 3 — Schéma de points                                      │
│  ┌──────────────┐  POST /api/register-schema  ┌──────────────┐  │
│  │  Grille 3×3  │ ──────────────────────────► │ Hash bcrypt  │  │
│  │  min 4 pts   │ ◄────────────────────────── │ stocké en DB │  │
│  └──────────────┘       Schéma enregistré      └──────────────┘  │
└──────────────────────────────────────────────────────────────────┘
```

### Connexion (3 facteurs séquentiels)

```
┌──────────────────────────────────────────────────────────────────┐
│                         CONNEXION                                │
├──────────────────────────────────────────────────────────────────┤
│                                                                  │
│  Facteur 1 — Mot de passe                          [●  ○  ○]    │
│  ┌──────────────┐   POST /api/login    ┌──────────────────────┐ │
│  │ email        │ ──────────────────► │ bcrypt.compare()     │ │
│  │ password     │ ◄─────────────────── │ → userId si OK       │ │
│  └──────────────┘      success + userId └──────────────────────┘ │
│                                                                  │
│  Facteur 2 — Code OTP                              [●  ●  ○]    │
│  ┌──────────────┐   POST /api/verify   ┌──────────────────────┐ │
│  │ Code 6 chif. │ ──────────────────► │ speakeasy.totp       │ │
│  │ (app mobile) │ ◄─────────────────── │ .verify() ± 30s      │ │
│  └──────────────┘      verified: true  └──────────────────────┘ │
│                                                                  │
│  Facteur 3 — Schéma de points                      [●  ●  ●]    │
│  ┌──────────────┐  POST /api/verify-schema ┌────────────────┐   │
│  │ Grille 3×3   │ ──────────────────────► │ bcrypt.compare │   │
│  │ même ordre   │ ◄────────────────────── │ vs hash stocké │   │
│  └──────────────┘    3FA réussi → Dashboard └────────────────┘  │
└──────────────────────────────────────────────────────────────────┘
```

---

## Système SIEM

Le projet intègre un **SIEM léger** (Security Information and Event Management) capable de détecter des comportements suspects en temps réel, sans dépendance externe.

### Fonctionnement

Chaque événement de sécurité est enregistré avec un horodatage. Le moteur compare le nombre d'occurrences sur une **fenêtre temporelle glissante** par rapport aux seuils définis dans `siem/rules.json`. Si un seuil est dépassé, une alerte est émise dans les logs.

```
Événement (ex: login_failed pour test@gmail.com)
    │
    ▼
evenements["login_failed:test@gmail.com"].push(timestamp)
    │
    ▼
Filtrage fenêtre glissante (300s) → [t1, t2, t3]
    │
    ▼
count >= seuil (3) ? → [SIEM][HIGH] RULE-001 — Brute Force mot de passe
```

### Règles de détection

| ID | Règle | Événement | Seuil | Fenêtre | Niveau |
|----|-------|-----------|-------|---------|--------|
| RULE-001 | Brute Force mot de passe | `login_failed` | 3 tentatives | 5 min | HIGH |
| RULE-002 | Attaque OTP | `otp_failed` | 3 tentatives | 2 min | HIGH |
| RULE-003 | Tentatives schéma suspectes | `schema_failed` | 3 tentatives | 2 min | MEDIUM |
| RULE-004 | Énumération d'emails | `email_not_found` | 5 tentatives | 5 min | MEDIUM |
| RULE-005 | Inscription avec email existant | `register_duplicate` | 3 tentatives | 5 min | LOW |

### Exemple d'alerte SIEM dans les logs

```
[2026-03-25 14:45:03] [WARN] [SIEM][HIGH] RULE-001 — Brute Force mot de passe | cible: attaquant@exemple.com | occurrences: 3
[2026-03-25 14:47:22] [WARN] [SIEM][HIGH] RULE-002 — Attaque OTP | cible: 550e8400-... | occurrences: 3
```

Les compteurs se **réinitialisent automatiquement** après une authentification réussie.

---

## Tests

Le projet dispose d'une suite de tests complète couvrant les endpoints REST et la logique métier.

### Lancer les tests

```bash
npm test
```

### Lancer avec couverture de code

```bash
npm test -- --coverage
```

### Tests disponibles

**`tests/api.test.js`** — Tests d'intégration (Supertest)
| Suite | Cas testés |
|-------|-----------|
| `GET /api` | Réponse de bienvenue |
| `POST /api/register` | Inscription valide, email invalide, email dupliqué, corps vide |
| `POST /api/register-schema` | Schéma valide, userId manquant, séquence manquante |
| `POST /api/login` | Identifiants corrects, mauvais mot de passe, email inconnu, champs manquants |
| `POST /api/verify` | Token invalide, userId manquant, token manquant |
| `POST /api/verify-schema` | Bon schéma, mauvais schéma, userId manquant |
| `GET /api/logs` | Tableau de logs retourné |

**`tests/schemaService.test.js`** — Tests unitaires
| Suite | Cas testés |
|-------|-----------|
| `normalizeSequence` | Conversion en string, 4 points minimum, erreurs sur tableau court / vide / null |
| `hashSchema` | Hash bcrypt valide, salt aléatoire (deux hashs différents), erreur si séquence courte |
| `verifySchema` | Séquence correcte, séquence incorrecte, ordre différent, séquence trop courte |

### Exemple de résultat

```
 PASS  tests/schemaService.test.js
 PASS  tests/api.test.js

Test Suites: 2 passed, 2 total
Tests:       24 passed, 24 total
```

---

## Base de données

Le projet utilise `node-json-db` — une base de données stockée dans `myDataBase.json`. Aucune installation de MongoDB ou PostgreSQL n'est nécessaire.

Structure d'un utilisateur stocké :

```json
{
  "users": {
    "550e8400-e29b-41d4-a716-446655440000": {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "email": "utilisateur@exemple.com",
      "password": "$2b$08$hashedpassword...",
      "temp_secret": "JBSWY3DPEHPK3PXP",
      "schemaHash": "$2b$08$hashedschema..."
    }
  }
}
```

> `password` et `schemaHash` sont toujours hachés — **aucune donnée sensible en clair**.

---

## Logs

Les logs sont gérés par **Winston** et écrits en deux endroits simultanément :

- **Terminal** — visible en temps réel pendant l'exécution
- **`logs/app.log`** — fichier persistant, conservé entre les redémarrages

### Format

```
[2026-03-25 14:32:01] [INFO]  Nouvel utilisateur inscrit : test@gmail.com
[2026-03-25 14:32:10] [INFO]  Facteur 1 OK : test@gmail.com
[2026-03-25 14:32:20] [INFO]  Facteur 2 OK : OTP validé pour 550e8400-...
[2026-03-25 14:32:30] [INFO]  3FA réussi pour 550e8400-...
[2026-03-25 14:35:00] [WARN]  Mot de passe incorrect pour : test@gmail.com
[2026-03-25 14:35:10] [WARN]  OTP incorrect pour 550e8400-...
[2026-03-25 14:45:03] [WARN]  [SIEM][HIGH] RULE-001 — Brute Force mot de passe | cible: test@gmail.com
```

### Niveaux de log

| Niveau | Couleur dans l'UI | Cas |
|--------|-------------------|-----|
| `INFO` | Bleu | Événements normaux (inscription, connexion réussie) |
| `WARN` | Jaune | Échecs d'authentification, alertes SIEM |
| `ERROR` | Rouge | Erreurs serveur inattendues |

Les logs sont consultables depuis l'interface web via le bouton **"Voir les logs"** sur le dashboard (page `logs.html`).

---

## Variables d'environnement

| Variable | Description | Valeur par défaut |
|----------|-------------|-------------------|
| `PORT` | Port d'écoute du serveur | `5000` |
| `SALT_ROUNDS` | Nombre de rounds bcrypt | `10` |

> `SALT_ROUNDS=8` est suffisant pour un environnement de développement/démo.
> En production, **12 est recommandé** (coût CPU supérieur, sécurité renforcée).

---

## Sécurité

| Mesure | Implémentation |
|--------|---------------|
| Mots de passe hachés | bcrypt avec salt aléatoire — irréversible |
| Schéma de points haché | bcrypt — impossible de retrouver la séquence depuis le hash |
| OTP à usage unique | Codes TOTP expirant toutes les 30 secondes |
| Email unique | Vérification à l'inscription — pas de comptes dupliqués |
| Variables sensibles | `.env` exclu du versioning via `.gitignore` |
| Logs protégés | Dossier `logs/` exclu du versioning |
| Détection d'attaques | SIEM intégré — brute-force, enumeration, OTP flooding |
| Réinitialisation auto | Compteurs SIEM remis à zéro après succès |

---

## Technologies

### Backend

| Bibliothèque | Version | Rôle |
|---|---|---|
| `express` | ^5.2.1 | Framework web HTTP |
| `speakeasy` | ^2.0.0 | Génération et vérification TOTP/OTP |
| `bcrypt` | ^6.0.0 | Hachage sécurisé (mots de passe + schéma) |
| `uuid` | ^9.0.1 | Génération d'identifiants uniques |
| `node-json-db` | ^2.6.0 | Base de données JSON locale |
| `dotenv` | ^17.3.1 | Variables d'environnement |
| `winston` | ^3.19.0 | Système de logs multi-transport |

### Frontend

| Bibliothèque | Source | Rôle |
|---|---|---|
| `qrcodejs` | CDN (jsdelivr) | Génération du QR code côté client |

### Dev & Outillage

| Outil | Version | Rôle |
|---|---|---|
| `jest` | ^30.3.0 | Framework de tests |
| `supertest` | ^7.2.2 | Tests d'intégration HTTP |
| `nodemon` | ^3.1.14 | Rechargement automatique en développement |
| Docker + Compose | - | Conteneurisation et déploiement |

---

## Auteur

**Wilfried NWAHA**
Bachelor 3 — Développement & Conception d'Applications
