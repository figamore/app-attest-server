const { test } = require('node:test');
const assert = require('node:assert/strict');
const { X509Certificate } = require('node:crypto');
const { rootCertificates } = require('node:tls');
const cbor = require('cbor');

process.env.ATTESTATION_DB_PATH = ':memory:';
const { validateAttestation } = require('../src/AttestationValidator');

// Use two unrelated self-signed EC certificates from Node's bundled trust store.
// Neither chains to Apple's App Attest root.
const [first, second] = rootCertificates.map(pem => new X509Certificate(pem))
    .filter(cert => cert.publicKey.asymmetricKeyType === 'ec' && cert.verify(cert.publicKey));

function validate(...certs) {
    const object = cbor.encode({
        attStmt: { x5c: certs.map(cert => cert.raw) },
        authData: Buffer.alloc(37)
    }).toString('base64url');
    return validateAttestation('YWJj', 'a2V5', object, '1234567890', 'com.example.test');
}

const rejected = { result: false, reason: 'Invalid certificate chain.' };

test('requires a credential and exactly one intermediate certificate', () => {
    assert.deepEqual(validate(first), rejected);
    assert.deepEqual(validate(first, first, second), rejected);
});

test('rejects a credential signed by a different issuer', t => {
    assert.equal(first.verify(second.publicKey), false);
    const verify = t.mock.method(X509Certificate.prototype, 'verify');
    assert.deepEqual(validate(first, second), rejected);
    assert.equal(verify.mock.callCount(), 1);
});

test('rejects an issuer unrelated to the Apple root even when the first signature passes', () => {
    assert.equal(first.verify(first.publicKey), true);
    assert.deepEqual(validate(first, first), rejected);
});

test('two successful signature checks proceed to the attestation nonce check', t => {
    const verify = t.mock.method(X509Certificate.prototype, 'verify', () => true);
    // This generic certificate has no App Attest nonce extension.
    assert.deepEqual(validate(first, second), {
        result: false, reason: 'credCert octet string does not match nonce.'
    });
    assert.equal(verify.mock.callCount(), 2);
});
