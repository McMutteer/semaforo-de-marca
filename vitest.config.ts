import { defineConfig } from 'vitest/config';

// The cross-checks compare tens of thousands of names; give them room on a busy machine.
export default defineConfig({ test: { testTimeout: 60_000, include: ['tests/**/*.test.ts'] } });
