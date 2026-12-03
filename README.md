# Coffee tracker

A static page for a shared coffee kitty. The code is public; the ledger is not here. The page reads and writes
`data.json` in a separate private repo, using a fine-grained token you paste in (that one repo, Contents: read and write).

Cups count against stock in the month they were drunk, never on the payment date. Weigh-ins reset the stock estimate,
and whatever is missing between two weigh-ins is reported as unrecorded coffee.

Tests: `node --test test/`. No dependencies, no build step.

Files: `app.js` (routes, saving, undo, light and dark), `quick.js` (the Ledger's quick entry bar: every kind of
entry; Add links elsewhere open it), `entry.js` (the dialog that edits an entry), `views.js` (the four views), `charts.js` (helpers and the line chart), `model.js` (calculations), `store.js`
(GitHub API), `icon.svg` (logo and favicon; `apple-touch-icon.png` is the same bean, full-bleed, made with
`rsvg-convert -w 180`).

Light and coffee-dark colours follow the system until the switch in the header picks one; the choice is remembered on
that device.
