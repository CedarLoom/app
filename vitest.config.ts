import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Tests are added with the code they cover, so a package may have none yet.
    passWithNoTests: true,
    projects: [
      {
        test: {
          name: 'node',
          environment: 'node',
          include: ['packages/*/src/**/*.test.ts', 'packages/*/scripts/**/*.test.ts', 'scripts/**/*.test.ts'],
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.{ts,tsx}'],
      exclude: ['**/*.test.ts', '**/*.d.ts', 'packages/*/src/messages/catalog.ts'],
      reporter: ['text-summary', 'lcovonly'],
      // Floors per package, measured lines in percent; raise one when coverage rises, never lower it.
      thresholds: {
        'packages/core/src/**': { lines: 98 },
        'packages/use-cases/src/**': { lines: 96 },
        'packages/app/src/**': { lines: 94 },
        'packages/ui/src/**': { lines: 0 },
      },
    },
  },
});
