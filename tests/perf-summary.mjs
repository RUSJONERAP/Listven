import { readFileSync } from "node:fs";
const groups = new Map();
function add(key, v) {
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(v);
}
for (const line of readFileSync(process.argv[2], "utf8")
  .trim()
  .split(/\r?\n/)) {
  const { n, key, value, processes } = JSON.parse(line);
  add(n + " " + key, value);
  if (!processes) continue;
  for (const role of new Set(processes.map((p) => p.role))) {
    const rows = processes.filter((p) => p.role === role);
    for (const k of ["ws", "private"])
      add(
        n + " " + key.split(".")[0] + "." + role + "." + k,
        rows.reduce((t, p) => t + p[k], 0) / 1048576,
      );
  }
}
for (const [key, values] of groups) {
  values.sort((a, b) => a - b);
  const n = values.length,
    median = (values[Math.floor((n - 1) / 2)] + values[Math.floor(n / 2)]) / 2;
  console.log(
    key,
    n,
    median.toFixed(2),
    values[Math.ceil(0.95 * n) - 1].toFixed(2),
  );
}
