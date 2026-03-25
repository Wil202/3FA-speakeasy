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
- [Contexte de sécurité](#contexte-de-sécurité)
- [Les 3 facteurs d'authentification](#les-3-facteurs-dauthentification)
- [Diagrammes](#diagrammes)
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
- [Analyse de sécurité](#analyse-de-sécurité)
- [Technologies](#technologies)
- [Auteur](#auteur)

---

## Présentation

L'authentification classique par mot de passe seul ne suffit plus face aux attaques modernes — brute-force, phishing, fuites de bases de données qui sont en évolution exponentielle. Ce projet implémente une authentification à **3 facteurs indépendants** : même si un facteur est compromis, les deux autres protègent le compte de l'utilisateur.

L'application est une **Single Page Application (SPA)** sans framework frontend — HTML/CSS/JS pur côté client, Node.js/Express côté serveur. Elle intègre également un **système SIEM** (Security Information and Event Management) pour détecter les comportements suspects en temps réel, et une suite de **tests automatisés** couvrant l'ensemble des endpoints.

### Fonctionnalités

- Authentification séquentielle en 3 facteurs indépendants (connaissance / possession / inhérence)
- Hachage **bcrypt** pour les mots de passe **et** le schéma de points
- Code OTP **TOTP** (RFC 6238) compatible Google Authenticator, Authy, Microsoft Authenticator
- Grille de points 3×3 — facteur gestuel unique haché côté serveur
- Moteur **SIEM** avec règles configurables, fenêtres temporelles et niveaux de criticité
- Système de logs **Winston** — terminal + fichier persistant + visualisation web
- Déploiement **Docker** avec volumes persistants
- Suite de **24 tests Jest/Supertest** (intégration + unitaires)

---

## Contexte de sécurité

### Pourquoi 3 facteurs ?

Le modèle de sécurité repose sur la multiplication des vecteurs d'authentification issus de catégories distinctes. Compromettre simultanément trois facteurs de nature différente est exponentiellement plus difficile qu'en compromettre un seul.

| Catégorie | Facteur | Vecteur d'attaque principal | Mitigation dans ce projet |
|-----------|---------|----------------------------|--------------------------|
| **Connaissance** — ce que tu sais | Mot de passe | Brute-force, phishing, fuite DB | bcrypt + SIEM RULE-001 |
| **Possession** — ce que tu as | Code OTP TOTP | SIM swap, interception réseau | Expiration 30s + SIEM RULE-002 |
| **Inhérence** — ce que tu es | Schéma de points | Shoulder surfing, replay | Hash bcrypt irréversible + SIEM RULE-003 |

### Modèle de menace

```
Attaquant connaît le mot de passe   →  bloqué par TOTP (valide 30s seulement)
Attaquant vole le token OTP         →  bloqué par schéma (inconnu de l'attaquant)
Attaquant voit le schéma            →  bloqué par mot de passe (non observable)
Attaquant a les 3 facteurs          →  fenêtre d'attaque < 30 secondes
Base de données compromise          →  mots de passe et schémas irréversibles (bcrypt)
```

---

## Les 3 facteurs d'authentification

### Facteur 1 — Mot de passe `(connaissance)`

Le mot de passe est haché avec **bcrypt** (algorithme Blowfish adaptatif) avant stockage. bcrypt est intentionnellement lent et intègre un salt cryptographique aléatoire de 128 bits à chaque hash, rendant les attaques par rainbow table et dictionnaire non-viables.

```
Inscription :
  password_brut  →  bcrypt.hash(password, saltRounds)  →  $2b$08$<22 chars salt><31 chars hash>

Connexion :
  password_soumis  →  bcrypt.compare(password, storedHash)  →  true/false
  (recalcul interne du hash — le mot de passe en clair n'est JAMAIS stocké)
```

**Paramètre `saltRounds`** : contrôle le coût computationnel. Chaque incrément double le temps de calcul. `saltRounds=8` → ~10ms, `saltRounds=12` → ~150ms (recommandé en production).

---

### Facteur 2 — Code OTP TOTP `(possession)`

Implémenté selon le standard **RFC 6238 — TOTP : Time-Based One-Time Password Algorithm**, via la bibliothèque **Speakeasy**, compatible nativement avec Google Authenticator.

**Algorithme sous-jacent :**

```
TOTP(K, T) = HOTP(K, T)  où  T = floor(epoch / 30)

HOTP(K, C) = Truncate(HMAC-SHA1(K, C))
           = code 6 chiffres résultant du tronçonnage du hash HMAC-SHA1
```

**Flux complet :**
```
Inscription                              Connexion
──────────────────────────────────       ──────────────────────────────────────
1. Serveur génère secret base32 (160b)   1. App mobile lit Unix timestamp
2. Encode en URI otpauth://totp/...      2. Calcule T = floor(epoch / 30)
3. Génère QR code via qrcodejs CDN       3. HMAC-SHA1(secret, T) → tronqué → 6 chiffres
4. Utilisateur scanne avec app mobile    4. speakeasy.totp.verify(token, secret, window:1)
5. Secret stocké en DB : temp_secret     5. window:1 tolère ±1 intervalle (±30 secondes)
```

- Le code expire toutes les **30 secondes** — non réutilisable
- `window: 1` compense les décalages d'horloge NTP courants
- Compatible **Google Authenticator**, **Authy**, **Microsoft Authenticator**, **FreeOTP**

---

### Facteur 3 — Schéma de points `(inhérence)`

Une grille de 9 points numérotés (3×3) sur laquelle l'utilisateur trace une séquence gestuelle dans un ordre précis. Inspiré du déverrouillage Android Pattern Lock, mais avec un hachage côté serveur.

```
Grille :              Séquence saisie : [0, 4, 8, 5, 2]
┌───┬───┬───┐
│ 0 │ 1 │ 2 │         normalizeSequence([0,4,8,5,2])  →  "0-4-8-5-2"
├───┼───┼───┤         hashSchema("0-4-8-5-2")         →  bcrypt.hash(str, saltRounds)
│ 3 │ 4 │ 5 │         verifySchema(submitted, hash)   →  bcrypt.compare(normalized, hash)
├───┼───┼───┤
│ 6 │ 7 │ 8 │         [0,4,8,5,2]  ≠  [2,5,8,4,0]  (ordre strict)
└───┴───┴───┘         [0,4,8,5,2]  ≠  [0,4,8,5]    (longueur différente)
```

- Minimum **4 points** obligatoires parmi les 9 disponibles
- Chaque point n'est cliquable **qu'une seule fois** par séquence
- Le hash stocké est **cryptographiquement irréversible** — impossible de retrouver la séquence originale
- Le salt aléatoire bcrypt garantit que deux utilisateurs avec le même schéma ont des hashs différents

---

## Diagrammes

### Diagramme 1 — Flux complet 3FA (Séquence)

```mermaid
sequenceDiagram
    participant U as Utilisateur (SPA)
    participant S as Express Server
    participant DB as node-json-db
    participant BC as bcrypt
    participant SP as speakeasy
    participant LOG as Winston
    participant SIEM as SIEM Engine

    rect rgb(220, 235, 255)
        Note over U,SIEM: ── INSCRIPTION ──────────────────────────────────────

        U->>S: POST /api/register {email, password}
        S->>BC: bcrypt.hash(password, saltRounds)
        BC-->>S: $2b$08$salt...hash
        S->>SP: generateSecret({ name: '3FA Speakeasy' })
        SP-->>S: { base32, otpauth_url }
        S->>DB: push(/users/uuid, { email, password_hash, temp_secret })
        S->>LOG: info("Nouvel utilisateur inscrit")
        S-->>U: { id, secret, otpauth_url }

        Note over U: QR Code généré (qrcodejs CDN)
        Note over U: Scan avec Google Authenticator → secret stocké app

        U->>S: POST /api/register-schema { userId, sequence:[0,4,8,5,2] }
        S->>BC: bcrypt.hash("0-4-8-5-2", saltRounds)
        BC-->>S: $2b$08$salt...schemaHash
        S->>DB: push(/users/userId, { schemaHash })
        S-->>U: { message: "Schéma enregistré" }
    end

    rect rgb(220, 255, 225)
        Note over U,SIEM: ── CONNEXION 3FA ─────────────────────────────────────

        Note over U: Facteur 1 — Mot de passe

        U->>S: POST /api/login { email, password }
        S->>DB: getData('/users') → recherche par email
        S->>BC: bcrypt.compare(password, storedHash)

        alt Mot de passe incorrect
            S->>SIEM: enregistrer('login_failed', email)
            S->>LOG: warn("Mot de passe incorrect")
            S-->>U: 401 { success: false }
        else Mot de passe correct
            S->>SIEM: reset('login_failed', email)
            S->>LOG: info("Facteur 1 OK")
            S-->>U: 200 { success: true, userId }
        end

        Note over U: Facteur 2 — Code OTP TOTP

        U->>S: POST /api/verify { userId, token }
        S->>DB: getData('/users/userId') → temp_secret
        S->>SP: totp.verify({ secret, token, window:1 })

        alt OTP invalide ou expiré
            S->>SIEM: enregistrer('otp_failed', userId)
            S->>LOG: warn("OTP incorrect")
            S-->>U: 401 { verified: false }
        else OTP valide
            S->>SIEM: reset('otp_failed', userId)
            S->>LOG: info("Facteur 2 OK")
            S-->>U: 200 { verified: true }
        end

        Note over U: Facteur 3 — Schéma de points

        U->>S: POST /api/verify-schema { userId, sequence }
        S->>DB: getData('/users/userId') → schemaHash
        S->>BC: bcrypt.compare("0-4-8-5-2", schemaHash)

        alt Schéma incorrect
            S->>SIEM: enregistrer('schema_failed', userId)
            S->>LOG: warn("Schéma incorrect")
            S-->>U: 401 { success: false }
        else Schéma valide
            S->>SIEM: reset('schema_failed', userId)
            S->>LOG: info("3FA réussi")
            S-->>U: 200 { success: true, message: "3FA réussie !" }
            Note over U: Accès au Dashboard
        end
    end
```

---

### Diagramme 2 — Architecture des composants

```mermaid
flowchart TD
    subgraph CLIENT["Couche Présentation — Navigateur SPA"]
        HTML["index.html\nInscription · Connexion · Dashboard"]
        LOGS_UI["logs.html\nVisualiseur de logs"]
        QR["qrcodejs CDN\nGénération QR Code"]
    end

    subgraph SERVER["Couche Serveur — Express v5"]
        R1["POST /api/register"]
        R2["POST /api/register-schema"]
        R3["POST /api/login"]
        R4["POST /api/verify"]
        R5["POST /api/verify-schema"]
        R6["GET  /api/logs"]
    end

    subgraph SERVICES["Couche Services"]
        SCH["schemaService.js\nnormalizeSequence()\nhashSchema()\nverifySchema()"]
        LOG_SVC["logService.js\nWinston v3\ninfo · warn · error"]
        SIEM_SVC["siemService.js\nenregistrer(type, cible)\nreset(type, cible)\nfenêtres glissantes"]
    end

    subgraph DATA["Couche Données"]
        DB[("myDataBase.json\nnode-json-db\n/users/{uuid}")]
        LOGFILE["logs/app.log\nFichier persistant"]
        RULES["siem/rules.json\n5 règles de détection"]
    end

    subgraph LIBS["Bibliothèques cryptographiques"]
        BCRYPT["bcrypt\nhash · compare\nsalt 128 bits"]
        SPEAKEASY["speakeasy\nTOTP RFC 6238\nHMAC-SHA1"]
        UUID["uuid v4\ngénération ID"]
    end

    HTML -->|HTTP REST JSON| R1 & R2 & R3 & R4 & R5
    LOGS_UI -->|HTTP GET| R6
    HTML --> QR

    R1 & R3 --> BCRYPT
    R4 --> SPEAKEASY
    R1 --> UUID
    R2 & R5 --> SCH
    SCH --> BCRYPT

    R1 & R2 & R3 & R4 & R5 --> DB
    R6 --> LOGFILE

    R1 & R2 & R3 & R4 & R5 --> LOG_SVC
    LOG_SVC --> LOGFILE

    R3 & R4 & R5 --> SIEM_SVC
    SIEM_SVC --> LOG_SVC
    SIEM_SVC --> RULES
```

---

### Diagramme 3 — Moteur SIEM (détection par fenêtre glissante)

```mermaid
flowchart TD
    EVT["Événement de sécurité\nenregistrer(type, cible)"]

    EVT --> PUSH["Push timestamp\ndans evenements[type:cible]"]
    PUSH --> FIND["Recherche règle\ncorrespondante dans rules.json"]

    FIND -->|Aucune règle| SKIP["Ignoré"]

    FIND -->|RULE trouvée| FILTER["Filtrage fenêtre glissante\nrecents = timestamps où\nDate.now() - t ≤ fenetre_ms"]

    FILTER --> COUNT{count ≥ seuil ?}

    COUNT -->|Non| WAIT["Attente\nprochaine tentative"]

    COUNT -->|Oui| LEVEL{Niveau}

    LEVEL -->|HIGH| ALRT_H["SIEM HIGH\nlogger.warn()\nRULE-001 Brute Force MDP\nRULE-002 Attaque OTP"]
    LEVEL -->|MEDIUM| ALRT_M["SIEM MEDIUM\nlogger.warn()\nRULE-003 Schéma suspect\nRULE-004 Énumération email"]
    LEVEL -->|LOW| ALRT_L["SIEM LOW\nlogger.info()\nRULE-005 Email existant"]

    ALRT_H & ALRT_M & ALRT_L --> RESET_SIEM["Reset compteur\nevenements[type:cible] = []"]
    RESET_SIEM --> WAIT

    EVT2["Authentification réussie\nreset(type, cible)"] --> CLEAR["Vidage immédiat\nevenements[type:cible] = []"]

    style ALRT_H fill:#c0392b,color:#fff
    style ALRT_M fill:#e67e22,color:#fff
    style ALRT_L fill:#f1c40f,color:#333
    style EVT fill:#2980b9,color:#fff
    style EVT2 fill:#27ae60,color:#fff
```

---

## Architecture du projet

```
┌──────────────────────────────────────────────────────────────────────┐
│                        COUCHE PRÉSENTATION (SPA)                     │
│                                                                      │
│  public/index.html  ─── Inscription (3 étapes) + Connexion (3FA)    │
│                          + Dashboard post-authentification           │
│  public/logs.html   ─── Visualiseur de logs temps réel (dark mode)  │
│                                                                      │
│  Technologies : HTML5 / CSS3 Grid / Vanilla JS (ES6 async/await)    │
│  QR Code : qrcodejs@1.0.0 via CDN jsdelivr                          │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ HTTP/REST — JSON
                                │ express.json() middleware
┌───────────────────────────────▼──────────────────────────────────────┐
│                      COUCHE SERVEUR — Express v5                     │
│                          index.js                                    │
│                                                                      │
│  GET  /api                → Health check                            │
│  POST /api/register       → Inscription F1 (bcrypt + speakeasy)     │
│  POST /api/register-schema→ Inscription F3 (schemaService.hash)     │
│  POST /api/login          → Auth F1 (bcrypt.compare)                │
│  POST /api/verify         → Auth F2 (speakeasy.totp.verify)         │
│  POST /api/verify-schema  → Auth F3 (schemaService.verify)          │
│  GET  /api/logs           → Lecture logs (fs.readFileSync)          │
│                                                                      │
│  Middlewares : express.json(), express.static(public/)              │
└────┬──────────────┬────────────────────┬─────────────────────────────┘
     │              │                    │
     ▼              ▼                    ▼
┌─────────┐  ┌────────────────┐  ┌──────────────────────┐
│ bcrypt  │  │   speakeasy    │  │   schemaService.js   │
│ uuid    │  │  TOTP RFC 6238 │  │                      │
│         │  │  HMAC-SHA1     │  │  normalizeSequence() │
│ hash()  │  │  base32 secret │  │  hashSchema()        │
│compare()│  │  totp.verify() │  │  verifySchema()      │
└────┬────┘  └────────────────┘  └──────────┬───────────┘
     │                                       │
     ▼                                       ▼
┌────────────────────┐           ┌──────────────────────────┐
│   node-json-db     │           │      logService.js       │
│   myDataBase.json  │           │      Winston v3           │
│                    │           │                          │
│  Structure :       │           │  transports :            │
│  /users/{uuid}     │           │  ├── Console (terminal)  │
│    id              │           │  └── File (logs/app.log) │
│    email           │           │                          │
│    password hash   │           │  format :                │
│    temp_secret     │           │  [YYYY-MM-DD HH:mm:ss]  │
│    schemaHash      │           │  [LEVEL] message         │
└────────────────────┘           └────────────┬─────────────┘
                                              │
                                              ▼
                                 ┌──────────────────────────┐
                                 │      siemService.js      │
                                 │                          │
                                 │  evenements{}  ← in-mem  │
                                 │  enregistrer(type, cible)│
                                 │  reset(type, cible)      │
                                 │                          │
                                 │  siem/rules.json         │
                                 │  5 règles de détection   │
                                 │  fenêtres glissantes     │
                                 └──────────────────────────┘
```

---

## Prérequis

- **Node.js** v18 ou supérieur
- **npm** v8 ou supérieur
- **Google Authenticator** ou **Authy** installé sur smartphone
- **Docker** + **Docker Compose** *(optionnel — pour le déploiement conteneurisé)*

Vérifier les versions installées :
```bash
node --version ou node -v
npm --version ou npm -v
```

---

## Installation

```bash
git clone https://github.com/Wil202/3FA-speakeasy.git
cd 3FA-speakeasy
npm install
```

Créer le fichier `.env` à la racine du projet :

```env
PORT=5000
SALT_ROUNDS=8
```

> Le fichier `.env` ne doit **jamais** être commité — il est déjà listé dans `.gitignore`.

---

## Lancement

### Mode développement (rechargement automatique via nodemon)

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

Le projet est entièrement conteneurisé. L'image est basée sur **Node.js 18 Alpine** (image minimale ~50MB).

### Lancer avec Docker Compose (recommandé)

```bash
docker-compose up --build
```

L'application est accessible sur `http://localhost:5000`.

Les **logs** (`./logs`) et la **base de données** (`./myDataBase.json`) sont montés en **volumes bind** — les données persistent entre les redémarrages et reconstructions du conteneur.

### Lancer manuellement

```bash
# Build de l'image
docker build -t 3fa-speakeasy .

# Lancer le conteneur avec volumes et variables d'environnement
docker run -p 5000:5000 \
  -e PORT=5000 \
  -e SALT_ROUNDS=8 \
  -v $(pwd)/logs:/app/logs \
  -v $(pwd)/myDataBase.json:/app/myDataBase.json \
  3fa-speakeasy
```

### Configuration docker-compose.yml

```yaml
version: '3.8'
services:
  app:
    build: .
    container_name: 3fa-speakeasy
    ports:
      - "5000:5000"
    environment:
      - PORT=5000
      - SALT_ROUNDS=8
    volumes:
      - ./logs:/app/logs
      - ./myDataBase.json:/app/myDataBase.json
    restart: unless-stopped
```

---

## Structure du projet

```
3fa-speakeasy/
│
├── config/
│   └── config.js                  Centralisation dotenv → objet config exporté
│
├── services/
│   ├── schemaService.js           normalizeSequence / hashSchema / verifySchema
│   ├── logService.js              Wrapper Winston — info / warn / error
│   └── siemService.js             Moteur SIEM — enregistrer / reset + fenêtres glissantes
│
├── siem/
│   ├── rules.json                 5 règles de détection (seuils, fenêtres, niveaux, actions)
│   └── dashboard.json             Configuration widgets de surveillance (6 métriques)
│
├── public/
│   ├── index.html                 SPA — Inscription 3 étapes + Connexion 3FA + Dashboard
│   └── logs.html                  Visualiseur de logs temps réel (terminal dark)
│
├── tests/
│   ├── api.test.js                21 tests d'intégration Supertest — tous les endpoints
│   └── schemaService.test.js      13 tests unitaires — normalisation / hash / vérification
│
├── logs/
│   └── app.log                    Historique des logs (créé automatiquement)
│
├── index.js                       Serveur Express — 7 routes API + export module
├── myDataBase.json                Base JSON locale (node-json-db)
├── Dockerfile                     Image Node:18-alpine, WORKDIR /app, EXPOSE 5000
├── docker-compose.yml             Orchestration + volumes persistants
├── .env                           Variables d'environnement (non versionné)
├── .gitignore                     node_modules, .env, logs/, coverage/
├── .dockerignore                  node_modules, .env, logs/
├── package.json                   Dépendances + scripts npm
└── README.md
```

---

## API — Endpoints

### `GET /api`
Health check — vérifie que le serveur est opérationnel.

**Réponse `200` :**
```json
{ "message": "Bienvenue sur API 3FA" }
```

---

### `POST /api/register`
Créer un nouveau compte utilisateur — génère le secret OTP TOTP et hache le mot de passe.

**Corps :**
```json
{
  "email": "utilisateur@exemple.com",
  "password": "monmotdepasse"
}
```

**Réponse `200` :**
```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "secret": "JBSWY3DPEHPK3PXP",
  "otpauth_url": "otpauth://totp/3FA%20Speakeasy:utilisateur%40exemple.com?secret=JBSWY3DPEHPK3PXP&issuer=3FA%20Speakeasy"
}
```

**Erreurs :**
| Code | Message | Déclencheur SIEM |
|------|---------|-----------------|
| `400` | Email invalide | — |
| `400` | Cet email est déjà utilisé | `register_duplicate` |
| `500` | Erreur lors de inscription | — |

---

### `POST /api/register-schema`
Enregistrer le schéma de points — normalise la séquence et la hache avec bcrypt.

**Corps :**
```json
{
  "userId": "550e8400-e29b-41d4-a716-446655440000",
  "sequence": [0, 4, 8, 5, 2]
}
```

**Réponse `200` :**
```json
{ "message": "Schéma enregistré" }
```

**Erreurs :**
| Code | Message |
|------|---------|
| `400` | userId et sequence sont requis |
| `500` | Erreur lors d'enregistrement du schéma |

---

### `POST /api/login`
Vérifier email + mot de passe — Facteur 1.

**Corps :**
```json
{
  "email": "utilisateur@exemple.com",
  "password": "monmotdepasse"
}
```

**Réponse `200` :**
```json
{ "success": true, "userId": "550e8400-e29b-41d4-a716-446655440000" }
```

**Erreurs :**
| Code | Message | SIEM |
|------|---------|------|
| `400` | Email et mot de passe requis | — |
| `401` | Email introuvable | `email_not_found` |
| `401` | Mot de passe incorrect | `login_failed` |
| `500` | Erreur serveur | — |

---

### `POST /api/verify`
Vérifier le code OTP TOTP — Facteur 2.

**Corps :**
```json
{
  "userId": "550e8400-e29b-41d4-a716-446655440000",
  "token": "847291"
}
```

**Réponse `200` :**
```json
{ "verified": true }
```

**Erreurs :**
| Code | Message | SIEM |
|------|---------|------|
| `400` | userId et token sont requis | — |
| `401` | Code OTP incorrect ou expiré | `otp_failed` |
| `500` | Erreur lors de la vérification OTP | — |

---

### `POST /api/verify-schema`
Vérifier le schéma de points — Facteur 3.

**Corps :**
```json
{
  "userId": "550e8400-e29b-41d4-a716-446655440000",
  "sequence": [0, 4, 8, 5, 2]
}
```

**Réponse `200` :**
```json
{ "success": true, "message": "Authentification 3FA réussie !" }
```

**Erreurs :**
| Code | Message | SIEM |
|------|---------|------|
| `400` | userId et sequence sont requis | — |
| `400` | Aucun schéma enregistré pour cet utilisateur | — |
| `401` | Schéma incorrect | `schema_failed` |
| `500` | Erreur lors de la vérification du schéma | — |

---

### `GET /api/logs`
Récupérer l'historique des logs applicatifs, triés du plus récent au plus ancien.

**Réponse `200` :**
```json
{
  "logs": [
    "[2026-03-25 14:32:30] [INFO] 3FA réussi pour 550e8400-...",
    "[2026-03-25 14:32:20] [INFO] Facteur 2 OK : OTP validé pour 550e8400-...",
    "[2026-03-25 14:32:10] [INFO] Facteur 1 OK : utilisateur@exemple.com",
    "[2026-03-25 14:45:03] [WARN] [SIEM][HIGH] RULE-001 — Brute Force | cible: x@y.com"
  ]
}
```

---

## Flux complets

### Inscription (3 étapes séquentielles)

```
┌──────────────────────────────────────────────────────────────────────┐
│                          FLUX D'INSCRIPTION                          │
├──────────────────────────────────────────────────────────────────────┤
│                                                                      │
│  Étape 1 — Identifiants de base                                      │
│  ┌───────────────┐    POST /api/register     ┌────────────────────┐  │
│  │ email         │ ────────────────────────► │ uuid.v4() → id     │  │
│  │ password      │                           │ bcrypt.hash(pwd)   │  │
│  │               │ ◄──────────────────────── │ speakeasy.gen()    │  │
│  └───────────────┘  {id, secret, otpauth_url}└────────────────────┘  │
│                                                                      │
│  Étape 2 — Liaison application OTP                                   │
│  ┌───────────────┐                                                   │
│  │  QR Code      │ ← otpauth_url encodée via qrcodejs               │
│  │  affiché      │ → Scan Google Authenticator / Authy              │
│  │               │ → L'app stocke le secret base32 localement       │
│  └───────────────┘                                                   │
│                                                                      │
│  Étape 3 — Enregistrement du schéma gestuel                          │
│  ┌───────────────┐  POST /api/register-schema ┌──────────────────┐  │
│  │ Grille 3×3    │ ──────────────────────────►│ normalizeSeq()   │  │
│  │ min. 4 points │                            │ bcrypt.hash(str) │  │
│  │               │ ◄──────────────────────────│ db.push(hash)    │  │
│  └───────────────┘   { message: "Schéma enregistré" }└────────────┘  │
└──────────────────────────────────────────────────────────────────────┘
```

### Connexion (3 facteurs séquentiels et bloquants)

```
┌──────────────────────────────────────────────────────────────────────┐
│                         FLUX DE CONNEXION 3FA                        │
├──────────────────────────────────────────────────────────────────────┤
│                                                                      │
│  Facteur 1 — Connaissance                       Progression [●○○]   │
│  ┌───────────────┐    POST /api/login     ┌───────────────────────┐  │
│  │ email         │ ─────────────────────► │ Recherche utilisateur │  │
│  │ password      │                        │ bcrypt.compare()      │  │
│  │               │ ◄───────────────────── │ SIEM: login_failed    │  │
│  └───────────────┘  { success, userId }   └───────────────────────┘  │
│                              │ échec → SIEM RULE-001 (seuil 3/5min)  │
│                                                                      │
│  Facteur 2 — Possession                         Progression [●●○]   │
│  ┌───────────────┐   POST /api/verify     ┌───────────────────────┐  │
│  │ token OTP     │ ─────────────────────► │ db.getData(userId)    │  │
│  │ (6 chiffres)  │                        │ speakeasy.totp.verify │  │
│  │               │ ◄───────────────────── │ SIEM: otp_failed      │  │
│  └───────────────┘  { verified: true }    └───────────────────────┘  │
│                              │ échec → SIEM RULE-002 (seuil 3/2min)  │
│                                                                      │
│  Facteur 3 — Inhérence                          Progression [●●●]   │
│  ┌───────────────┐ POST /api/verify-schema ┌───────────────────────┐ │
│  │ Grille 3×3   │ ──────────────────────► │ normalizeSeq()        │ │
│  │ même ordre   │                         │ bcrypt.compare()      │ │
│  │               │ ◄───────────────────── │ SIEM: schema_failed   │ │
│  └───────────────┘  { success: true }     └───────────────────────┘ │
│                              │ échec → SIEM RULE-003 (seuil 3/2min)  │
│                              │ succès → Dashboard + SIEM.reset()     │
└──────────────────────────────────────────────────────────────────────┘
```

---

## Système SIEM

Le projet intègre un **moteur SIEM personnalisé** (Security Information and Event Management) sans dépendance externe, conçu pour détecter les comportements d'attaque en temps réel via des fenêtres temporelles glissantes.

### Architecture du moteur

```javascript
// Structure interne : dictionnaire en mémoire
evenements = {
  "login_failed:cible@mail.com" : [t1, t2, t3, ...],
  "otp_failed:uuid-..."         : [t1, t2],
  "schema_failed:uuid-..."      : [t1, t2, t3, t4],
}

// Algorithme de détection (extrait siemService.js)
enregistrer(type, cible) :
  1. Push timestamp courant dans evenements[type:cible]
  2. Trouver la règle correspondant au type d'événement
  3. Filtrer les timestamps dans la fenêtre glissante (Date.now() - fenetre_ms)
  4. Si count >= seuil → logger.warn([SIEM][NIVEAU] RULE-XXX)  +  reset du compteur
```

### Règles de détection (`siem/rules.json`)

| ID | Nom | Événement surveillé | Seuil | Fenêtre | Niveau | Action |
|----|-----|---------------------|-------|---------|--------|--------|
| RULE-001 | Brute Force mot de passe | `login_failed` | 3 tentatives | 5 min | HIGH | ALERT |
| RULE-002 | Attaque OTP | `otp_failed` | 3 tentatives | 2 min | HIGH | ALERT |
| RULE-003 | Tentatives schéma suspectes | `schema_failed` | 3 tentatives | 2 min | MEDIUM | ALERT |
| RULE-004 | Énumération d'emails | `email_not_found` | 5 tentatives | 5 min | MEDIUM | ALERT |
| RULE-005 | Inscription email existant | `register_duplicate` | 3 tentatives | 5 min | LOW | LOG |

### Cycle de vie d'une alerte

```
Attaquant tente 3 mauvais mots de passe en < 5 minutes
    │
    ▼
[WARN] [SIEM][HIGH] RULE-001 — Brute Force mot de passe | cible: attaquant@mail.com | occurrences: 3
    │
    ▼
Compteur remis à zéro → nouvelle fenêtre commence
    │
    ▼
Authentification réussie → siem.reset('login_failed', email) → compteur effacé
```

### Dashboard de surveillance (`siem/dashboard.json`)

6 widgets configurés : tentatives login échouées, codes OTP incorrects, échecs schéma, alertes SIEM actives, connexions 3FA réussies, nouveaux comptes créés.

---

## Tests

Suite de tests complète couvrant 100% des endpoints REST et la logique du service de schéma.

### Lancer les tests

```bash
# Exécution simple
npm test

# Avec rapport de couverture HTML
npm test -- --coverage
```

### Architecture des tests

```
tests/
├── api.test.js              Supertest — monte l'app Express en mémoire (sans serveur réel)
│                            Email unique par run : test.jest.{timestamp}@gmail.com
│                            Tests séquentiels (userId partagé entre suites)
│
└── schemaService.test.js    Jest pur — tests unitaires isolés du reste de l'app
                             Tests synchrones (normalizeSequence) + asynchrones (bcrypt)
```

### Couverture des cas

**`tests/api.test.js`** — 21 tests d'intégration
| Suite | Nb | Cas couverts |
|-------|-----|-------------|
| `GET /api` | 1 | Health check |
| `POST /api/register` | 4 | Valide, email invalide, email dupliqué, corps vide |
| `POST /api/register-schema` | 3 | Schéma valide, userId manquant, séquence manquante |
| `POST /api/login` | 4 | Identifiants corrects, mauvais MDP, email inconnu, champs manquants |
| `POST /api/verify` | 3 | Token invalide, userId manquant, token manquant |
| `POST /api/verify-schema` | 3 | Bon schéma, mauvais schéma, userId manquant |
| `GET /api/logs` | 1 | Tableau de logs retourné |

**`tests/schemaService.test.js`** — 13 tests unitaires
| Suite | Nb | Cas couverts |
|-------|-----|-------------|
| `normalizeSequence` | 6 | String avec tirets, 4 points exact, < 4 points, vide, non-tableau, null |
| `hashSchema` | 3 | Hash bcrypt valide, salt aléatoire (2 hashs distincts), séquence courte |
| `verifySchema` | 4 | Séquence correcte, incorrecte, ordre inversé, trop courte |

### Résultat attendu

```
 PASS  tests/schemaService.test.js
 PASS  tests/api.test.js

Test Suites: 2 passed, 2 total
Tests:       34 passed, 34 total
Snapshots:   0 total
Time:        ~8s
```

---

## Base de données

Le projet utilise `node-json-db` — base de données JSON fichier, sans serveur externe. Adapté à un contexte de démonstration et de développement.

### Schéma de données

```json
{
  "users": {
    "550e8400-e29b-41d4-a716-446655440000": {
      "id"         : "550e8400-e29b-41d4-a716-446655440000",
      "email"      : "utilisateur@exemple.com",
      "password"   : "$2b$08$SALT22CHARSXXXXXXXXHASHEDPASSWORD31CHARS",
      "temp_secret": "JBSWY3DPEHPK3PXP",
      "schemaHash" : "$2b$08$SALT22CHARSXXXXXXXXHASHEDSCHEMA31CHARS"
    }
  }
}
```

| Champ | Type | Description |
|-------|------|-------------|
| `id` | UUID v4 | Identifiant unique généré à l'inscription |
| `email` | String | Adresse email (unicité vérifiée) |
| `password` | String | Hash bcrypt — jamais le mot de passe en clair |
| `temp_secret` | String base32 | Secret TOTP partagé avec l'app mobile |
| `schemaHash` | String | Hash bcrypt de la séquence normalisée |

> `password` et `schemaHash` sont des **hash bcrypt irréversibles** — même avec un accès direct à la base de données, il est cryptographiquement impossible de retrouver les valeurs originales.

---

## Logs

Les logs applicatifs sont gérés par **Winston v3** avec deux transports simultanés.

### Transports

| Transport | Destination | Persistance |
|-----------|-------------|-------------|
| `Console` | Terminal (stdout) | Volatile — perdue au redémarrage |
| `File` | `logs/app.log` | Persistante — conservée entre redémarrages |

### Format

```
[YYYY-MM-DD HH:mm:ss] [LEVEL] message
```

### Exemples de logs réels

```
[2026-03-25 14:32:01] [INFO]  Nouvel utilisateur inscrit : wilfried@gmail.com
[2026-03-25 14:32:10] [INFO]  Facteur 1 OK : wilfried@gmail.com
[2026-03-25 14:32:20] [INFO]  Facteur 2 OK : OTP validé pour 550e8400-...
[2026-03-25 14:32:25] [INFO]  Étape 3 (schéma) validée
[2026-03-25 14:32:25] [INFO]  3FA réussi pour 550e8400-...
[2026-03-25 14:35:00] [WARN]  Mot de passe incorrect pour : attaquant@gmail.com
[2026-03-25 14:35:05] [WARN]  Mot de passe incorrect pour : attaquant@gmail.com
[2026-03-25 14:35:10] [WARN]  Mot de passe incorrect pour : attaquant@gmail.com
[2026-03-25 14:35:10] [WARN]  [SIEM][HIGH] RULE-001 — Brute Force mot de passe | cible: attaquant@gmail.com | occurrences: 3
```

### Niveaux

| Niveau | Couleur UI | Cas d'usage |
|--------|------------|-------------|
| `INFO` | Bleu `#4cc9f0` | Événements normaux (inscription, authentification réussie, étapes validées) |
| `WARN` | Jaune `#ffc107` | Échecs d'authentification, alertes SIEM |
| `ERROR` | Rouge `#f87171` | Erreurs serveur inattendues (catch) |

Les logs sont consultables depuis l'interface web via le bouton **"Voir les logs"** sur le dashboard.

---

## Variables d'environnement

| Variable | Description | Défaut | Recommandé en production |
|----------|-------------|--------|--------------------------|
| `PORT` | Port d'écoute du serveur Express | `5000` | `443` (HTTPS) |
| `SALT_ROUNDS` | Coût bcrypt (rounds de hachage) | `10` | `12` |

**Impact de `SALT_ROUNDS` sur les performances :**

| Valeur | Temps de hash (~) | Usage recommandé |
|--------|-------------------|-----------------|
| `8` | ~10ms | Développement / démo |
| `10` | ~40ms | Défaut bcrypt |
| `12` | ~150ms | Production recommandé |
| `14` | ~600ms | Haute sécurité |

Chaque incrément de 1 **double** le temps de calcul (protection contre le brute-force CPU/GPU).

---

## Analyse de sécurité

### Mesures implémentées

| Vecteur d'attaque | Mesure | Implémentation |
|-------------------|--------|----------------|
| Brute-force mot de passe | Hachage bcrypt adaptatif + SIEM RULE-001 | `bcrypt.hash()` + fenêtre 3/5min |
| Rainbow table | Salt aléatoire 128 bits bcrypt | Intégré à bcrypt automatiquement |
| Replay d'OTP | Expiration 30 secondes TOTP | `speakeasy.totp.verify(window:1)` |
| Vol de token OTP | Fenêtre de validité ultra-courte | Code invalide après 30s |
| Énumération d'emails | SIEM RULE-004 | Seuil 5 tentatives / 5 min |
| Attaque schéma de points | Hash bcrypt irréversible + SIEM RULE-003 | `bcrypt.compare()` uniquement |
| Fuite base de données | Zéro donnée sensible en clair | Tous les secrets hachés en DB |
| Exposition de secrets | `.env` exclu du versioning | `.gitignore` + `.dockerignore` |
| Exposition des logs | `logs/` exclu du versioning | `.gitignore` |
| Flooding multi-facteurs | SIEM reset après succès | `siem.reset()` post-authentification |

### Limites et améliorations possibles en production

- Ajouter **HTTPS/TLS** (le protocole HTTP expose les tokens OTP en transit)
- Implémenter un **rate limiting** HTTP (ex: `express-rate-limit`) en complément du SIEM
- Remplacer `node-json-db` par une base relationnelle avec **chiffrement au repos**
- Ajouter une **durée de session** post-authentification (JWT avec expiration)
- Persister l'état du SIEM en base (actuellement en mémoire — perdu au redémarrage)

---

## Technologies

### Backend

| Bibliothèque | Version | Rôle |
|---|---|---|
| `express` | ^5.2.1 | Framework web HTTP/REST |
| `speakeasy` | ^2.0.0 | TOTP RFC 6238 — génération et vérification OTP |
| `bcrypt` | ^6.0.0 | Hachage Blowfish adaptatif (mots de passe + schéma) |
| `uuid` | ^9.0.1 | Génération d'identifiants UUID v4 |
| `node-json-db` | ^2.6.0 | Base de données JSON avec chemins de type XPath |
| `dotenv` | ^17.3.1 | Chargement des variables d'environnement depuis `.env` |
| `winston` | ^3.19.0 | Logger multi-transport avec formatage personnalisé |

### Frontend

| Bibliothèque | Source | Rôle |
|---|---|---|
| `qrcodejs` | CDN jsdelivr@1.0.0 | Génération du QR code `otpauth://` côté client |

### Outillage & DevOps

| Outil | Version | Rôle |
|---|---|---|
| `jest` | ^30.3.0 | Framework de tests JavaScript |
| `supertest` | ^7.2.2 | Requêtes HTTP sur instance Express en mémoire |
| `nodemon` | ^3.1.14 | Redémarrage automatique en développement |
| Docker | - | Conteneurisation Node.js 18 Alpine |
| Docker Compose | - | Orchestration + volumes persistants |

---

## Auteur

**Wilfried NWAHA**
Bachelor 3 — Développement & Conception d'Applications

Dépôt GitHub : [https://github.com/Wil202/3FA-speakeasy](https://github.com/Wil202/3FA-speakeasy)
