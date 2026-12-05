const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const projectId = 'wadi-bina-f9a77';
const dataPath = path.join(__dirname, '..', 'data.json');
const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));

if (!Array.isArray(data.systemusers)) {
    throw new Error('data.json does not contain a systemusers array.');
}

const aliases = data.systemusers.map(user => {
    const username = String(user.username || '').trim();
    if (!username) {
        throw new Error('Every user must have a username.');
    }

    const normalizedUsername = username.normalize('NFC').toLocaleLowerCase('ar');
    const hash = createHash('sha256')
        .update(normalizedUsername, 'utf8')
        .digest('hex')
        .slice(0, 40);

    return {
        username,
        loginEmail: `u-${hash}@${projectId}.firebaseapp.com`
    };
});

console.log(JSON.stringify(aliases, null, 2));
