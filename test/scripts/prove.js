// Runs contract specs against copies of the stub with one deliberate bug each. Every one must FAIL.
const { spawnSync } = require('child_process');
const path = require('path');

const BUGS = {
  eager: 'nothing is added before a click',
  double: 'all offers on all cards',
  duplicates: 'duplicate ids in one list',
  ignoreTicks: 'only ticked offers',
  ignoreScope: 'one-card scope',
  claimAll: 'silent failures',
  ignoreLimit: 'stops promptly on 429',
  ignoreStop: 'Stop halts',
  html: 'merchant names are shown as text',
  failedCardQuiet: 'one failing card',
  signedOutQuiet: 'signed out .401',
  badSort: 'sorts by',
  noEscape: 'Escape and the close',
  forgetAuto: 'auto-add runs on reload',
};

let missed = 0;
for (const [bug, title] of Object.entries(BUGS)) {
  const run = spawnSync(process.execPath, [require.resolve('@playwright/test/cli'), 'test', '--project=stub', '--reporter=line', '-g', title], {
    cwd: path.join(__dirname, '..'), env: { ...process.env, STUB_BUG: bug }, encoding: 'utf8',
  });
  const caught = run.status !== 0 && /\b1 failed/.test(run.stdout);
  const why = (run.stdout.match(/Error: .*/) || [''])[0].replace(/\u001b\[[0-9;]*m/g, '').slice(0, 110);
  console.log(`${caught ? 'caught' : 'MISSED'}  ${bug.padEnd(16)} ${why}`);
  if (!caught) missed++;
}
process.exit(missed ? 1 : 0);
