import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { env } from '../config/env.js';
import User from '../models/User.js';
import { hashPassword } from '../utils/auth.js';
import { adminSeedSchema, formatZodErrors } from '../utils/validators.js';

/**
 * Secure CLI script for provisioning an admin user from environment variables.
 * Never prints passwords or JWT secrets.
 * Safe to run repeatedly and refuses to silently promote an existing fan account.
 */
async function seedAdmin() {
  if (!env.MONGODB_URI) {
    console.error('[Seed] MONGODB_URI must be set in backend/.env before seeding an admin.');
    process.exitCode = 1;
    return;
  }

  const parsed = adminSeedSchema.safeParse({
    name: env.ADMIN_NAME,
    email: env.ADMIN_EMAIL,
    password: env.ADMIN_PASSWORD,
  });

  if (!parsed.success) {
    console.error('[Seed] Invalid or missing admin environment variables:');
    for (const issue of formatZodErrors(parsed.error)) {
      console.error(`  - ${issue.field}: ${issue.message}`);
    }
    console.error('[Seed] Ensure ADMIN_NAME, ADMIN_EMAIL, and ADMIN_PASSWORD are set in backend/.env.');
    process.exitCode = 1;
    return;
  }

  const { name, email, password } = parsed.data;

  try {
    await connectDatabase(env.MONGODB_URI);

    const existing = await User.findOne({ email });
    if (existing) {
      if (existing.role === 'admin') {
        console.log(`[Seed] Admin account already exists for ${email}. No changes made.`);
        return;
      }

      console.error(
        `[Seed] Refusing to promote existing fan account (${email}) to admin. Use a dedicated admin email.`
      );
      process.exitCode = 1;
      return;
    }

    const passwordHash = await hashPassword(password);
    const admin = await User.create({
      name,
      email,
      passwordHash,
      role: 'admin',
    });

    console.log(
      `[Seed] Created admin account successfully (id=${admin._id.toString()}, name="${admin.name}", email=${admin.email}, role=${admin.role}).`
    );
  } catch (error) {
    if (error?.code === 11000) {
      console.log(`[Seed] Account for ${email} already exists. Re-run to verify role.`);
      return;
    }
    console.error('[Seed] Failed to seed admin account:', error.message);
    process.exitCode = 1;
  } finally {
    await disconnectDatabase();
  }
}

seedAdmin();
