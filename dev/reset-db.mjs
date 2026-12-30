// Starts the local services on an empty database and runs every file in db/. It deletes the local database first.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { createHmac } from "node:crypto";

const compose = (...a) => execFileSync("docker", ["compose", "-f", "dev/compose.yml", ...a], { stdio: ["pipe", "pipe", "inherit"] });
const psql = (sql, ...a) => execFileSync("docker", ["compose", "-f", "dev/compose.yml", "exec", "-T", "db", "psql", "-qX", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "flexmatica", ...a], { input: sql, stdio: ["pipe", "inherit", "inherit"] });
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");

compose("down", "--volumes", "--remove-orphans");
compose("up", "-d", "--wait", "db");
const files = readdirSync("db").filter((f) => f.endsWith(".sql")).sort();
psql(readFileSync(`db/${files[0]}`), "-v", "auth_password=dev", "-v", "rest_password=dev");
// The sign-in service makes its own tables, and ours point at them.
compose("up", "-d", "--wait", "auth");
for (const f of files.slice(1)) psql(readFileSync(`db/${f}`), "--single-transaction");
compose("up", "-d", "rest", "stripe-mock");

const key = (role) => {
  const body = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ role, iss: "flexmatica", iat: 1_700_000_000, exp: 4_000_000_000 })}`;
  return `${body}.${createHmac("sha256", "local-only-secret-that-opens-nothing-real").update(body).digest("base64url")}`;
};
console.log(`Ready. Put this in .env.local:\nAUTH_URL=http://127.0.0.1:59999\nREST_URL=http://127.0.0.1:53000\nSUPABASE_PUBLISHABLE_KEY=${key("anon")}\nSUPABASE_SECRET_KEY=${key("service_role")}\nSTRIPE_SECRET_KEY=sk_test_local\nSTRIPE_WEBHOOK_SECRET=whsec_local\nSTRIPE_API=http://127.0.0.1:12112\nJOB_SECRET=local-only\nBILLING_MINUTES=0\nCLARITIA_API_KEY=local-only\nCLARITIA_WEBHOOK_SECRET=whsec_local\nREQUESTS_DOMAIN=requests.test\nRESEND_API_KEY=local\nRESEND_API=http://127.0.0.1:12113/resend\nCLARITIA_API=http://127.0.0.1:12113\nANTHROPIC_API_KEY=local-only\nAI_MODEL=stand-in\nAI_API=http://127.0.0.1:12115\nCOMPOSIO_API_KEY=local-only\nCOMPOSIO_AUTH_CONFIG_XERO=ac_local_xero\nCOMPOSIO_API=http://127.0.0.1:12116\nAPP_URL=http://127.0.0.1:3000\nBRAND_TEST_SITES=bright.test=127.0.0.1:12114,night.test=127.0.0.1:12114,sneaky.test=127.0.0.1:12114,gone.test=127.0.0.1:12199,hooks.test=127.0.0.1:12118`);
