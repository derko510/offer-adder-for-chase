# Offer Adder for Chase

A Chrome and Firefox extension that finds every Chase Offer you haven't added yet and adds them all, on every card, all at once.

![The panel, showing sample cards and offers](docs/screenshot.png)

This is an unofficial personal project. It is not affiliated with or endorsed by JPMorgan Chase.

## Before you use it

- It works through your own signed-in Chase session and never sees your password.
- It uses requests that Chase doesn't document. Chase can change them at any time, may ask you to verify your identity, or may object to automated use. Check your Chase agreements and use it at your own risk.
- Your information only goes to Chase. The only thing it saves is the auto-add setting.

## Install in Chrome

1. Download `offer-adder-for-chase-chrome.zip` from the latest release and unzip it somewhere you'll keep it.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the unzipped folder.
4. Open or reload Chase and sign in. If there are offers to add, a bar appears at the bottom right.

## Install in Firefox

Needs Firefox 140 or newer.

1. Download `offer-adder-for-chase-firefox.zip` from the latest release and unzip it.
2. Open `about:debugging#/runtime/this-firefox` and click **Load Temporary Add-on**.
3. Choose `manifest.json` in the unzipped folder.

Firefox removes temporary add-ons when it closes. Staying installed needs a copy signed by Mozilla.

## Firefox on Android

Needs Firefox 142 or newer. Firefox on Android only installs add-ons from Mozilla's store, so this works once the add-on is listed there. Chrome on Android doesn't support extensions.

Open Chase in Firefox and sign in. The bar appears at the bottom, or open the panel from Firefox's menu under **Extensions**.

## Privacy

The developer collects nothing. See [PRIVACY.md](PRIVACY.md).

## Use

- **Add all** on the bar adds everything on every card.
- **See offers** (or the toolbar icon) opens the full list. Pick a card, search, sort, or tick only the offers you want.
- **Added** shows every offer Chase lists on your cards already, so you can check any merchant.
- **Add new offers when I open Chase** does it for you on each visit. It is off until you turn it on.

"Added" means the extension re-read your offers and Chase listed them as added.

## How it works

- `extension/chase.js` makes the same two requests as Chase's own offers page: list a card's offers, and add one offer. It lists all cards at once and sends up to 60 adds at a time (`CONCURRENCY`).
- It stops as soon as Chase refuses a request. Lower `CONCURRENCY` to go more gently.

## Build

The source is in `extension`, which Chrome can load directly. Firefox needs a slightly different manifest, so it gets a generated copy.

```
cd test
npm install
npm run package
```

This writes both zips to `dist`, plus the unpacked Firefox copy in `dist/firefox`.

To sign the Firefox version, upload its zip at https://addons.mozilla.org/developers/ and choose **On your own**. Raise `version` in `extension/manifest.json` before each upload.

## Test

```
cd test
npm install
npm test
npm run test:firefox
```

In those tests, 500 adds take about 2 seconds at 200 ms each. Real speed depends on Chase.

`test:firefox` uses the Firefox installed on this computer, with a temporary profile.

Tests run against a fake Chase with invented data and never contact the real site.
