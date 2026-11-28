import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, ".") } },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    testTimeout: 30000,
    coverage: { include: ["src/**/*.ts"], exclude: ["src/email/smtpSender.ts", "src/email/imapReceiver.ts", "src/db/client.ts"] },
  },
});
