# Plan: faster stock updates between mwakete.com and the tills

Status: **waiting for the owner's decision. Nothing here is built.** Written 31 December 2026, from the code of both repos and a few timed requests to the live backend.

## How fast it is today
| What happens | Seen on the other side after |
|---|---|
| A sale on the till, then the online stock | about 2 to 4 seconds |
| An online order, then a till **in use** (touched in the last minute) | about 4 seconds, at most 8 |
| An online order, then a till that is open but **not in use** | about 10 seconds, at most 18 |
| A till that is closed, in the background or offline | when it is opened or online again, then within seconds |

Worked out from the app's timers (it sends 0.6 s after a sale; it asks 5 s after the last answer in use, 15 s otherwise) and the measured answer time of the live backend: 1.1 to 2.9 s, 11 requests on 31 December 2026. A real stock check reads more than those requests did, so it can take somewhat longer. Not measured with a real linked till.

**So the waiting is not where stock goes wrong.** A customer would have to order the last item within those few seconds. What does go wrong is a till that is offline, closed or not linked, for minutes or hours. A faster check does nothing for that; the messages on Quick sale (v68, v71) do.

## What could become a problem: many tills
- Every check reads four whole sheets, for all stores together: connections, stores, products and varieties. Also when nothing changed, which is nearly always.
- Google allows **30 requests at the same time for one account** ([Apps Script quotas](https://developers.google.com/apps-script/guides/services/quotas)). The backend runs as one account, so tills and shoppers share those 30.
- A till in use keeps about a quarter of one place busy (1.5 s of work, then 5 s of rest). About **100 tills in use at once** would fill all 30, and shoppers would get errors well before that. More products make each check slower, so the number goes down.
- Asking every second instead of every 5 would bring it to about 50 tills. **Only asking more often makes it worse.**

These are estimates, not a load test. Today there are two stores, both the owner's test stores.

## Options
1. **Leave it as it is (suggested).** It is quick enough, and nothing needs it yet. Take option 2 when one of these happens: 10 tills or more in use, "Service invoked too many times" or "too many scripts" errors in Apps Script, or a stock check that takes longer than 3 seconds there.
2. **Make each check cheap, then ask more often.** The backend remembers "nothing changed for this store" and answers without reading products and varieties. After that a till that is not in use can ask every 5 seconds too: at most about 8 seconds everywhere, with less work than now.
3. **Tell the tills at once, through Firebase.** Mwakete writes "something changed" to Firebase and each till listens: 1 to 3 seconds. It needs a second connection for each till, a sign-in on each till, new security rules, and one more thing that can fail. The free plan has 50,000 reads a day ([Firestore billing](https://firebase.google.com/docs/firestore/pricing)). Not worth it for a few seconds.

## Steps, if option 2 is chosen
One pull request each. The owner merges each.
1. **Backend** (`simple-kiri-shop`): a change mark for each store, set in the one place where rows of products and varieties are written, so that no way of changing stock can forget it. A till that sends the mark it knows gets "nothing changed" at once. Safety: a full check at least once a minute, also when the mark is lost or somebody edits the sheet by hand. A new version stamp, one deploy.
   Tests: each way of changing stock moves the mark (order, cancel, handover, restock, edit, import, another till); a hand edit is seen within a minute; another store's change does not move it.
2. **Measure** on the live backend, before and after.
3. **Till** (`mwakete-pos`): 15 seconds becomes 5. Tests: the connection test, and the number of requests in 10 minutes.

## Risks of option 2
| Risk | What keeps it small |
|---|---|
| The mark is not set somewhere, so a till shows an old count | Set in one place; the full check each minute; the true count is only on mwakete.com, and a till sends changes, never a count |
| Removing a till no longer stops it at once | The till's key is still checked with every request |
| More mobile data | A "nothing changed" answer is very small; measured in step 3 |

## Not in this plan
- Checks while the app is closed. A web app cannot do that dependably.
- Stock while a till is offline: it still adds up when the till is online again.
