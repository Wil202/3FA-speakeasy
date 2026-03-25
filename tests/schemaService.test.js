const { normalizeSequence, hashSchema, verifySchema } = require('../services/schemaService')

describe('normalizeSequence', () => {

    test('convertit un tableau en string avec tirets', () => {
        var result = normalizeSequence([0, 4, 8, 5, 2])
        expect(result).toBe('0-4-8-5-2')
    })

    test('fonctionne avec exactement 4 points', () => {
        var result = normalizeSequence([1, 2, 3, 4])
        expect(result).toBe('1-2-3-4')
    })

    test('lance une erreur si moins de 4 points', () => {
        expect(() => normalizeSequence([0, 1, 2])).toThrow('Le schéma doit contenir au moins 4 points')
    })

    test('lance une erreur si tableau vide', () => {
        expect(() => normalizeSequence([])).toThrow()
    })

    test('lance une erreur si ce n\'est pas un tableau', () => {
        expect(() => normalizeSequence('0-1-2-3')).toThrow()
    })

    test('lance une erreur si null passé', () => {
        expect(() => normalizeSequence(null)).toThrow()
    })

})

describe('hashSchema', () => {

    test('retourne un hash bcrypt non vide', async () => {
        var hash = await hashSchema([0, 1, 2, 3])
        expect(typeof hash).toBe('string')
        expect(hash.startsWith('$2b$')).toBe(true)
    })

    test('deux appels donnent des hashs différents (salt aléatoire)', async () => {
        var hash1 = await hashSchema([0, 1, 2, 3])
        var hash2 = await hashSchema([0, 1, 2, 3])
        expect(hash1).not.toBe(hash2)
    })

    test('lance une erreur si séquence trop courte', async () => {
        await expect(hashSchema([0, 1])).rejects.toThrow()
    })

})

describe('verifySchema', () => {

    test('retourne true si la séquence correspond au hash', async () => {
        var hash = await hashSchema([0, 4, 8, 5, 2])
        var result = await verifySchema([0, 4, 8, 5, 2], hash)
        expect(result).toBe(true)
    })

    test('retourne false si la séquence ne correspond pas', async () => {
        var hash = await hashSchema([0, 4, 8, 5, 2])
        var result = await verifySchema([0, 1, 2, 3, 4], hash)
        expect(result).toBe(false)
    })

    test('retourne false si l\'ordre est différent', async () => {
        var hash = await hashSchema([0, 4, 8, 5, 2])
        var result = await verifySchema([2, 5, 8, 4, 0], hash)
        expect(result).toBe(false)
    })

    test('retourne false si séquence trop courte', async () => {
        var hash = await hashSchema([0, 4, 8, 5, 2])
        var result = await verifySchema([0, 1], hash)
        expect(result).toBe(false)
    })

})
