// tools/config.js — every setting comes from the environment (factor III).
// The same code runs on a laptop, in CI and in production; only these change.
function loadConfig(env = process.env) {
  const port = Number(env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(
      `PORT must be a whole number from 0 to 65535, got "${env.PORT}"`);
  }
  return {
    port,
    siteDir: env.SITE_DIR || 'out',
    appEnv: env.APP_ENV || 'development',
    dbUrl: env.DB_URL || null,
    banner: env.BANNER || '',
  };
}
module.exports = { loadConfig };
