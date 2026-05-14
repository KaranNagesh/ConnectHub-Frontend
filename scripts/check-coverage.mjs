import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const summaryPath = resolve('coverage/connecthub-angular/coverage-summary.json');
const summary = JSON.parse(readFileSync(summaryPath, 'utf8'));

const required = 80;
const metrics = ['statements', 'branches', 'functions', 'lines'];
const failed = metrics.filter(metric => summary.total[metric].pct < required);

for (const metric of metrics) {
  const pct = summary.total[metric].pct.toFixed(2);
  console.log(`${metric}: ${pct}%`);
}

if (failed.length > 0) {
  console.error(`Coverage threshold failed. Required ${required}% for: ${failed.join(', ')}`);
  process.exit(1);
}

console.log(`Coverage threshold passed. All metrics are at least ${required}%.`);
