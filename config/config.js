require('dotenv').config()

const config = {
    bcrypt: {
        saltRounds: parseInt(process.env.SALT_ROUNDS) || 10
    },
    port: process.env.PORT || 5000
}

module.exports = config
