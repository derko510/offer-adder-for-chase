// Copies extension/ to dist/firefox with the manifest lines only Firefox understands.
// Chrome shows a warning for them, so they can't live in extension/manifest.json.
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '../..');
const out = path.join(root, 'dist/firefox');

fs.mkdirSync(out, { recursive: true });
fs.cpSync(path.join(root, 'extension'), out, { recursive: true, force: true });
const file = path.join(out, 'manifest.json');
const m = JSON.parse(fs.readFileSync(file, 'utf8'));
delete m.minimum_chrome_version;
m.background = { scripts: [m.background.service_worker] };
m.browser_specific_settings = {
  gecko_android: { strict_min_version: '142.0' }, // first Android version with the built-in data notice
  gecko: { id: 'offer-adder-for-chase@local', strict_min_version: '140.0', data_collection_permissions: { required: ['none'] } },
};
fs.writeFileSync(file, JSON.stringify(m, null, 2) + '\n');
console.log(`Firefox copy ready: ${out}`);
