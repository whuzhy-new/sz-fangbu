// For a rolling release, stage both builds' immutable assets on both sides.
// Run once with the current and candidate dist directories before packaging.
// Keep each build's HTML, Worker, API and public data unchanged.
import { copyFileSync, constants, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";

const roots = process.argv.slice(2).map(path => resolve(path));
assert(roots.length === 2 && roots[0] !== roots[1], "Expected current and candidate dist directories");
const ids = roots.map(root => JSON.parse(readFileSync(join(root, ".openai/hosting.json"), "utf8")).project_id);
assert(ids[0] && ids[0] === ids[1], "Site IDs differ");

const pending = [];
for (const [dir, pattern] of [
  ["chunks", /-[\w-]{8,}\.js$/],
  ["css", /\.[\w-]{8,}\.css$/],
]) {
  const paths = roots.map(root => join(root, "client/_next/static", dir));
  const lists = paths.map(path => readdirSync(path, { withFileTypes: true }).map(file => {
    assert(file.isFile() && pattern.test(file.name), "Unexpected asset: " + file.name);
    return file.name;
  }));
  assert(lists.every(l => l.length), "Missing build assets");
  for (const name of new Set(lists.flat())) {
    const files = paths.map(path => join(path, name));
    const missing = lists.findIndex(list => !list.includes(name));
    if (missing === -1) {
      assert(readFileSync(files[0]).equals(readFileSync(files[1])), "Conflicting asset: " + name);
    } else {
      pending.push([files[1 - missing], files[missing]]);
    }
  }
}
for (const [from, to] of pending) copyFileSync(from, to, constants.COPYFILE_EXCL);
for (const [from, to] of pending) {
  assert(readFileSync(from).equals(readFileSync(to)), "Incomplete staged asset: " + to);
}
console.log("Added %d immutable assets across the two builds.", pending.length);
