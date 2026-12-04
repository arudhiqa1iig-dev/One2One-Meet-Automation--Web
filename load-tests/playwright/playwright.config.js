const { defineConfig } = require('@playwright/test');
const path = require('path');

try { process.loadEnvFile(path.join(__dirname, '..', '..', '.env')); } catch {}

module.exports = defineConfig({
  testDir: __dirname,
  testMatch: /.*\.spike\.js$/,
  timeout: 10 * 60 * 1000,
  retries: 0,
  workers: 1,
  reporter: [['list']],
  outputDir: path.join(__dirname, 'results', 'artifacts'),
  use: {
    baseURL: 'https://one2one.techarttrekkies.com.np',
    headless: process.env.SPIKE_HEADED !== '1',
  },
});
