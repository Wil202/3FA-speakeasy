const request = require('supertest')
const app = require('../index')

var userId = null
var testEmail = 'test.jest.' + Date.now() + '@gmail.com'
var testPassword = 'motdepasse123'

describe('GET /api', () => {

    test('répond avec un message de bienvenue', async () => {
        var res = await request(app).get('/api')
        expect(res.statusCode).toBe(200)
        expect(res.body).toHaveProperty('message')
    })

})

describe('POST /api/register', () => {

    test('crée un compte avec email et mot de passe valides', async () => {
        var res = await request(app)
            .post('/api/register')
            .send({ email: testEmail, password: testPassword })

        expect(res.statusCode).toBe(200)
        expect(res.body).toHaveProperty('id')
        expect(res.body).toHaveProperty('secret')
        expect(res.body).toHaveProperty('otpauth_url')

        userId = res.body.id
    })

    test('refuse un email invalide', async () => {
        var res = await request(app)
            .post('/api/register')
            .send({ email: 'pasvalide', password: testPassword })

        expect(res.statusCode).toBe(400)
        expect(res.body).toHaveProperty('message')
    })

    test('refuse si email déjà utilisé', async () => {
        var res = await request(app)
            .post('/api/register')
            .send({ email: testEmail, password: testPassword })

        expect(res.statusCode).toBe(400)
        expect(res.body.message).toBe('Cet email est déjà utilisé')
    })

    test('refuse si corps vide', async () => {
        var res = await request(app)
            .post('/api/register')
            .send({})

        expect(res.statusCode).toBe(400)
    })

})

describe('POST /api/register-schema', () => {

    test('enregistre un schéma valide', async () => {
        var res = await request(app)
            .post('/api/register-schema')
            .send({ userId: userId, sequence: [0, 4, 8, 5, 2] })

        expect(res.statusCode).toBe(200)
        expect(res.body.message).toBe('Schéma enregistré')
    })

    test('refuse si userId manquant', async () => {
        var res = await request(app)
            .post('/api/register-schema')
            .send({ sequence: [0, 1, 2, 3] })

        expect(res.statusCode).toBe(400)
    })

    test('refuse si sequence manquante', async () => {
        var res = await request(app)
            .post('/api/register-schema')
            .send({ userId: userId })

        expect(res.statusCode).toBe(400)
    })

})

describe('POST /api/login', () => {

    test('retourne userId avec identifiants corrects', async () => {
        var res = await request(app)
            .post('/api/login')
            .send({ email: testEmail, password: testPassword })

        expect(res.statusCode).toBe(200)
        expect(res.body.success).toBe(true)
        expect(res.body).toHaveProperty('userId')
    })

    test('refuse avec mauvais mot de passe', async () => {
        var res = await request(app)
            .post('/api/login')
            .send({ email: testEmail, password: 'mauvaismdp' })

        expect(res.statusCode).toBe(401)
        expect(res.body.message).toBe('Mot de passe incorrect')
    })

    test('refuse avec email inconnu', async () => {
        var res = await request(app)
            .post('/api/login')
            .send({ email: 'inconnu@gmail.com', password: testPassword })

        expect(res.statusCode).toBe(401)
        expect(res.body.message).toBe('Email introuvable')
    })

    test('refuse si champs manquants', async () => {
        var res = await request(app)
            .post('/api/login')
            .send({ email: testEmail })

        expect(res.statusCode).toBe(400)
    })

})

describe('POST /api/verify', () => {

    test('refuse un token invalide', async () => {
        var res = await request(app)
            .post('/api/verify')
            .send({ userId: userId, token: '000000' })

        expect(res.statusCode).toBe(401)
        expect(res.body.verified).toBe(false)
    })

    test('refuse si userId manquant', async () => {
        var res = await request(app)
            .post('/api/verify')
            .send({ token: '123456' })

        expect(res.statusCode).toBe(400)
    })

    test('refuse si token manquant', async () => {
        var res = await request(app)
            .post('/api/verify')
            .send({ userId: userId })

        expect(res.statusCode).toBe(400)
    })

})

describe('POST /api/verify-schema', () => {

    test('valide le bon schéma', async () => {
        var res = await request(app)
            .post('/api/verify-schema')
            .send({ userId: userId, sequence: [0, 4, 8, 5, 2] })

        expect(res.statusCode).toBe(200)
        expect(res.body.success).toBe(true)
    })

    test('refuse un mauvais schéma', async () => {
        var res = await request(app)
            .post('/api/verify-schema')
            .send({ userId: userId, sequence: [1, 2, 3, 4, 5] })

        expect(res.statusCode).toBe(401)
        expect(res.body.success).toBe(false)
    })

    test('refuse si userId manquant', async () => {
        var res = await request(app)
            .post('/api/verify-schema')
            .send({ sequence: [0, 4, 8, 5, 2] })

        expect(res.statusCode).toBe(400)
    })

})

describe('GET /api/logs', () => {

    test('retourne un tableau de logs', async () => {
        var res = await request(app).get('/api/logs')
        expect(res.statusCode).toBe(200)
        expect(res.body).toHaveProperty('logs')
        expect(Array.isArray(res.body.logs)).toBe(true)
    })

})
