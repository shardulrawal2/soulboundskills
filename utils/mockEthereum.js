const crypto = require("crypto");

/**
 * Generates a mock Ethereum Sepolia anchoring object.
 * This is used for demo stability and simulated blockchain immutability.
 * 
 * @param {string} certificateId 
 * @param {string} hash 
 * @returns {object}
 */
function mockEthereumAnchor(certificateId, hash) {
    return {
        enabled: true,
        mock: true,
        network: "Ethereum",
        chain: "Sepolia",
        txHash: "0x" + crypto.randomBytes(32).toString("hex"),
        blockNumber: Math.floor(1000000 + Math.random() * 500000),
        confirmations: 12,
        status: "CONFIRMED",
        anchoredAt: new Date().toISOString()
    };
}

module.exports = { mockEthereumAnchor };
