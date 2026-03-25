const rules = require('../siem/rules.json')
const logger = require('./logService')

var evenements = {}

function enregistrer(type, cible) {
    var maintenant = Date.now()
    var cle = type + ':' + cible

    if (!evenements[cle]) evenements[cle] = []

    evenements[cle].push(maintenant)

    var regle = null
    for (var i = 0; i < rules.rules.length; i++) {
        if (rules.rules[i].evenement === type) {
            regle = rules.rules[i]
            break
        }
    }

    if (!regle) return

    var fenetreMs = regle.fenetre_secondes * 1000
    var recents = evenements[cle].filter(function(t) {
        return maintenant - t <= fenetreMs
    })

    evenements[cle] = recents

    if (recents.length >= regle.seuil) {
        var msg = '[SIEM][' + regle.niveau + '] ' + regle.id + ' — ' + regle.nom + ' | cible: ' + cible + ' | occurrences: ' + recents.length
        if (regle.action === 'ALERT') {
            logger.warn(msg)
        } else {
            logger.info(msg)
        }
        evenements[cle] = []
    }
}

function reset(type, cible) {
    var cle = type + ':' + cible
    evenements[cle] = []
}

module.exports = { enregistrer, reset }
