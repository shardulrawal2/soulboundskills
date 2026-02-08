const { hashData } = require('./utils/hash');
const fs = require('fs');

const password = 'secret123';
const correctHash = hashData(password);

console.log('Password:', password);
console.log('Full Hash:', correctHash);
console.log('Hash Length:', correctHash.length);

const admins = [
    {
        "adminId": "INST_001",
        "name": "Demo Institute",
        "passwordHash": correctHash
    }
];

fs.writeFileSync('./admins.json', JSON.stringify(admins, null, 2));
console.log('\nUpdated admins.json with correct hash');
