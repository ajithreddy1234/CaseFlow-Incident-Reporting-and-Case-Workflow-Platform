import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e', fullyParallel: false, workers: 1, retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: process.env.E2E_BASE_URL || 'http://127.0.0.1:5173', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Start and seed the Django database before running this suite (see README).
  webServer: process.env.E2E_BASE_URL ? undefined : [
    { command: 'npm run dev', url: 'http://127.0.0.1:5173', reuseExistingServer: !process.env.CI,
      env: { API_PROXY_TARGET: 'http://127.0.0.1:8100', VITE_DEMO_MODE: 'true' } },
    { command: `${process.env.E2E_PYTHON || 'python'} ../backend/manage.py runserver 127.0.0.1:8100 --noreload`, url: 'http://127.0.0.1:8100/api/health/', reuseExistingServer: !process.env.CI,
      env: { DJANGO_DEBUG: 'true', CSRF_TRUSTED_ORIGINS: 'http://127.0.0.1:5173' } },
  ],
});
