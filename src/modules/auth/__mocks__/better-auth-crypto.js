// better-auth n'est publié qu'en ESM : Jest charge ce double à la place de 'better-auth/crypto'
module.exports = {
  // Vérification scrypt de Better Auth : les tests choisissent la réponse
  verifyPassword: jest.fn(),
};
