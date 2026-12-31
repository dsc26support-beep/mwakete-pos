# Plan: online orders on the till, with buyer contact

Status: **the owner chose A1 and B1 on 31 December 2026: first name, and phone after a tap; off until the owner switches it on for a till.** Step 1 (Privacy Policy) is merged, simple-kiri-shop PR 295. Step 2 (backend and switch) is merged and live (simple-kiri-shop PR 296, `orders1-2026-12-31`). Steps 3 (till) and 4 (guides) are built together, app v69, PR 62. Written 31 December 2026, from the code of both repos.
Goal: staff at the counter see which online orders are waiting, can prepare them, and can reach the buyer.

## How it is today
- The till knows only a number per product: "8 in stock, 1 held online". It does not know which order, who ordered or how it is collected.
- The seller sees everything on mwakete.com, on the Orders page: name, phone, email, island, village, address, note, items, payment. That needs the owner's sign-in.

## Two things that need care
1. **A till's key cannot see orders, on purpose.** It may share stock, and the store's name and logo, nothing else (`PosPairing.gs`). A till stands on a counter and can be lost or used by anybody in the shop. This plan opens that door a little, so it has to be the owner's choice for each till.
2. **The Privacy Policy on mwakete.com is not up to date.** It says that when a shop links the POS, "only the store name and store logo are kept in step". Stock and products are shared already (no personal data), so this sentence needs a correction now. Before a buyer's name or phone is shown on a till, it must say that too. It already tells buyers that the seller sees their name, phone, island, village and order.

## What is suggested
**A list "Online orders" on the till**, opened from Quick sale by a line such as "2 online orders waiting".

| Shown | Not shown |
|---|---|
| Order number, date, items and quantities | Email |
| Pick-up or delivery, and paid or not yet | Address, island and village |
| Buyer's **first name** | Family name |
| Buyer's **phone**, after a tap on "Show phone", with a call button | The buyer's note, payment references |

- **Off by default.** The owner switches it on for each till, on mwakete.com under POS & Integrations. Switching it off or removing the till stops it at once.
- **Nothing is stored on the till.** The list is kept in memory: gone when the list is closed or the till locks, and not in backups, the cloud account or the activity log. The price of that: without internet there is no list.
- **Only orders that are still open.** A completed or cancelled order disappears.
- **View only.** Payment, handover and cancelling stay on mwakete.com, so the till cannot change an order by mistake.
- **Light on slow connections.** The till asks when somebody opens the list, when the held number changes, and otherwise every 5 minutes, not with every stock check.

## Decisions of the owner: A1 and B1
**A. What may staff see?**
1. **First name, and phone after a tap (suggested).** Enough to call out a name at the counter and to ring.
2. Order number and items only. No personal data on the till, and no change of the Privacy Policy for buyers. Staff ask the owner for the phone number.
3. Full name and phone at once. Quicker, but anybody standing near the till can read it.

**B. Who switches it on?**
1. **The owner, for each till, off by default (suggested).**
2. On for every linked till. Easier, but tills that are linked today would start to show buyers' details without anybody choosing that.

## Steps
One pull request each. The owner merges each and runs one backend deploy.
1. **Privacy Policy** (mwakete.com): correct the old sentence, and add the new use. The owner approves the wording. It goes live before step 3.
2. **Backend** (`simple-kiri-shop`): a new action `posOpenOrders` for till keys, only for a till with the switch on; the switch on the store's page; a limit on how often it may be asked; an audit entry when the switch changes. Tests: another store's orders never come, the switch off gives nothing, a removed till gives nothing, and no field outside the table above is ever sent. A new version stamp.
3. **Till** (`mwakete-pos`): the line on Quick sale and the list. Tests: nothing is written to the device, and the list is hidden while the till is locked. The connection test gets the whole way: order, list, completed, gone.
4. **Guides**: Help, `MWAKETE_INTEGRATION.md`, `SECURITY.md`. The old sentence in Help about stock per device goes with it.

## Risks
| Risk | What keeps it small |
|---|---|
| Somebody at the counter reads a phone number | Off by default, first name only, phone after a tap, hidden while locked |
| A lost till | Remove it on mwakete.com: its key stops at once, and nothing is stored on it |
| A till shows another shop's orders | The store comes from the till's key, never from the request; tested |
| Slower backend | Asked for only when needed; one read of the orders |

## Not in this plan
- Completing, paying or cancelling an online order from the till.
- Messages to the buyer from the till, and printing order slips. Both can come later.
- Bookings and rentals.
