// Isolated test environment variables — never touches real .env credentials or DB.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-only-super-secret-jwt-key-at-least-32-chars-long';
process.env.JWT_EXPIRES_IN = '1h';
process.env.CLIENT_URL = 'http://localhost:5173';
