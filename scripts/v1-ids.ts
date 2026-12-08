import { createHash } from 'crypto';

/** Espace de noms des UUID v5 de la migration : ne jamais le changer après un premier --run */
const NAMESPACE = Buffer.from('3c1f6b52a8e44d0e9b7a51c2f0d8e6a4', 'hex');

function uuidV5(name: string): string {
  const hash = createHash('sha1').update(NAMESPACE).update(name).digest();
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const v2Id = (v1Table: string, v1Id: number) => uuidV5(`${v1Table}:${v1Id}`);
