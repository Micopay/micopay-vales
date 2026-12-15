import type { D1Migration } from "@cloudflare/vitest-pool-workers";
import type { Env as EnvApp } from "../src/comun";

declare global {
  namespace Cloudflare {
    interface Env extends EnvApp {
      TEST_MIGRATIONS: D1Migration[];
    }
  }
}
