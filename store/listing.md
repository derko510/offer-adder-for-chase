# Store listing text

Copy these into the store forms.

## Name

Offer Adder for Chase

## Summary

See every Chase Offer you haven't added yet and add them all, on all your cards, at once. Unofficial.

## Description

Chase Offers have to be added one at a time, on one card at a time. This adds them all together.

- See every offer you haven't added, across all your Chase cards
- Add everything at once, or pick a card or single offers
- Search and sort by merchant, value, minimum spend or end date
- Check which offers are already on which card
- Optional: add new offers each time you open Chase (off until you turn it on)

Sign in to Chase as usual and a bar appears when there are offers to add. The extension never sees your password, has no ads or tracking, and sends your information only to Chase.

This is an unofficial extension. It is not affiliated with, endorsed by or sponsored by JPMorgan Chase. It relies on requests Chase doesn't document, so it may stop working if Chase changes its site. Check your Chase agreements and use it at your own risk.

## Notes to reviewer (Firefox)

The extension only runs on the signed-in Chase dashboard, so testing it live needs a real bank account. I can't provide a test login.

You can test it without one: the source at https://github.com/derko510/offer-adder-for-chase includes a fake Chase server. In the test folder, run "npm install" and then "npm run test:firefox". It runs the add-on in your installed Firefox and saves screenshots to test/output/firefox.

Data: it reads the user's offers, card nicknames, last four digits and Chase's own account ids from Chase, and sends those ids only back to Chase to list and add offers. No user data goes to the developer or anyone else. Merchant logos load from the image address Chase lists for each offer. The only stored value is the auto-add setting. The code is not minified and loads no remote code.

## Version notes

First store release. Works on desktop and Android.

## Chrome: Privacy practices tab

Single purpose:
Show the user's available Chase Offers and add the ones they choose to their cards.

Storage justification:
Saves one setting: whether to add new offers automatically when Chase opens.

Host permission justification (secure.chase.com):
The extension reads the user's offers from the signed-in Chase dashboard, shows its panel there and adds offers when asked. It runs on no other site.

Remote code: No, I am not using remote code.

Data usage: tick "Financial and payment information" and "Website content". They are handled in the page and sent only to Chase, but Chrome asks you to disclose that too. Then tick the three certifications.

Privacy policy:
https://github.com/derko510/offer-adder-for-chase/blob/main/PRIVACY.md
