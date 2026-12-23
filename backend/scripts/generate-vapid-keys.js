import { generateVAPIDKeys } from 'web-push';

/**
 * Generates a fresh VAPID public/private keypair for Web Push notifications.
 * Add the output to your LOCAL backend/.env — NEVER commit the private key!
 *
 * Usage:
 *   node backend/scripts/generate-vapid-keys.js
 */
const keys = generateVAPIDKeys();
console.log('Add these to backend/.env (NEVER commit VAPID_PRIVATE_KEY):');
console.log(`VAPID_PUBLIC_KEY=${keys.publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${keys.privateKey}`);
console.log('VAPID_SUBJECT=mailto:admin@krikbuzz.live');
console.log('PUSH_NOTIFICATIONS_ENABLED=true');
