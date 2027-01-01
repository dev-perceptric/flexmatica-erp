import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

// The server's own scripts, run for real against a stand-in for docker that only remembers what runs.
const DOCKER = `#!/usr/bin/env bash
echo "$*" >> "$HERE/calls"
all="$*"
case "$all" in
  "image inspect -f {{.Id}}"*) echo "$NEW" ;;
  "image inspect"*) echo GIT_COMMIT=abc ;;
  "inspect -f {{.Image}}"*) cat "$HERE/image" ;;
  "inspect -f {{.State.Running}}"*) cat "$HERE/running" ;;
  "ps -aq"*) cat "$HERE/apps" ;;
  "run --rm --entrypoint tar"*) tar -C "$HERE/image-files" -cf - deploy db ;;
  "compose stop"*) echo false > "$HERE/running" ;;
  "compose up"*" app"|"compose up -d --wait --wait-timeout 180"|*"--remove-orphans")
    [ -z "\${BROKEN:-}" ] || exit 1
    echo true > "$HERE/running"; [ -s "$HERE/apps" ] || echo one > "$HERE/apps" ;;
  "exec "*) [ "$(cat "$HERE/running")" = true ] && [ -z "\${SILENT:-}" ] ;;
  "compose exec"*"select count(*) from pg_database"*) echo 1 ;;
  "compose exec"*"select name, sha"*) echo "000_x.sql $(sha256sum "$HERE/image-files/db/000_x.sql" | cut -d' ' -f1)" ;;
  "compose exec"*" node "*) [ -z "\${SILENT:-}" ] ;;
esac
`;
const made: string[] = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));
function server(running: boolean) {
  const at = mkdtempSync(join(tmpdir(), "deploy-"));
  made.push(at);
  mkdirSync(join(at, "bin"));
  mkdirSync(join(at, "image-files/db"), { recursive: true });
  writeFileSync(join(at, "image-files/db/000_x.sql"), "select 1;\n");
  for (const to of [at, join(at, "image-files/deploy")]) cpSync("deploy", to, { recursive: true });
  writeFileSync(join(at, "bin/docker"), DOCKER);
  // Nobody waits in a test.
  writeFileSync(join(at, "bin/sleep"), "#!/bin/sh\n");
  for (const f of ["docker", "sleep"]) chmodSync(join(at, "bin", f), 0o755);
  for (const [f, text] of [["calls", ""], ["apps", "one\n"], ["image", "v1\n"], ["running", `${running}\n`], [".env", "A='b'\n"]]) writeFileSync(join(at, f), text);
  const env = { ...process.env, PATH: `${at}/bin:${process.env.PATH}`, HERE: at, NEW: "v1" };
  return {
    at, env,
    run(script: string, args: string[] = [], more: Record<string, string> = {}, input = "") {
      const r = spawnSync("bash", [join(at, script), ...args], { env: { ...env, ...more }, input, encoding: "utf8", timeout: 60_000 });
      return { code: r.status, said: r.stdout + r.stderr };
    },
    read: (f: string) => readFileSync(join(at, f), "utf8"),
  };
}

test("the newest version that runs is left alone, and one that was stopped is started", () => {
  const on = server(true);
  assert.deepEqual(on.run("deploy.sh"), { code: 0, said: "" });
  const off = server(false), r = off.run("deploy.sh");
  assert.equal(r.code, 0, r.said);
  assert.match(r.said, /wasn't running[^]*live, and it answers/);
  assert.equal(off.read("running"), "true\n");
});

test("a version that starts but doesn't answer is never called live", () => {
  const s = server(true), r = s.run("deploy.sh", ["now"], { NEW: "v2", SILENT: "1" });
  assert.equal(r.code, 1);
  assert.match(r.said, /THE APP IS DOWN/);
  assert.doesNotMatch(r.said, /\blive\b|is running, and answers/);
  // It isn't tried again every five minutes, and the version before is started once it can.
  const again = s.run("deploy.sh", [], { NEW: "v2" });
  assert.equal(again.code, 0);
  assert.equal(again.said, "");
  writeFileSync(join(s.at, "running"), "false\n");
  assert.match(s.run("deploy.sh", [], { NEW: "v2" }).said, /the version before is running, and answers/);
});

test("putting a backup in place waits for an update, and says whether the app answers", async () => {
  const s = server(true);
  // An update that's halfway: the lock is held until this ends.
  const other = spawn("flock", [join(s.at, ".deploy.lock"), "bash", "-c", `touch ${s.at}/held; /bin/sleep 2; echo update-done >> ${s.at}/calls`]);
  while (!existsSync(join(s.at, "held"))) await new Promise((f) => setTimeout(f, 20));
  const r = s.run("backup.sh", ["use"]);
  other.kill();
  assert.equal(r.code, 0, r.said);
  const calls = s.read("calls");
  assert.ok(calls.indexOf("update-done") > -1 && calls.indexOf("update-done") < calls.indexOf("compose stop"), "nothing is stopped before the update is done");
  assert.match(r.said, /the backup is live, and the app answers/);
  assert.equal(s.read("running"), "true\n");

  const bad = server(true).run("backup.sh", ["use"], { SILENT: "1" });
  assert.equal(bad.code, 1);
  assert.match(bad.said, /in place, but the app didn't start/);
  assert.doesNotMatch(bad.said, /is live/);
});

test("a saved setting says whether the app runs with it", () => {
  const s = server(true);
  assert.match(s.run("set.sh", ["AI_MODEL=x"]).said, /is running with it, and answers/);
  for (const how of [{ SILENT: "1" }, { BROKEN: "1" }]) {
    const r = s.run("set.sh", ["AI_MODEL=x"], how as Record<string, string>);
    assert.equal(r.code, 1);
    assert.match(r.said, /Saved, but the app/);
  }
});
