import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";
import { appUrl, e2eEnv } from "../env";

const run = promisify(execFile);

type Ended = { code?: number; stdout?: string; stderr?: string };

/** The script's exit code and everything it printed, success or not. */
async function smoke() {
  const ended: Ended = await run("bash", ["scripts/smoke-prod.sh"], {
    env: {
      ...process.env,
      PROD_URL: appUrl(0),
      CRON_SECRET: e2eEnv(0).CRON_SECRET,
      EXPECT_SIGNUP: "invite",
    },
  }).then(
    (done) => ({ ...done, code: 0 }),
    (error: Ended) => error,
  );
  return {
    code: ended.code,
    output: `${ended.stdout ?? ""}${ended.stderr ?? ""}`,
  };
}

test("la fumée de prod passe sur le build de la PR", async ({}, testInfo) => {
  const { code, output } = await smoke();
  await testInfo.attach("smoke-prod.sh", {
    body: output,
    contentType: "text/plain",
  });
  console.log(output);
  expect(code, output).toBe(0);
});
