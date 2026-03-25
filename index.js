const express = require('express');
const speakeasy = require('speakeasy');
const uuid = require('uuid');
const bcrypt = require('bcrypt');
const path = require('path');
const { JsonDB, Config } = require('node-json-db');
const { hashSchema, verifySchema } = require('./services/schemaService');
const config = require('./config/config');
const logger = require('./services/logService');
const siem = require('./services/siemService');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const db = new JsonDB(new Config('myDataBase', true, false, '/'));
const PORT = config.port;

app.get('/api', (req, res) => res.json({ message: 'Bienvenue sur API 3FA' }));

app.post('/api/register', async (req, res) => {
    const { email, password } = req.body;
    if (!email || !email.includes('@')) {
        return res.status(400).json({ message: 'Email invalide' });
    }
    try {
        let existingUsers = {};
        try { existingUsers = await db.getData('/users'); } catch(e) {}
        for (const key in existingUsers) {
            if (existingUsers[key].email === email) {
                logger.warn('Tentative inscription avec email déjà utilisé : ' + email)
                siem.enregistrer('register_duplicate', email)
                return res.status(400).json({ message: 'Cet email est déjà utilisé' });
            }
        }

        const id = uuid.v4();
        const hashedPassword = await bcrypt.hash(password, config.bcrypt.saltRounds);
        const temp_secret = speakeasy.generateSecret({ name: '3FA Speakeasy' });

        await db.push(`/users/${id}`, {
            id,
            email,
            password: hashedPassword,
            temp_secret: temp_secret.base32,
            schemaHash: null
        });

        logger.info('Nouvel utilisateur inscrit : ' + email)
        res.json({ id, secret: temp_secret.base32, otpauth_url: temp_secret.otpauth_url });
    } catch (error) {
        logger.error('Erreur inscription : ' + error.message)
        res.status(500).json({ message: 'Erreur lors de inscription' });
    }
});

app.post('/api/register-schema', async (req, res) => {
    const { userId, sequence } = req.body;
    if (!userId || !sequence) {
        return res.status(400).json({ message: 'userId et sequence sont requis' });
    }
    try {
        const userPath = `/users/${userId}`;
        const user = await db.getData(userPath);
        const schemaHash = await hashSchema(sequence);
        await db.push(userPath, { ...user, schemaHash });
        res.json({ message: 'Schéma enregistré' });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Erreur lors denregistrement du schéma' });
    }
});

app.post('/api/login', async (req, res) => {
    const { email, password } = req.body;
    if (!email || !password) {
        return res.status(400).json({ message: 'Email et mot de passe requis' });
    }
    try {
        const users = await db.getData('/users');
        let user = null;
        for (const key in users) {
            if (users[key].email === email) {
                user = users[key];
                break;
            }
        }
        if (!user) {
            siem.enregistrer('email_not_found', email)
            return res.status(401).json({ success: false, message: 'Email introuvable' });
        }
        const match = await bcrypt.compare(password, user.password);
        if (match) {
            logger.info('Facteur 1 OK : ' + email)
            siem.reset('login_failed', email)
            res.json({ success: true, userId: user.id });
        } else {
            logger.warn('Mot de passe incorrect pour : ' + email)
            siem.enregistrer('login_failed', email)
            res.status(401).json({ success: false, message: 'Mot de passe incorrect' });
        }
    } catch (error) {
        logger.error('Erreur login : ' + error.message)
        res.status(500).json({ message: 'Erreur serveur' });
    }
});

app.post('/api/verify', async (req, res) => {
    const { userId, token } = req.body;
    if (!userId || !token) {
        return res.status(400).json({ message: 'userId et token sont requis' });
    }
    try {
        const user = await db.getData(`/users/${userId}`);
        const secret = user.temp_secret;

        const verified = speakeasy.totp.verify({
            secret,
            encoding: 'base32',
            token,
            window: 1
        });

        if (verified) {
            logger.info('Facteur 2 OK : OTP validé pour ' + userId)
            siem.reset('otp_failed', userId)
            res.json({ verified: true });
        } else {
            logger.warn('OTP incorrect pour ' + userId)
            siem.enregistrer('otp_failed', userId)
            res.status(401).json({ verified: false, message: 'Code OTP incorrect ou expiré' });
        }
    } catch (error) {
        logger.error('Erreur vérification OTP : ' + error.message)
        res.status(500).json({ message: 'Erreur lors de la vérification OTP' });
    }
});

app.post('/api/verify-schema', async (req, res) => {
    const { userId, sequence } = req.body;
    if (!userId || !sequence) {
        return res.status(400).json({ message: 'userId et sequence sont requis' });
    }
    try {
        const user = await db.getData(`/users/${userId}`);
        if (!user.schemaHash) {
            return res.status(400).json({ message: 'Aucun schéma enregistré pour cet utilisateur' });
        }
        const isValid = await verifySchema(sequence, user.schemaHash);
        if (isValid) {
            logger.info('3FA réussi pour ' + userId)
            siem.reset('schema_failed', userId)
            res.json({ success: true, message: 'Authentification 3FA réussie !' });
        } else {
            logger.warn('Schéma incorrect pour ' + userId)
            siem.enregistrer('schema_failed', userId)
            res.status(401).json({ success: false, message: 'Schéma incorrect' });
        }
    } catch (error) {
        logger.error('Erreur vérification schéma : ' + error.message)
        res.status(500).json({ message: 'Erreur lors de la vérification du schéma' });
    }
});

app.get('/api/logs', (req, res) => {
    const logPath = path.join(__dirname, 'logs/app.log')
    const fs = require('fs')
    if (!fs.existsSync(logPath)) {
        return res.json({ logs: [] })
    }
    const content = fs.readFileSync(logPath, 'utf-8')
    const lines = content.trim().split('\n').filter(l => l.length > 0)
    res.json({ logs: lines.reverse() })
})

if (require.main === module) {
    app.listen(PORT, () => console.log(`Serveur wilfried démarré sur le port ${PORT}`))
}

module.exports = app
