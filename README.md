# Coffee tracker

A static page for a shared coffee kitty. The code is public; the ledger is not here. The page reads and writes
`data.json` in a separate private repo, using a fine-grained token you paste in (that one repo, Contents: read and write).

Cups count against stock in the month they were drunk, never on the payment date. Weigh-ins reset the stock estimate,
and whatever is missing between two weigh-ins is reported as unrecorded coffee.

Tests: `node --test test/`. No dependencies, no build step.

The Ledger is the home page: a band that says where things stand, the whole book of entries, and an entry pane
beside it that stays in view. A row says who, what and how much in a few words; its note shows when the row is
opened. Search, a Not paid switch and a Kind menu narrow the book. The pane shows "New entry", or the entry being
edited in its place; on a phone it is a sheet behind an Add entry button. A payment is two decisions, who and how
much: the kind, month and day are filled in, and the day and the note unfold when asked for. After a save the row
lights up and the line above Save says what was saved, with Undo.

Money and Beans each open with one sentence that says where things stand. Money keeps one chart; Beans draws the
forecast as a dashed line on the stock chart and says the price per kg in words.

Files: `app.js` (routes, saving, undo, the entry pane, light and dark), `quick.js` (the pane's "New entry": every
kind of entry; Add links elsewhere open it), `entry.js` (editing an entry in the pane), `views.js` (the three views:
Ledger, Money, Beans), `charts.js` (helpers and the line chart), `model.js` (calculations), `store.js`
(GitHub API), `icon.svg` (the favicon, which follows the system's light or dark mode; the header draws the same bean inline so it
follows the page's own switch; `apple-touch-icon.png` is the same bean, full-bleed, made with
`rsvg-convert -w 180`).

Light and coffee-dark colours follow the system until the switch in the header picks one; the choice is remembered on
that device.
