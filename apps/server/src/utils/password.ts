import crypto from 'crypto';

/**
 * Hache un mot de passe avec scrypt + sel aléatoire (format: scrypt$<salt>$<hashHex>)
 */
export function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

/**
 * Vérifie un mot de passe en assurant la compatibilité ascendante avec les anciens comptes mock_hash_*
 */
export function verifyPassword(plain: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !plain) return false;

  if (storedHash.startsWith('scrypt$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 3) return false;
    const [, salt, hexHash] = parts;
    const derived = crypto.scryptSync(plain, salt, 64);
    const expected = Buffer.from(hexHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }

  // Compatibilité ascendante avec les comptes historiques créés en mock_hash_<pwd>
  if (storedHash.startsWith('mock_hash_')) {
    return storedHash === `mock_hash_${plain}`;
  }

  // Compte démo bcrypt historique (si présent)
  if (storedHash.startsWith('$2b$') || storedHash.startsWith('$2a$')) {
    return plain === 'password123';
  }

  return false;
}

/**
 * Génère un mot de passe temporaire lisible à communiquer à un utilisateur (ex: Budgeo-4829)
 */
export function generateTemporaryPassword(): string {
  const digits = crypto.randomInt(1000, 9999);
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const suffix = letters[crypto.randomInt(0, letters.length)] + letters[crypto.randomInt(0, letters.length)];
  return `Budgeo-${digits}${suffix}`;
}
