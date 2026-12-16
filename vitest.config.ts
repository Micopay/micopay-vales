import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-pool-workers";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
  const migraciones = await readD1Migrations("./migrations");
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migraciones,
            PEY_MODE: "fake",
            PEY_WEBHOOK_SECRET: "whsec_cHJ1ZWJhcy1zb2xhbWVudGUtbm8tZXMtcmVhbA==",
            PEY_BANK_ACCOUNT_ID: "01JCUENTAPRUEBAS0000000000",
            ADMIN_TOKEN: "admin-pruebas",
            JURADO_TOKEN: "jurado-pruebas",
            SESIONES_SECRET: "sesiones-pruebas-no-es-real",
            SOFIA_SECRET: "sofia-pruebas",
            SOFIA_DEMO_URL: "https://sofia.test/demo/entrar",
          },
        },
      }),
    ],
    test: { setupFiles: ["./test/aplicar-migraciones.ts"] },
  };
});
