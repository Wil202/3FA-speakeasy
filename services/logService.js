const winston = require('winston')
const path = require('path')

const logger = winston.createLogger({
    level: 'info',
    format: winston.format.combine(
        winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
        winston.format.printf(({ timestamp, level, message }) => {
            return '[' + timestamp + '] [' + level.toUpperCase() + '] ' + message
        })
    ),
    transports: [
        new winston.transports.Console(),
        new winston.transports.File({
            filename: path.join(__dirname, '../logs/app.log')
        })
    ]
})

function info(message) {
    logger.info(message)
}

function warn(message) {
    logger.warn(message)
}

function error(message) {
    logger.error(message)
}

module.exports = { info, warn, error }
