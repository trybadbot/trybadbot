'use strict';
const fs = require('fs');

module.exports = {
    get: async (id) => {
        let rawdata = await fs.readFileSync(`./servers/${id}.json`);
        return JSON.parse(rawdata);
    },
    set: (id, newdata) => {
        let data = JSON.stringify(newdata);
        fs.writeFileSync(`./servers/${id}.json`, data);
    }
};