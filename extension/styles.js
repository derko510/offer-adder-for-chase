globalThis.AutoChaseStyles = `
:host { all: initial; }
*, *::before, *::after { box-sizing: border-box; }
[hidden] { display: none !important; }

.root {
  --ink: #14263a;
  --ink-soft: #55677a;
  --paper: #ffffff;
  --mist: #f1f5f8;
  --rule: #d9e2ea;
  --blue: #0b5cab;
  --mint: #0b7a55;
  --mint-wash: #e0f4ec;
  --gold: #ffc845;
  --gold-deep: #f5b51e;
  --alert: #a8321f;
  font: 400 14px/1.45 "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif;
  color: var(--ink);
  -webkit-font-smoothing: antialiased;
}
button, input { font: inherit; color: inherit; }
button { cursor: pointer; }
button:disabled { cursor: default; }
:focus-visible { outline: 3px solid var(--blue); outline-offset: 2px; }

.primary {
  border: 0; border-radius: 10px; padding: 11px 20px;
  background: var(--gold); color: var(--ink);
  font-weight: 650; white-space: nowrap;
}
.primary:hover:not(:disabled) { background: var(--gold-deep); }
.primary:active:not(:disabled) { transform: translateY(1px); }
.primary:disabled { background: var(--rule); color: var(--ink-soft); }
.quiet {
  border: 0; border-radius: 8px; padding: 8px 12px;
  background: transparent; color: var(--blue); font-weight: 600; white-space: nowrap;
}
.quiet:hover:not(:disabled) { background: var(--mist); }
.quiet:disabled { color: var(--ink-soft); }

/* Launcher */
.launcher {
  position: fixed; right: 24px; bottom: 24px; z-index: 2147483000;
  display: flex; align-items: center; gap: 6px;
  padding: 8px 8px 8px 18px; border-radius: 16px;
  background: var(--ink); color: #fff;
  box-shadow: 0 12px 32px rgba(20, 38, 58, .32);
  animation: arrive .32s cubic-bezier(.2, .8, .3, 1);
}
@keyframes arrive { from { opacity: 0; transform: translateY(16px); } }
.launcher p { margin: 0 8px 0 0; font-weight: 600; max-width: 46ch; }
.launcher .quiet { color: #cfe3f7; }
.launcher .quiet:hover { background: rgba(255, 255, 255, .1); }
.launcher :focus-visible { outline-color: var(--gold); }

/* Panel */
.scrim {
  position: fixed; inset: 0; z-index: 2147483001;
  display: grid; place-items: center; padding: 24px;
  background: rgba(12, 26, 41, .58);
}
.panel {
  display: flex; flex-direction: column;
  width: min(1020px, 100%); height: min(780px, 100%);
  background: var(--paper); border-radius: 18px; overflow: hidden;
  box-shadow: 0 32px 80px rgba(8, 20, 33, .42);
  animation: open .2s cubic-bezier(.2, .8, .3, 1);
}
@keyframes open { from { opacity: 0; transform: translateY(10px) scale(.985); } }
.top { padding: 22px 28px 20px; background: var(--mist); }
.title { display: flex; align-items: flex-start; gap: 8px; }
.title div { flex: 1; min-width: 0; }
h2 {
  margin: 0; font: 650 26px/1.2 "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif;
  letter-spacing: -.015em;
}
.summary { margin: 4px 0 0; color: var(--ink-soft); }
.icon {
  display: grid; place-items: center; width: 38px; height: 38px;
  border: 0; border-radius: 10px; background: transparent; color: var(--ink);
}
.icon:hover:not(:disabled) { background: var(--rule); }
.icon:disabled { color: var(--ink-soft); }
.spin svg { animation: spin .9s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

/* The wallet: Chase's own picture of each card, lighting up as offers land */
.wallet { display: flex; gap: 12px; margin: 11px -8px -8px; padding: 8px; overflow-x: auto; overflow-y: hidden; scrollbar-width: thin; }
.card {
  flex: 1 1 0; min-width: 108px; max-width: 158px; padding: 0;
  border: 0; border-radius: 9px; background: none; text-align: left;
}
.card:focus-visible { outline-offset: 5px; }
.face, .mini { position: relative; display: block; flex: none; overflow: hidden; aspect-ratio: 270 / 170; background: var(--face, #4b5d70); }
.face { border-radius: 8px; box-shadow: 0 3px 9px rgba(20, 38, 58, .28); transition: transform .16s ease, box-shadow .16s ease; }
.face > svg { position: absolute; inset: 0; margin: auto; color: rgba(255, 255, 255, .85); }
.face img, .mini img { position: absolute; inset: 0; display: block; width: 100%; height: 100%; }
.card:hover:not(:disabled) .face { transform: translateY(-2px); }
.card[aria-checked="true"] .face { box-shadow: 0 0 0 3px var(--mist), 0 0 0 6px var(--gold); transform: none; }
.face.every { display: grid; grid-template-columns: repeat(3, 28%); place-content: center; gap: 6px 5%; background: var(--paper); }
.mini { border-radius: 2.5px; }
.veil {
  position: absolute; inset: 0; background: rgba(241, 245, 248, .78);
  transform: scaleX(calc(1 - var(--done, 0))); transform-origin: right; transition: transform .2s linear;
}
.card .name { display: block; margin-top: 10px; font-size: 13px; font-weight: 600; line-height: 1.3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.card .foot { display: flex; align-items: center; justify-content: space-between; height: 24px; font-variant-numeric: tabular-nums; }
.card .last4 { font-size: 13px; color: var(--ink-soft); }
.card .count { font: 650 19px/1 "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif; }
.card .count svg { display: block; color: var(--mint); stroke-width: 2.8; }

.notice { margin: 0; padding: 11px 28px; background: #fdeeea; color: var(--alert); font-weight: 600; }

.tools { display: flex; align-items: center; gap: 12px; margin: 16px 28px 8px; }
.search { position: relative; flex: 1; min-width: 0; }
.views { display: flex; flex: none; padding: 3px; border-radius: 10px; background: var(--mist); }
.views button { height: 36px; padding: 0 14px; border: 0; border-radius: 8px; background: none; color: var(--ink-soft); font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
.views button[aria-pressed="true"] { background: var(--paper); color: var(--ink); box-shadow: 0 1px 3px rgba(20, 38, 58, .22); }
.search svg { position: absolute; left: 13px; top: 12px; color: var(--ink-soft); }
.search input {
  width: 100%; height: 42px; padding: 0 14px 0 40px;
  border: 1px solid var(--rule); border-radius: 10px; background: var(--paper);
}
.search input::placeholder { color: var(--ink-soft); }

.list { flex: 1; min-height: 0; overflow: auto; padding: 0 28px; }
table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
th {
  position: sticky; top: 0; z-index: 1; padding: 8px 10px; background: var(--paper);
  text-align: left; font-weight: 400; box-shadow: inset 0 -1px var(--rule);
}
th button {
  display: inline-flex; align-items: center; gap: 4px; margin: 0 -6px; padding: 4px 6px;
  border: 0; border-radius: 6px; background: none; color: var(--ink-soft); font-size: 13px; font-weight: 600;
}
th button:hover { background: var(--mist); }
th button.on { color: var(--ink); }
td { padding: 10px; box-shadow: inset 0 -1px var(--rule); vertical-align: middle; }
tbody tr { cursor: pointer; }
tbody tr:hover { background: var(--mist); }
tbody tr.fixed { cursor: default; }
tbody tr.picked { background: #fff7e0; }
.tick { width: 38px; }
.num { text-align: right; white-space: nowrap; }
th.num button { flex-direction: row-reverse; }
input[type="checkbox"] { width: 17px; height: 17px; margin: 0; accent-color: var(--blue); cursor: pointer; vertical-align: middle; }
.offer { display: flex; align-items: center; gap: 13px; min-width: 0; }
.logo {
  flex: none; display: grid; place-items: center; width: 42px; height: 42px; overflow: hidden;
  border-radius: 10px; background: var(--mist); box-shadow: inset 0 0 0 1px var(--rule);
  color: var(--ink-soft); font-weight: 650;
}
.logo img { width: 100%; height: 100%; object-fit: contain; background: #fff; }
.merchant { font-weight: 600; }
.headline { color: var(--mint); font-weight: 600; }
.minis { display: none; }
.none { color: var(--ink-soft); }
.soon { color: var(--alert); font-weight: 600; }
.chips { display: flex; flex-wrap: wrap; gap: 4px 12px; }
.chip { display: inline-flex; align-items: center; gap: 5px; font-size: 13px; }
.chip .mini { width: 27px; }

.empty { display: grid; place-items: center; align-content: center; min-height: 100%; padding: 32px; text-align: center; }
.empty strong { font: 650 20px/1.3 "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif; }
.empty .quiet { margin-top: 14px; }
.empty p { margin: 6px auto 0; max-width: 46ch; color: var(--ink-soft); }

.seal {
  display: grid; place-items: center; width: 68px; height: 68px; margin: 0 auto 16px;
  border-radius: 50%; background: var(--mint-wash); color: var(--mint);
}
.ghosts div { display: flex; align-items: center; gap: 13px; height: 62px; padding: 0 10px; box-shadow: inset 0 -1px var(--rule); }
.ghosts i, .ghosts b, .ghosts u { background: var(--mist); border-radius: 6px; }
.ghosts i { width: 42px; height: 42px; border-radius: 10px; }
.ghosts b { width: 190px; height: 16px; }
.ghosts u { width: 90px; height: 16px; margin-left: auto; }

.bottom { display: flex; align-items: center; gap: 20px; padding: 15px 28px; box-shadow: inset 0 1px var(--rule); }
.switch[type="checkbox"] {
  appearance: none; position: relative; flex: none; width: 38px; height: 22px;
  border-radius: 11px; background: #8496a8; transition: background .16s ease;
}
.switch::before {
  content: ""; position: absolute; left: 3px; top: 3px; width: 16px; height: 16px;
  border-radius: 50%; background: #fff; transition: transform .16s ease;
}
.switch:checked { background: var(--mint); }
.switch:checked::before { transform: translateX(16px); }
.auto { display: flex; align-items: center; gap: 9px; cursor: pointer; }
.status { flex: 1; margin: 0; text-align: right; color: var(--ink-soft); font-variant-numeric: tabular-nums; }
.status.good { color: var(--mint); font-weight: 600; }

@media (max-width: 700px) {
  .scrim { padding: 0; }
  .panel { height: 100%; border-radius: 0; }
  .top { padding: 18px 16px 14px; }
  .notice { padding: 11px 16px; }
  .tools { flex-wrap: wrap; gap: 10px; margin: 14px 16px 6px; }
  .search { flex-basis: 100%; }
  .views { flex: 1; }
  .views button { flex: 1; }
  .list { padding: 0 8px; }
  td, th { padding-left: 7px; padding-right: 7px; }
  .logo { display: none; }
  .bottom { flex-wrap: wrap; gap: 12px; padding: 13px 16px; }
  .status { order: -1; flex-basis: 100%; text-align: left; }
  .status:empty { display: none; }
  .bottom .primary { flex: 1 1 100%; }
  .minis { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 5px; }
  .minis .mini { width: 25px; }
  .hide-narrow { display: none; }
  .launcher { left: 12px; right: 12px; bottom: 12px; }
  .launcher p { flex: 1; }
}
/* Touch screens: finger-sized controls, and 16px inputs so the page doesn't zoom in on focus */
@media (pointer: coarse) {
  .icon { width: 46px; height: 46px; }
  .primary, .quiet { min-height: 46px; }
  .views button { height: 42px; }
  .search input { height: 48px; font-size: 16px; }
  .search svg { top: 15px; }
  th button { min-height: 40px; }
  input[type="checkbox"]:not(.switch) { width: 22px; height: 22px; }
  .tick { width: 44px; }
  .auto { min-height: 44px; }
  .list { overscroll-behavior: contain; }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before { transition: none !important; }
  .panel, .launcher { animation: none; }
  .spin svg { animation-duration: 3s; }
}
`;
