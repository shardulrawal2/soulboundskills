const fetch = require('node-fetch');
const FormData = require('form-data');
const fs = require('fs');

// Ensure native Fetch/FormData is polyfilled if needed, 
// but node-fetch usually exports 'fetch'.
// We'll use the imported fetch directly.

const API_URL = 'http://localhost:3000';

async function test() {
    console.log("Starting Backend Verification...");

    // 1. Login
    console.log("\n1. Logging in as INST_001...");
    const loginRes = await fetch(`${API_URL}/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminId: 'INST_001', password: 'secret123' })
    });
    const loginData = await loginRes.json();
    if (!loginRes.ok) throw new Error(`Login failed: ${JSON.stringify(loginData)}`);
    console.log("   Success:", loginData);

    const adminId1 = loginData.admin.adminId;

    // 2. Issue Certificate (Mock PDF)
    console.log("\n2. Issuing Mock PDF Certificate...");
    const form = new FormData();
    form.append('certificate', Buffer.from("test-pdf-content"), { filename: 'test.pdf', contentType: 'application/pdf' });
    form.append('ownerId', 'TEST_USER_A');
    form.append('adminId', adminId1);

    const issueRes = await fetch(`${API_URL}/issue-pdf-certificate`, {
        method: 'POST',
        body: form
    });
    const issueData = await issueRes.json();
    if (!issueRes.ok) throw new Error(`Issue failed: ${JSON.stringify(issueData)}`);
    console.log("   Success: Certificate ID =", issueData.certificateId);

    const certId1 = issueData.certificateId;

    // 3. Verify (Expect Valid)
    console.log("\n3. Verifying Certificate (Expect VALID)...");
    const verifyForm = new FormData();
    verifyForm.append('certificate', Buffer.from("test-pdf-content"), { filename: 'test.pdf', contentType: 'application/pdf' });
    verifyForm.append('certificateId', certId1);
    verifyForm.append('claimedOwnerId', 'TEST_USER_A');

    const verifyRes = await fetch(`${API_URL}/verify-pdf-certificate`, {
        method: 'POST',
        body: verifyForm
    });
    const verifyData = await verifyRes.json();
    console.log("   Result:", verifyData.status);
    if (verifyData.status !== 'VALID') throw new Error("Verification failed (Expected VALID)");

    // 4. Revoke
    console.log("\n4. Revoking Certificate...");
    const revokeRes = await fetch(`${API_URL}/certificate/revoke`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ certificateId: certId1, adminId: adminId1 })
    });
    const revokeData = await revokeRes.json();
    if (!revokeRes.ok) throw new Error(`Revoke failed: ${JSON.stringify(revokeData)}`);
    console.log("   Success:", revokeData.message);

    // 5. Verify (Expect Revoked)
    console.log("\n5. Verifying Certificate (Expect REVOKED)...");
    const verifyRes2 = await fetch(`${API_URL}/verify-pdf-certificate`, {
        method: 'POST',
        body: verifyForm
    });
    const verifyData2 = await verifyRes2.json();
    console.log("   Result:", verifyData2.status);
    if (verifyData2.status !== 'REVOKED') throw new Error(`Verification failed (Expected REVOKED, got ${verifyData2.status})`);

    // 6. Add New Admin
    console.log("\n6. Adding New Admin (INST_TEST)...");
    const addAdminRes = await fetch(`${API_URL}/admin/add`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            newAdminId: 'INST_TEST',
            name: 'Test Intitute',
            password: 'pass123',
            requestingAdminId: adminId1
        })
    });
    if (!addAdminRes.ok) {
        const err = await addAdminRes.json();
        // Ignore "Admin ID already exists" if re-running
        if (err.error !== "Admin ID already exists") {
            throw new Error("Add Admin failed: " + JSON.stringify(err));
        } else {
            console.log("   Admin already exists (OK).");
        }
    } else {
        console.log("   Success.");
    }

    // 7. Login as New Admin
    console.log("\n7. Logging in as INST_TEST...");
    const loginRes2 = await fetch(`${API_URL}/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminId: 'INST_TEST', password: 'pass123' })
    });
    const loginData2 = await loginRes2.json();
    if (!loginRes2.ok) throw new Error("Login 2 failed");
    console.log("   Success:", loginData2.admin.adminId);

    // 8. Cross-Admin Revocation Check (Security)
    console.log("\n8. Checking Cross-Admin Revocation Security...");
    // Try to revoke certId1 (owned by INST_001) using INST_TEST credentials
    const secRes = await fetch(`${API_URL}/certificate/revoke`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ certificateId: certId1, adminId: 'INST_TEST' })
    });

    if (secRes.ok) {
        throw new Error("Security Check Failed: INST_TEST revoked INST_001 cert!");
    } else {
        const secData = await secRes.json();
        console.log("   Success: Request blocked with status", secRes.status, secData);
    }

    console.log("\n✅ ALL BACKEND TESTS PASSED");
}

test().catch(err => {
    console.error("\n❌ TEST FAILED:", err);
    process.exit(1);
});
