import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (name) =>
  readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const json = (name) => JSON.parse(read(name));

test("release metadata agrees on the version BRAT will see", () => {
  const { version, minAppVersion } = json("manifest.json");
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.equal(json("package.json").version, version);
  const lock = json("package-lock.json");
  assert.equal(lock.version, version);
  assert.equal(lock.packages[""].version, version);
  assert.equal(json("versions.json")[version], minAppVersion);
  assert.ok(read("CHANGELOG.md").split(/\r?\n/).includes(`## v${version}`));
});
