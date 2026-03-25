const bcrypt = require('bcrypt');
const config = require('../config/config');
const logger = require('./logService');

const normalizeSequence = (sequence) => {
  if (!Array.isArray(sequence) || sequence.length < 4) {
    throw new Error('Le schéma doit contenir au moins 4 points');
  }
  return sequence.join('-');
};

const hashSchema = async (sequence) => {
  const normalized = normalizeSequence(sequence);
  return bcrypt.hash(normalized, config.bcrypt.saltRounds);
};

const verifySchema = async (submittedSequence, storedHash) => {
  try {
    const normalized = normalizeSequence(submittedSequence);
    const isMatch    = await bcrypt.compare(normalized, storedHash);

    if (isMatch) {
      logger.info('Étape 3 (schéma) validée');
    } else {
      logger.warn('Schéma incorrect');
    }

    return isMatch;
  } catch (err) {
    logger.warn(`Erreur validation schéma : ${err.message}`);
    return false;
  }
};

module.exports = { hashSchema, verifySchema, normalizeSequence };
