# Plan: POS & Integrations on or off for each store

Status: **the owner chose A1 on 31 December 2026. Step 1 (the silent till) is built, app v71. Steps 2 to 4, the switch itself, are built on the owner's word of 31 December 2026: B1 (a store starts on) and C (only Mwakete, on the admin page).** Written 31 December 2026, from the code of both repos and from running it (D3 in the marketplace's `docs/MWAKETE-INTEGRATION-AUDIT.md`).
Goal: Mwakete can stop POS & Integrations for one store without stopping it for everybody.

## How it is today
- One switch, `POS_HUB`, for the whole marketplace. It is a setting in Google Apps Script, not a button.
- A **seller** can already stop their own side: remove a till, pause a connection, switch online orders off for a till.
- **Mwakete** can stop only everybody at once, or close a store completely.
- Two stores are live, DSC26 and Mote Nakau Fishing, both the owner's test stores. So the switch has no store to protect yet. It becomes useful when real sellers join.

## What was found
**1. A till that mwakete.com refuses does not tell the staff (fixed in v71).** Run with the real app and backend:

| What happened | Till | Online | Quick sale said | Business setup said |
|---|---|---|---|---|
| Everything switched off, 2 sold | 6 | 8 | nothing | "not switched on for mwakete.com yet" |
| Switched on again | 6 | 6 | | "Shared" |
| Till removed on mwakete.com, 1 sold | 5 | 6 | nothing | "This till was removed on mwakete.com" |

The sales are not lost: they are counted when sharing starts again. Until then customers can order online what the shop has already sold. This can happen **today**, when a till is removed or a connection is paused. A switch for each store would make it happen more often, so it has to be fixed first.

**2. One way around the switch.** A till connected with the owner's sign-in ("Connect to Mwakete") shares stock without looking at `POS_HUB` (`posStockSyncOwner`). A switch for a store has to stop that way too, or it does not do what it says.

## What is suggested
Two switches, both must be on: the main one (`POS_HUB`, stays as the emergency stop) and one for each store.

**Switched off for a store means:**

| Stops at once | Goes on |
|---|---|
| Stock sharing, by code, by connection and by sign-in | The till sells as always |
| Name and logo kept in step | The store, its products and its orders on mwakete.com |
| New till codes, online orders on tills | Links, tills and settings are kept |
| Other systems that push sales, and orders sent to them | Changes on the till wait, and count once when it is on again |

- The till says on Quick sale that stock is not shared, and why.
- The seller's page says "switched off by Mwakete for your store" and how to ask.
- Each change is in the audit log, with a reason.

## Decisions for the owner
**A. When?**
1. **Fix the silent till now; build the switch when the first real seller is about to join (suggested).** The fix helps today. The switch protects nobody yet.
2. Both now. Ready early, at the cost of one more backend deploy now.

**B. What does a store start with?**
1. **On (suggested).** Every store can link a till, as now. Mwakete switches a store off when there is a problem.
2. Off, until Mwakete allows it. More control, and work for each new seller. DSC26 and Mote Nakau Fishing would be switched on in the same step.

**C. Who can use the switch?** Only Mwakete, on the admin page (suggested). Sellers have their own switches already.

## Steps
One pull request each. The owner merges each.
1. **Till** (`mwakete-pos`, app update): Quick sale says it when mwakete.com refuses the till: removed, paused or switched off, each in plain words. Not for a short loss of internet. Tests: the three rows of the table above, and that the message goes away by itself. In the connection test.
2. **Backend** (`simple-kiri-shop`): the switch as a column of the store's row; one function that every POS action asks, for a store instead of for the marketplace; also `posStockSyncOwner`, pairing, name and logo, open orders, the push and the orders sent out. A new version stamp, one deploy. Tests: every POS action is refused for a store that is off and works for one that is on, and a test that fails when a new POS action forgets to ask.
3. **Admin page** (`simple-kiri-shop`): a list of stores with their tills, last seen, and the switch with a reason.
4. **Guides**, and the full connection test: off, sell, order, on again, one true count.

Decision A1 is step 1 only. Steps 2 to 4 wait here.

## Risks
| Risk | What keeps it small |
|---|---|
| A POS action is forgotten and stays open | One function for all, and a test that looks for actions without it |
| Working stores stop by mistake | An empty cell means the start value of decision B; tested with today's rows |
| Online stock is too high while a store is off | The message on Quick sale; the changes are counted when it is on again |
| Slower requests | The store's row is read already in most actions; the check adds no second read there |

## Not in this plan
- A price or a plan for the POS. It stays free.
- Closing a store, or a seller's own switches. They stay as they are.
