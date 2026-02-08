const express = require('express');
const fs = require('fs');
const path = require('path');
const { hashData } = require('./utils/hash');
const { v4: uuidv4 } = require('uuid');
const multer = require('multer');
const { exec } = require('child_process');
const { mockEthereumAnchor } = require('./utils/mockEthereum');

const USE_MOCK_ETHEREUM = true;

// OpenTimestamps configuration (System-level CLI)
// Verified path for this environment
const OTS_EXECUTABLE = '"C:\\Users\\SHARDUL\\AppData\\Roaming\\Python\\Python313\\Scripts\\ots.exe"';
const OTS_INPUTS_DIR = path.join(__dirname, 'ots-inputs');
const OTS_PROOFS_DIR = path.join(__dirname, 'ots-proofs');

// Ensure OTS directories exist
if (!fs.existsSync(OTS_INPUTS_DIR)) fs.mkdirSync(OTS_INPUTS_DIR);
if (!fs.existsSync(OTS_PROOFS_DIR)) fs.mkdirSync(OTS_PROOFS_DIR);

// Configure multer for memory storage
const upload = multer({ storage: multer.memoryStorage() });

const app = express();
const PORT = process.env.PORT || 3000;

// Enable JSON request parsing
app.use(express.json());

// Enable CORS manually for hackathon simplicity
app.use((req, res, next) => {
    res.header("Access-Control-Allow-Origin", "*");
    res.header("Access-Control-Allow-Headers", "*");
    res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    if (req.method === 'OPTIONS') {
        return res.sendStatus(200);
    }
    next();
});

// Load the registry file from disk
const REGISTRY_PATH = path.join(__dirname, 'registry.json');
const ADMINS_PATH = path.join(__dirname, 'admins.json');
let registry = [];
let admins = [];

// Load Registry
try {
    const data = fs.readFileSync(REGISTRY_PATH, 'utf8');
    registry = JSON.parse(data);
    console.log(`Loaded ${registry.length} certificates from registry.`);
} catch (err) {
    console.error('Error loading registry:', err.message);
    registry = [];
}

// Load Admins
try {
    const data = fs.readFileSync(ADMINS_PATH, 'utf8');
    admins = JSON.parse(data);
    console.log(`Loaded ${admins.length} admins.`);
} catch (err) {
    console.error('Error loading admins:', err.message);
    admins = [];
}

// Helper: Save Admins
const saveAdmins = () => {
    try {
        fs.writeFileSync(ADMINS_PATH, JSON.stringify(admins, null, 2));
    } catch (err) {
        console.error("Error saving admins:", err);
    }
};

// Start Server
app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});

// --- ADMIN AUTH & MANAGEMENT ---

// POST /admin/login
app.post('/admin/login', (req, res) => {
    const { adminId, password } = req.body;
    console.log('Login attempt:', { adminId, password });
    const admin = admins.find(a => a.adminId === adminId);

    if (!admin) {
        console.log('Admin not found:', adminId);
        return res.status(401).json({ error: "Invalid credentials" });
    }

    const hashedInput = hashData(password);
    console.log('Hashed input:', hashedInput);
    console.log('Stored hash:', admin.passwordHash);
    console.log('Match:', hashedInput === admin.passwordHash);

    if (hashedInput !== admin.passwordHash) {
        return res.status(401).json({ error: "Invalid credentials" });
    }

    // Success - return basic info (no JWT, just success)
    res.json({
        message: "Login successful",
        admin: {
            adminId: admin.adminId,
            name: admin.name
        }
    });
});

// POST /admin/add
app.post('/admin/add', (req, res) => {
    const { newAdminId, name, password, requestingAdminId } = req.body;

    // Simple check: Requesting admin must exist (In real app, check session)
    if (!admins.find(a => a.adminId === requestingAdminId)) {
        return res.status(403).json({ error: "Unauthorized" });
    }

    if (admins.find(a => a.adminId === newAdminId)) {
        return res.status(400).json({ error: "Admin ID already exists" });
    }

    admins.push({
        adminId: newAdminId,
        name,
        passwordHash: hashData(password)
    });
    saveAdmins();

    res.json({ message: "Admin added successfully" });
});

// POST /admin/remove
app.post('/admin/remove', (req, res) => {
    const { targetAdminId, requestingAdminId } = req.body;

    if (!admins.find(a => a.adminId === requestingAdminId)) {
        return res.status(403).json({ error: "Unauthorized" });
    }

    if (targetAdminId === requestingAdminId) {
        return res.status(400).json({ error: "Cannot delete yourself" });
    }

    const initialLength = admins.length;
    admins = admins.filter(a => a.adminId !== targetAdminId);

    if (admins.length === initialLength) {
        return res.status(404).json({ error: "Admin not found" });
    }

    saveAdmins();
    res.json({ message: "Admin removed successfully" });
});

// GET /admins (Simple list)
app.get('/admins', (req, res) => {
    const safeList = admins.map(({ adminId, name }) => ({ adminId, name }));
    res.json(safeList);
});

// POST /admin/list (legacy/authorized)
app.post('/admin/list', (req, res) => {
    const { requestingAdminId } = req.body;
    if (!admins.find(a => a.adminId === requestingAdminId)) {
        return res.status(403).json({ error: "Unauthorized" });
    }
    const safeList = admins.map(({ adminId, name }) => ({ adminId, name }));
    res.json(safeList);
});


// --- PUBLIC ENDPOINTS ---

// GET /health
app.get('/health', (req, res) => {
    res.json({ status: "Backend running" });
});

// GET /certificates (Dashboard) - Now requires Admin Context ideally, but open for hackathon view
app.get('/certificates', (req, res) => {
    res.json(registry);
});

// POST /reset-demo
app.post('/reset-demo', (req, res) => {
    registry = [];
    try {
        fs.writeFileSync(REGISTRY_PATH, JSON.stringify(registry, null, 2));
        res.json({ message: "System reset to clean state." });
    } catch (err) {
        res.status(500).json({ error: 'Failed to reset system' });
    }
});


// --- SECURE ENDPOINTS ---

// POST /certificate/revoke (Updated & Fixed)
app.post('/certificate/revoke', (req, res) => {
    const { certificateId, adminId } = req.body;

    // 1. Verify Admin
    const admin = admins.find(a => a.adminId === adminId);
    if (!admin) {
        return res.status(403).json({ error: "Unauthorized: Invalid Admin" });
    }

    // 2. Find Certificate
    const entry = registry.find(c => c.certificateId === certificateId);
    if (!entry) {
        return res.status(404).json({ error: "Certificate not found" });
    }

    // 3. Ownership Check (Context Awareness)
    // Only the issuing admin can revoke their own certificates
    // For legacy/demo certs without adminId, we might allow INST_001 to revoke? 
    // Let's enforce strict if entry.adminId exists.
    if (entry.adminId && entry.adminId !== adminId) {
        return res.status(403).json({ error: "Unauthorized: You can only revoke certificates issued by your institution." });
    }

    // 4. Update Status
    entry.status = "REVOKED";
    entry.revokedBy = adminId;
    entry.revokedAt = new Date().toISOString();

    try {
        fs.writeFileSync(REGISTRY_PATH, JSON.stringify(registry, null, 2));
        res.json({ message: "Certificate revoked successfully", entry });
    } catch (err) {
        res.status(500).json({ error: "Failed to save revocation status" });
    }
});

// POST /issue-pdf-certificate (Restricted)
app.post('/issue-pdf-certificate', upload.single('certificate'), (req, res) => {
    const { ownerId, adminId } = req.body; // Removed 'issuer' from body, now derived from admin
    const file = req.file;

    // 1. Auth Check
    const admin = admins.find(a => a.adminId === adminId);
    if (!admin) {
        return res.status(403).json({ error: "Only registered institutions can issue certificates" });
    }

    if (!file || !ownerId) {
        return res.status(400).json({ error: 'Missing required fields: certificate (file), ownerId' });
    }

    const certificateId = uuidv4();
    const hash = hashData(file.buffer);

    const registryEntry = {
        certificateId,
        hash,
        ownerId,
        issuer: admin.name,
        adminId: admin.adminId,
        type: 'PDF',
        status: "ACTIVE",
        issuedAt: new Date().toISOString(),
        ots: {
            enabled: true,
            status: "PENDING"
        },
        ethereum: USE_MOCK_ETHEREUM ? mockEthereumAnchor(certificateId, hash) : { enabled: false }
    };

    // --- ASYNC BITCOIN ANCHORING (OpenTimestamps) ---
    // STEP 2 — SAVE HASH TO A FILE
    const hashFilePath = path.join(OTS_INPUTS_DIR, `${certificateId}.hash`);
    const otsFilePath = `${hashFilePath}.ots`;
    const finalProofPath = path.join(OTS_PROOFS_DIR, `${certificateId}.ots`);

    try {
        fs.writeFileSync(hashFilePath, hash);

        // STEP 3 — EXECUTE OPENTIMESTAMPS (NON-BLOCKING)
        exec(`${OTS_EXECUTABLE} stamp "${hashFilePath}"`, (error, stdout, stderr) => {
            if (error) {
                console.error(`[OTS] Stamp Failure for ${certificateId}:`, error.message);
                // Update registry to reflect failure if needed, but per prompt step 5:
                const entry = registry.find(c => c.certificateId === certificateId);
                if (entry) {
                    entry.ots = { enabled: false };
                    fs.writeFileSync(REGISTRY_PATH, JSON.stringify(registry, null, 2));
                }
                return;
            }

            // STEP 4 — MOVE PROOF FILE TO STORAGE
            if (fs.existsSync(otsFilePath)) {
                try {
                    fs.renameSync(otsFilePath, finalProofPath);

                    // STEP 5 — EXTEND REGISTRY ENTRY (ADD ONLY)
                    const entry = registry.find(c => c.certificateId === certificateId);
                    if (entry) {
                        entry.ots = {
                            enabled: true,
                            proofPath: `backend/ots-proofs/${certificateId}.ots`,
                            status: "PENDING"
                        };
                        fs.writeFileSync(REGISTRY_PATH, JSON.stringify(registry, null, 2));
                        console.log(`[OTS] Bitcoin anchor pending for ${certificateId}`);
                    }
                } catch (moveErr) {
                    console.error(`[OTS] Move Error for ${certificateId}:`, moveErr.message);
                }
            }
        });
    } catch (otsErr) {
        console.error("[OTS] Integration Error:", otsErr.message);
        registryEntry.ots = { enabled: false };
    }

    registry.push(registryEntry);

    try {
        fs.writeFileSync(REGISTRY_PATH, JSON.stringify(registry, null, 2));
        console.log(`PDF Cert issued by ${admin.adminId}`);
        res.json({
            message: "PDF certificate issued",
            certificateId,
            hash,
            issuer: admin.name
        });
    } catch (err) {
        res.status(500).json({ error: 'Failed to save certificate' });
    }
});


// --- VERIFICATION (PUBLIC) ---

app.post('/verify-certificate', (req, res) => {
    // For raw JSON certificates (legacy support or non-PDF)
    // Keeping this simple for now, focusing on PDF mainly
    // ... (Existing logic can stay if needed, but keeping text short)
    res.status(501).json({ error: "Please use PDF verification for this version" });
});

app.post('/verify-pdf-certificate', upload.single('certificate'), (req, res) => {
    const { certificateId, claimedOwnerId } = req.body;
    const file = req.file;

    if (!file || !certificateId || !claimedOwnerId) {
        return res.status(400).json({ status: "ERROR", message: "Missing required fields" });
    }

    const registryEntry = registry.find(entry => entry.certificateId === certificateId);

    if (!registryEntry) {
        return res.json({ status: "NOT_FOUND", message: "Certificate not found in registry" });
    }

    // Revocation Check
    if (registryEntry.status === 'REVOKED') {
        return res.json({
            status: "REVOKED",
            message: "Certificate revoked by issuing institution"
        });
    }

    const recomputedHash = hashData(file.buffer);
    if (recomputedHash !== registryEntry.hash) {
        return res.json({ status: "TAMPERED", message: "Certificate content has been modified" });
    }

    if (registryEntry.ownerId !== claimedOwnerId) {
        return res.json({ status: "OWNERSHIP_MISMATCH", message: "Certificate does not belong to the claimed owner" });
    }

    res.json({
        status: "VALID",
        message: "PDF Certificate is authentic",
        issuer: registryEntry.issuer,
        issuedAt: registryEntry.issuedAt,
        ots: registryEntry.ots
    });
});

// --- AUTOMATED BITCOIN ANCHORING (Background Task) ---

const autoUpgradeProofs = () => {
    console.log("[OTS] Background Check: Upgrading Bitcoin Proofs...");

    // 1. Attempt to upgrade all local proofs
    exec(`${OTS_EXECUTABLE} upgrade "${OTS_PROOFS_DIR}/*.ots"`, (upgradeErr, stdout, stderr) => {
        // We ignore error here because upgrade might fail if no remote calendar matches or no new blocks

        // 2. For each pending certificate, verify if it's now anchored
        const pendingCerts = registry.filter(c => c.ots?.enabled && c.ots?.status === "PENDING");

        pendingCerts.forEach(cert => {
            const proofPath = path.join(OTS_PROOFS_DIR, `${cert.certificateId}.ots`);

            if (fs.existsSync(proofPath)) {
                exec(`${OTS_EXECUTABLE} verify "${proofPath}"`, (verifyErr, vStdout, vStderr) => {
                    // OTS verify returns "Success! Bitcoin attestation verified" if anchored
                    if (vStdout && (vStdout.includes("Bitcoin attestation verified") || vStdout.includes("Success"))) {
                        const entry = registry.find(c => c.certificateId === cert.certificateId);
                        if (entry) {
                            entry.ots.status = "ANCHORED";
                            entry.ots.network = "BITCOIN";
                            entry.ots.method = "OPENTIMESTAMPS";
                            fs.writeFileSync(REGISTRY_PATH, JSON.stringify(registry, null, 2));
                            console.log(`[OTS] Blockchain Confirmation: ${cert.certificateId} is now ANCHORED.`);
                        }
                    }
                });
            }
        });
    });
};

// Start background worker (Every 5 minutes for demo, usually hourly in prod)
setInterval(autoUpgradeProofs, 5 * 60 * 1000);
// Initial run on startup
setTimeout(autoUpgradeProofs, 10000); 
