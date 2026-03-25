# 3FA Speakeasy

Projet Bachelor 3 — Application web d'authentification à **triple facteur (3FA)** développée avec Node.js et Express.js.

---

## Sommaire

- [Présentation](#présentation)
- [Les 3 facteurs](#les-3-facteurs)
- [Prérequis](#prérequis)
- [Installation](#installation)
- [Lancement](#lancement)
- [Structure du projet](#structure-du-projet)
- [API — Endpoints](#api--endpoints)
- [Flux complets](#flux-complets)
- [Base de données](#base-de-données)
- [Logs](#logs)
- [Variables d'environnement](#variables-denvironnement)
- [Sécurité](#sécurité)
- [Technologies](#technologies)
- [Auteur](#auteur)

---

## Présentation

L'authentification classique par mot de passe seul ne suffit plus face aux attaques modernes (brute-force, phishing, fuite de base de données). Ce projet implémente une authentification à **3 facteurs indépendants** : même si un facteur est compromis, les deux autres protègent le compte.

L'application est une **Single Page Application (SPA)** sans framework frontend — HTML/CSS/JS pur côté client, Node.js/Express côté serveur.

---

## Les 3 facteurs

### Facteur 1 — Mot de passe (ce que tu sais)

Le mot de passe est haché avec **bcrypt** avant d'être stocké. bcrypt est un algorithme de hachage intentionnellement lent qui intègre un salt aléatoire à chaque hash, ce qui le rend résistant aux attaques par rainbow table et brute-force.

```
Mot de passe brut  →  bcrypt.hash(password, saltRounds)  →  $2b$08$xyz...
```

À la connexion, `bcrypt.compare()` recalcule le hash et compare — le mot de passe en clair n'est jamais stocké nulle part.

### Facteur 2 — Code OTP TOTP (ce que tu possèdes)

Basé sur le standard **TOTP (Time-based One-Time Password)** via la bibliothèque Speakeasy.

Fonctionnement :
1. À l'inscription, le serveur génère un secret unique en base32 par utilisateur
2. Ce secret est encodé dans une URL `otpauth://` affichée en QR code
3. L'utilisateur scanne avec Google Authenticator ou Authy
4. L'appli mobile génère un code à 6 chiffres qui change toutes les **30 secondes**
5. À la connexion, `speakeasy.totp.verify()` vérifie le code avec `window: 1` (tolérance ±30 secondes pour les décalages d'horloge)

### Facteur 3 — Schéma de points (ce que tu es)

Une grille de 9 points (3×3) sur laquelle l'utilisateur clique dans un ordre précis.

Fonctionnement :
1. La séquence cliquée `[0, 4, 8, 5, 2]` est convertie en string `"0-4-8-5-2"`
2. Cette string est hachée avec bcrypt et stockée en base
3. À la connexion, la séquence soumise est normalisée et comparée au hash stocké via `bcrypt.compare()`
4. Minimum **4 points** requis

---

## Prérequis

- **Node.js** v18 ou supérieur
- **npm** v8 ou supérieur
- **Google Authenticator** ou **Authy** installé sur un smartphone

Vérifier les versions installées :
```bash
node --version
npm --version
```

---

## Installation

Cloner le dépôt et installer les dépendances :

```bash
git clone <url-du-repo>
cd 3fa-speakeasy
npm install
```

Créer le fichier `.env` à la racine du projet :

```bash
PORT=5000
SALT_ROUNDS=8
```

> Le fichier `.env` ne doit jamais être commité (déjà dans `.gitignore`).

---

## Lancement

```bash
npm start
```

Le terminal affiche :
```
Serveur wilfried sur le port 5000
```

Ouvrir `http://localhost:5000` dans le navigateur.

---

## Structure du projet

```
3fa-speakeasy/
│
├── config/
│   └── config.js            Paramètres centralisés via dotenv
│
├── services/
│   ├── schemaService.js     Normalisation, hash et vérification du schéma
│   └── logService.js        Logger Winston (terminal + fichier)
│
├── public/
│   ├── index.html           Interface principale (inscription + connexion + dashboard)
│   └── logs.html            Page de visualisation des logs
│
├── logs/
│   └── app.log              Historique des logs (généré automatiquement)
│
├── index.js                 Serveur Express — toutes les routes API
├── myDataBase.json          Base de données JSON locale (node-json-db)
├── .env                     Variables d'environnement (non commité)
├── .gitignore
├── package.json
└── README.md
```

---

## API — Endpoints

### `GET /api`
Vérification que le serveur tourne.

**Réponse :**
```json
{ "message": "Bienvenue sur API 3FA" }
```

---

### `POST /api/register`
Créer un nouveau compte utilisateur.

**Corps de la requête :**
```json
{
  "email": "utilisateur@exemple.com",
  "password": "monmotdepasse"
}
```

**Réponse succès (200) :**
```json
{
  "id": "uuid-généré",
  "secret": "BASE32SECRET",
  "otpauth_url": "otpauth://totp/3FA%20Speakeasy:..."
}
```

**Erreurs possibles :**
- `400` — Email invalide
- `400` — Email déjà utilisé
- `500` — Erreur serveur

---

### `POST /api/register-schema`
Enregistrer le schéma de points après l'inscription.

**Corps de la requête :**
```json
{
  "userId": "uuid-de-lutilisateur",
  "sequence": [0, 4, 8, 5, 2]
}
```

**Réponse succès (200) :**
```json
{ "message": "Schéma enregistré" }
```

---

### `POST /api/login`
Vérifier l'email et le mot de passe (facteur 1).

**Corps de la requête :**
```json
{
  "email": "utilisateur@exemple.com",
  "password": "monmotdepasse"
}
```

**Réponse succès (200) :**
```json
{ "success": true, "userId": "uuid-de-lutilisateur" }
```

**Erreurs possibles :**
- `401` — Email introuvable
- `401` — Mot de passe incorrect

---

### `POST /api/verify`
Vérifier le code OTP (facteur 2).

**Corps de la requête :**
```json
{
  "userId": "uuid-de-lutilisateur",
  "token": "123456"
}
```

**Réponse succès (200) :**
```json
{ "verified": true }
```

**Erreur :**
- `401` — Code OTP incorrect ou expiré

---

### `POST /api/verify-schema`
Vérifier le schéma de points (facteur 3).

**Corps de la requête :**
```json
{
  "userId": "uuid-de-lutilisateur",
  "sequence": [0, 4, 8, 5, 2]
}
```

**Réponse succès (200) :**
```json
{ "success": true, "message": "Authentification 3FA réussie !" }
```

**Erreur :**
- `401` — Schéma incorrect

---

### `GET /api/logs`
Récupérer l'historique des logs applicatifs (du plus récent au plus ancien).

**Réponse :**
```json
{
  "logs": [
    "[2026-03-25 14:32:30] [INFO] 3FA réussi pour uuid-...",
    "[2026-03-25 14:32:15] [INFO] Facteur 2 OK : OTP validé pour uuid-..."
  ]
}
```

---

## Flux complets

### Inscription (3 étapes)

```
Etape 1 : Email + mot de passe
          ↓ POST /api/register
          ← reçoit id, secret, otpauth_url

Etape 2 : QR code généré avec otpauth_url
          → Scanner avec Google Authenticator

Etape 3 : Dessiner le schéma de points (min. 4 points)
          ↓ POST /api/register-schema
          ← Schéma haché et sauvegardé
```

### Connexion (3 facteurs)

```
Facteur 1 : Email + mot de passe
            ↓ POST /api/login
            ← reçoit userId

Facteur 2 : Code OTP à 6 chiffres (depuis l'appli mobile)
            ↓ POST /api/verify
            ← verified: true

Facteur 3 : Reproduire le schéma de points dans le même ordre
            ↓ POST /api/verify-schema
            ← success: true → accès au dashboard
```

---

## Base de données

Le projet utilise `node-json-db` — une base de données stockée localement dans `myDataBase.json`. Adapté pour un projet de démonstration, pas besoin d'installer MongoDB ou PostgreSQL.

Structure d'un utilisateur stocké :

```json
{
  "users": {
    "uuid-généré": {
      "id": "uuid-généré",
      "email": "utilisateur@exemple.com",
      "password": "$2b$08$hashedpassword...",
      "temp_secret": "BASE32SECRETKEY",
      "schemaHash": "$2b$08$hashedschema..."
    }
  }
}
```

> `password` et `schemaHash` sont toujours hachés — jamais de données sensibles en clair.

---

## Logs

Les logs sont gérés par **Winston** et écrits en deux endroits simultanément :

- **Terminal** — visible en temps réel pendant l'exécution du serveur
- **`logs/app.log`** — fichier persistant, conservé entre les redémarrages

Format des logs :
```
[2026-03-25 14:32:01] [INFO]  Nouvel utilisateur inscrit : test@gmail.com
[2026-03-25 14:32:10] [INFO]  Facteur 1 OK : test@gmail.com
[2026-03-25 14:32:20] [INFO]  Facteur 2 OK : OTP validé pour uuid-...
[2026-03-25 14:32:30] [INFO]  3FA réussi pour uuid-...
[2026-03-25 14:35:00] [WARN]  Mot de passe incorrect pour : test@gmail.com
[2026-03-25 14:35:10] [WARN]  OTP incorrect pour uuid-...
```

Les logs sont aussi consultables depuis l'interface web via le bouton **"Voir les logs"** sur le dashboard (page `logs.html`).

---

## Variables d'environnement

| Variable | Description | Valeur par défaut |
|----------|-------------|-------------------|
| `PORT` | Port d'écoute du serveur | `5000` |
| `SALT_ROUNDS` | Nombre de rounds bcrypt | `10` |

`SALT_ROUNDS` à 8 est suffisant pour un environnement de développement/démo. En production, 12 est recommandé.

---

## Sécurité

- Les mots de passe ne sont **jamais stockés en clair** — bcrypt avec salt aléatoire
- Le schéma de points est **haché de manière irréversible** — impossible de retrouver la séquence depuis le hash
- Les codes OTP **expirent toutes les 30 secondes** — usage unique
- L'email est **unique** — vérification à l'inscription pour éviter les doublons
- Le fichier `.env` est **exclu du versioning** via `.gitignore`
- Le dossier `logs/` est **exclu du versioning** pour ne pas exposer les traces d'activité

---

## Technologies

| Bibliothèque | Version | Rôle |
|---|---|---|
| express | ^5.2.1 | Framework web HTTP |
| speakeasy | ^2.0.0 | Génération et vérification TOTP |
| bcrypt | ^6.0.0 | Hachage sécurisé |
| uuid | ^13.0.0 | Génération d'identifiants uniques |
| node-json-db | ^2.6.0 | Base de données JSON locale |
| dotenv | ^16.0.0 | Variables d'environnement |
| winston | ^3.0.0 | Système de logs |
| nodemon | ^3.1.14 | Rechargement automatique (dev) |
| qrcodejs (CDN) | 1.0.0 | Génération du QR code côté client |

---

## Auteur

**Wilfried NWAHA**
Bachelor 3 — Développement & Conception d'Applications
