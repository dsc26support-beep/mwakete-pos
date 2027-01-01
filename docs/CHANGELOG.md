# Changelog

## 1 January 2027: one damaged record does not stop the till (app v92)
- The till starts its parts one after the other. A damaged record, such as a purchase order without its lines, stopped everything after it: discounts, scanning, the PIN lock, backup, the cloud account. Now only the part that needs the record does not open; selling and the rest go on.
- A message at the top of the till says which part it is, and Diagnostics keeps the reason for support. Nothing is deleted.
- A damaged activity log does not switch off the PIN lock or the approval PIN.
- Restoring a backup file leaves out damaged purchase orders, quotes, suppliers and price lists, and says so, as it did for sales and products.

## 1 January 2027: the category list of mwakete.com (app v91)
- A category that is added on mwakete.com now reaches the tills by itself, within a day. The security rules of the till's site refused the list, so the till used the one that is built in. That one was up to date: no product had a wrong category because of this.
- The rules allow this one public file of mwakete.com, and nothing else there.

## 1 January 2027: barcode labels (app v90)
- Wholesale: tick products in Products, tap "Print labels" and choose how many of each. On the label: shop name, product name, price, pack size, and a barcode with its number.
- Paper: A4 sheets with 24 labels (70 x 37 mm), also a sheet that was partly used, and label printers with 40 x 30, 50 x 30 or 58 x 40 mm. Printing goes through the browser, so the printer has to be set up on the device. The till remembers the paper.
- A carton has a label of its own, with its own price and code: with the code of the product, the till would sell one piece.
- Something without a code gets an internal one with a tap. Nothing else of the product changes.
- Not in Counter and Retail.

## 1 January 2027: erase this till (app v89)
- Business setup has a new last section, "Erase this till", for a device that is sold, given away or started again. Everything on the device goes, photos and the link to mwakete.com too, and the till asks to be set up as on the first day.
- Only the owner: on a till with a cloud account you have to be signed in as the owner of that account; otherwise the approval PIN is asked, when there is one.
- It needs a backup file made after the last record, and the word ERASE. All or nothing: when it cannot finish, nothing of the records is gone.
- The cloud account and mwakete.com are not erased.

## 1 January 2027: a barcode for every new product (app v88)
- A new product needs its barcode: scan it with the camera or a scanner, or type it. Nothing on it? "No barcode" gives it an internal SKU such as MW-7K4P2, also without internet. Products from before stay as they are, and can be edited without a code.
- Scan buttons with the camera: Add product, Edit product (also the second barcode), the search in Products, and the stock take, where it opens the product's line.
- Camera and scanner now work in Counter too.
- A barcode that another product, or one of its packs, already has is not saved a second time: the till names that product and opens it.
- Products from a file without a barcode get an internal SKU by themselves. Products from mwakete.com keep the code they have there: only mwakete.com makes one for them, or two tills would make two.
- A 12-digit barcode that one scanner reads with a 0 in front and another without is the same barcode.
- Help and support: the phone number of Mwakete is now +686 73008629.

## 1 January 2027: categories to check (app v87)
- mwakete.com gives a product from the till its subcategory, and corrects a category that clearly does not fit the name. The till then asks: Products shows one line, "3 categories to check", with Change it and Keep mine for each (and Change all). Everybody sees it; the owner, a manager and inventory staff can answer.
- After Keep mine it is asked again 1 day, 3 days and 1 week later, each time with one more reason, then never. The answer counts for every till of the shop, and is kept until there is internet.
- The till keeps the shop's own category until the shop says yes. Before, a linked product took over the online one at the next sync.
- Online orders: while it loads, three moving dots stand in the place of the icon, in the middle of the button (before: squeezed in under it).
- No new cloud rules: the question and the answers are kept by mwakete.com.

## 1 January 2027: English names on mwakete.com (app v86)
- mwakete.com now asks for an English product name (a Kiribati word may stand beside it, as in "Babwai (swamp taro)"). The till itself accepts any name.
- Phones: messages at the bottom ("Sale completed", "Saved") are above the bar, no longer hidden behind it or behind an open window.
- Send a receipt: one tidy column; the words fit in Share as picture and Share as PDF.
- A new product that mwakete.com refuses no longer holds back the other new products. The till names it and says why, and tries again once it is changed.

## 1 January 2027: suggested category inside the box (app v85)
- Fixed: the help guides link to the Cash Box again (since the new name in v83 they did not).
- Add and Edit product: the suggestion is a button inside the empty Category box, with only the category on it. Tap it to fill the box; tap beside it to type your own. Saved with the box still empty, the suggestion is used (before: no category).
- The sentence about Mwakete categories under the box is gone.
- Email support: "Address copied." and "Message copied." are blue; the sentence about a missing email app is gone.

## 31 December 2026: online orders and messages on every screen (app v84)
- A till connected to mwakete.com shows two icons beside Your business, your control, each with a number (99+ at most): open online orders, and chats with something unread. For both kinds of connection. The line on Quick sale is gone.
- Orders opens the list, as before only where the owner switched it on; elsewhere it says how to. Messages opens mwakete.com. Only two numbers come to the till (`posWaiting`, `posWaitingOwner`).

## 31 December 2026: Install button in Business setup, Cash Box (app v83)
- Accounts: the warning about an unsafe ledger shows only on a till that uses its own Google Sheet, not with a cloud account. Plain words: Saved online, Only on this till.
- Register and drawer are now called Cash Box in the menu, the screen, messages, the shift report, the activity log and the guides. Saved shifts, links and backups are unchanged.
- On a computer, Install the app always has its button: the browser's own Install window, or the steps for Chrome, Edge, Safari or Firefox. Installed: it says so, without a button.
- Copy install link. The version line now shows the app number too.

## 31 December 2026: mwakete.com buttons under the last product (app v82)
- Products page, only on a till connected to the store account: import (two), publish, sync. Each opens a popup that says what it does, with Start and an x in a circle.
- Shown only while the work does not happen by itself: Add new products from my online store hides the two imports, Put products I add on my online store hides Publish, both hide Sync.
- Invoices print TAX no. and Customer TAX no. instead of VAT no., as mwakete.com does.
- Price lists: Discount or Increase, in percent or as an amount, and Back to normal prices for all, for what was found, or for one product.

## 31 December 2026: archive in both places (app v81)
- After an archive, a bulk archive or a removal the till asks whether to stop selling the product on mwakete.com too. Not connected: it says that shoppers may still order it. A listing with other kinds on sale stays.
- Business setup, Mwakete store: one line per action with its message underneath; one import button instead of two.

## 31 December 2026: Publish names what shoppers do not see (app v80)
- Products that are archived, hidden or being checked on mwakete.com are named with the reason, and no longer counted as online.

## 31 December 2026: an update runs the new files (app v79)
- A till that updated within an hour of its last visit could store the files of the release before under the new version, and kept running the old code until the next release. Now an update always fetches every file from the site, and the site asks browsers to check (`Cache-Control: no-cache`; unchanged files are not downloaded again by the page).
- This release also puts right the tills that are in that state. New browser suite `tests/e2e/update.e2e.js`.

## 31 December 2026: photos go online with Publish (app v78)
- Photos added on the till reach the listing on mwakete.com. Before, they were sent under a name mwakete.com does not read ("No image data received").
- The till keeps a sharper copy (1000 pixels) of a new photo until it is online. Photos from before go up small; choose them again for a sharp one.
- The message tells a product that is not published from one that is online without its photo.

## 31 December 2026: POS & Integrations switched off for one store (app v77)
- When Mwakete switches off one store on mwakete.com, its tills say so on Quick sale and in Business setup, and whom to ask. Older tills say that it is switched off on mwakete.com. Sales go on and are counted once when it is on again.

## 31 December 2026: no sign-in code (app v76)
- Connect to Mwakete says what to do when no code arrives: spam folder, then Create account on mwakete.com with the same email, which confirms it. Before, an account whose email was never confirmed waited for a code that was never sent.

## 31 December 2026: activity log count (app v75)
- The number of entries follows each new entry. Before, it was counted only when the app started.

## 31 December 2026: staff roles (app v74)
- Product changes by managers and inventory staff now go to the cloud and the other tills. Before, they stayed on that till and the next change by the owner undid them. Remove archives a product for staff; only the owner removes it for good.
- An auditor's till changes nothing. Before, an auditor could change stock on the till, and on a linked till that went to mwakete.com.
- Shop settings, approval limits, backup and the link with mwakete.com are for the owner and managers.
- Each person sees their own role and what it can do. Without internet a staff till keeps the role it had last time.
- One table for this: `js/staff-rights.js`; a unit test compares it with `firestore.rules`. New browser suite `tests/e2e/staff.e2e.js`.

## 2026-12-31 (v73: what the screens show and keep)
- Lock: it covers every open window. Before, an open receipt, held sales, or a send window stayed in front of it and could be used. Nothing shows through it any more.
- Quotes, Stock, Purchasing, Reports and the low stock list are current when opened, and while open when products change. Before, a quote could be filled in with an old price.
- Stock take: the cursor stays in the box when something arrives, and the counts are cleared after they are applied.
- Business setup: a change that is not saved yet is no longer replaced when a sync ends (`js/form-fill.js`).
- The Stock page fits a small phone, also with very long product names.
- New browser suite `tests/e2e/screens.e2e.js`.

## 2026-12-31 (v72: product list, Edit button)
- Fixed: the Products page said "No products added yet" after an update from mwakete.com, until it was drawn again. No product was lost.
- The Edit button on the Products page has the size of the Remove button.

## 2026-12-31 (v71: a refused till says so)
- Quick sale now says when mwakete.com does not take stock changes from this till: removed, paused, switched off, wrong date or time, or a sign-in that ran out. Before, only Business setup said it.

## 2026-12-31 (v70: products and cloud accounts, pilot locked)
- Fixed: a till that signed in to another cloud account lost its products. It now keeps them, sends none of them, and asks: add them to this account, or remove them from this till.
- The central stores pilot is locked. `docs/STORES_PILOT_TEST_PLAN.md`.

## 2026-12-31 (guides: one true stock count)
- `docs/MWAKETE_INTEGRATION.md` is written new: who owns what, the stock rule, the ways to connect and the calls. It still said that the POS is not connected to mwakete.com. Other guides that said the same, or that stock is always per device, are corrected. No change in the app.

## 2026-12-31 (a till that does not share stock says so)
- Quick sale shows a message on a till that has products from mwakete.com and does not share its stock: "Sales here do not lower your online stock." With a button to the place where it is linked, and one to hide the message on this till. It comes back if the till was shared again and stops.
- A till that was connected with "Connect to Mwakete" and cannot connect again by itself (a store with two-step sign-in, after a restart) says that its sales wait until you connect again.
- Business setup shows it too, beside "Mwakete store". Shops without products from mwakete.com see nothing. No sale is blocked and no stock changes.

## 2026-12-31 (the older stock sync is gone)
- The app no longer contains the older way to share stock, which sent whole counts and could overwrite a newer online count. It was only used while mwakete.com did not know the present way, which it does since 26 December 2026. Nothing changes on the screens.
- A till that was still waiting to send a count the older way settles it correctly after the update.

## 2026-12-31 (linking a till: the online stock count wins)
- When a till is linked and no count was agreed with mwakete.com before, the online count is used. Before, some tills kept their own number and changed the online one, for example after "Send in-store sales".
- Business setup, Mwakete store then lists the products whose number was replaced ("Socks: 12 here, 7 online"), until it is read. The Activity log has it too.
- Unlinking a till and linking it again keeps what was sold in between, as before.
- A sale made while a product is being put online now lowers the online count.

## 2026-12-31 (no sale is lost from the stock count)
- Saving a product no longer brings back an old stock count. Before, a sale or an online order that came in while **Edit product**, a bulk change, a CSV import or a stock take was open was wiped from the count, on the till and, for a sale not yet sent, online too. The sale itself was always kept in Sales history.
- Stock take: what is sold between typing a count and "Apply" comes off the counted number.
- CSV import with "Also replace the stock count": what is sold after the file was opened comes off the number in the file.
- Counts that are already wrong are not repaired by this: do a stock take.

## 2026-12-30 (central stores pilot, switched off: cashier rights)
- Firestore rules for `stores/**`: only the owner or a manager creates products or changes prices; a cashier changes stock only, by selling, and reads only their own sales. Nothing changes in the app: this backend is off, and the rules take effect only when `firestore.rules` is published by hand.

## 2026-12-30 (product photos on Quick sale)
- Quick sale shows each product's photo beside its name, also on pack buttons, and a small one on each line of the cart. A product without a photo shows the first letter of its name on a colour. "Show product photos on Quick sale and in the cart" in Business setup, Your store, switches them off.
- The Products list loads its photos only when it is on the screen. Before, every online photo was downloaded in full each time the app opened.
- For Quick sale, photos from mwakete.com are downloaded once, small, and kept on the device, so they show offline. The copies are not in the product, the backup or the cloud account, and are removed when no product uses them.

## 2026-12-30 (Import my Mwakete products: the same name is not added twice)
- An online product with the same name as a product on the till, not linked to the online store, is left out and named, with what to do: give both the same barcode if they are the same product, or change one of the names. Before, it was added a second time. Adding by itself already worked this way.

## 2026-12-30 (Import my Mwakete products: nothing is written over)
- "Import these products" looks at the till and the cloud account again before it writes. A product that arrived by itself, was sold or was changed after the preview is skipped. Before, it was written over with the online copy, which lost a sale not yet sent to mwakete.com and the cost price. If the cloud account cannot be read, nothing is imported and the button can be tapped again.
- Switching on "Add new products from my online store to this till" works at once. Before, it did nothing until something changed online or the app was opened again.

## 2026-12-30 (TAX section wording)
- Business setup: the VAT section is called TAX. The number is "Your Tax registration number from the Ministry of Finance" and may stay empty. The helper text is "If your prices are already VAT inclusive, leave it at 0%." Invoices, quotes and reports say VAT.
- **The VAT rate starts at 0%** instead of 12.5%, for a till where no rate was saved. A till that already made invoices with VAT keeps the rate of its newest one. A shop that adds VAT sets its rate on every till, also on a new one.

## 2026-12-30 (products sync by themselves; loading dots)
- New products on mwakete.com are added to a linked or connected till by themselves. Products added on a till connected with "Connect to Mwakete" go online by themselves, if they have a price and a category. Only products added from now on: the ones that were there before are put online with Publish. Each has a switch in Business setup, Mwakete store. mwakete.com's name and price are kept when they differ.
- No doubles: the same name and price is linked; the same name with another price is left alone and named. The cloud account is read first, because another till may have added the product. Staff tills add and publish nothing. A product removed on a till does not come back by itself; "Add my online products to this till" brings it back.
- Three dots turn in a circle beside a button's words when its work takes longer than 0.3 seconds (`js/busy.js`).
- Phones and tablets no longer show "Install the app" in Business setup: they have the App Install tab.

## 2026-12-30 (VAT, and an Activity log section)
- Screens, receipts, invoices, quotes, reports, the exported report and the guides say VAT instead of tax. The heading "TAX INVOICE" stays, because it may be the legal name of the document. Rates, amounts and saved records are unchanged.
- Business setup: the Activity log is its own drop-down, after "This device and screen lock". Its heading shows the number of entries, or "Was changed" when the check of the log fails.

## 2026-12-30 (staff codes explained)
- A wrong staff or business code now says what is wrong (an email, a made-up code, your own code) and where to find the right one. The message stays under the form. Spaces and line breaks in a pasted code are ignored.

## 2026-12-30 (page names are links)
- In helper texts, messages and Help guides, the name of another page is a link to it: once in each sentence, on the page's name. A page the business type does not have opens Business type and says which types have it. mwakete.com opens in a new tab.
- After a link in a guide, a "Back to guide" button returns to the same place in it.
- Not linked: the short pop-up messages at the bottom, buttons, form labels, dialogs, and the guide cards' subtitles (the card itself is a button).

## 2026-12-30 (AUD only)
- The currency is always AUD, Australian Dollars. It is shown in Business setup and the first set-up, and can no longer be typed. A till with another code changes to AUD when it next starts. Prices are not converted, and sales already made keep the code they were made with.

## 2026-12-30 (App Install tab on phones and tablets)
- Phones and tablets show the "App Install" tab from mwakete.com on the right edge of every screen, with a white background. It replaces the pop-up there, so nothing covers a sale. It stays until the app is installed; the small x hides it for that visit. Computers keep the pop-up.
- Where the browser cannot install with one tap (iPhone, iPad), it shows the steps beside the tab.

## 2026-12-30 (sync card: send the verification email)
- While the signed-in email is not verified, the button on the sync card says "Send Email" and the text "Send verification email to (your email)". It sends the email, or starts syncing if the email was verified in the meantime. Not more than one email a minute.

## 2026-12-30 (Connect to Mwakete: linking an account, and a reason you can find)
- If the email already has a Mwakete account, the POS now emails a code and links the account when the code is typed in. Before, it said to sign in on mwakete.com, which never made the link.
- The reason for a failure is in red right under the button, and in the message at the bottom.
- A lost or expired code no longer blocks the screen: tap Connect to Mwakete again.
- Found, and to be fixed in mwakete.com's settings: its server uses the POS web key, which Google refuses from a server. See Troubleshooting.

## 2026-12-30 (support section, and an email button that always works)
- "Email support" did nothing on a device with no email app set up. It now asks: open the email app, open Gmail in the browser, or copy the address or message. The same for the email link and saved reports on the Help page.
- "Diagnostics for support" is its own section in Business setup, under Business type, with email, Messenger and phone. Its heading shows how many problems the app noted in the last 7 days. "Backup and support" is now "Backup".
- The app version in the diagnostics was out of date; it is now 2026.12.30.
- Screen readers now read the date and amount of a credit note in Sales history. This was the accessibility fault the scan reported only now and then.

## 2026-12-30 (EFTPOS, bank, M-PAiSA and Teremo as quick as cash)
- These sales finish with one tap: no warning pop-up, no "record only" or "unverified" words at the till or on receipts. A quiet line says what to check, per method. The record itself still says it was not confirmed by a bank (`paymentVerified: false`); the app cannot see the money.
- Teremo (a transfer checked at the post office) is a new payment method. "Other" is no longer offered; sales already saved as Other keep that name everywhere.
- Register: totals for each of these methods under "Not in the drawer", also on the shift report. The drawer count stays cash only.
- Business setup, Your store: "Payments you accept" can now be changed after the first set-up.
- **Needs the new `firestore.rules` published before Teremo sales can reach a cloud account.** Until then they wait on the device, and the sync message says so; they are not marked as refused.

## 2026-12-30 (shorter Business setup, clearer Connect and verification)
- Business setup is a list of drop-downs, each with a short status. Your store (logo, name, currency, stock warning, cash rounding) is first and open; Business type is second.
- The two mwakete.com parts are one section, Mwakete store. The Google Apps Script box and its switch moved to Advanced.
- "Connect to Mwakete": the reason for a failure stays on the screen. Before, it was replaced at once by the standing text.
- A till that was connected to the store account now reconnects by itself after a restart, as it was meant to. The check for a signed-in account never passed before.
- mwakete.com's own address is refused in the Google Apps Script box. Where it was already saved, it is removed, the switch that needs it is turned off, and Advanced says why. Sales stay on the device.
- Email verification: the app says when the email could not be sent, notices by itself that the link worked, and explains spam and used links. The service worker no longer handles Google's sign-in and email-link pages. Cache v59.

## 2026-12-30 (pack sizes in Edit product)
- Wholesale: pack sizes can be added, changed and removed on a product that already exists (up to five). Before, only while adding a product.
- The question before saving below cost now also looks at fixed pack prices, per unit. Cache v58.

## 2026-12-27 (your business name at the top)
- With a business name saved, the header, the page heading, the browser tab and the footer show it in place of "Mwakete POS".
- With no name, the header shows "Add your business name". Tapping it opens the box in Business setup.
- The name of the installed app's icon stays "Mwakete POS". Cache v57.

## 2026-12-27 (Help & guides brought up to date)
- Every guide was checked against the app. Wrong statements are gone: camera scanning, quotes, purchase orders and the mwakete.com link all exist, and are now explained.
- New guides: installing, editing and removing products, stock and stock takes, CSV import, purchase orders, card and split payments, holding a sale, sending receipts, refunds and corrections, the cash register, reports, quotes, cloud account, backup file, staff, PIN and approvals.
- Corrected on the Customers screen and in the privacy guide: when a trade customer is invoiced and there is a cloud account, their name and credit details are copied to it. The app already did this; the text said names never leave the device. The privacy guide also says that publishing products to mwakete.com shows their pictures there.
- A test now fails when a guide names a button that no longer exists. Cache v56.

## 2026-12-27 (prices for each price list)
- Wholesale: special prices can now be set for products that already exist. Before, only while adding a product.
- Price lists, "Set prices": shows every product. A percent off fills in the prices (all products, or the ones found by search), any price can be changed by hand, and nothing is saved until "Save prices". Prices below cost are asked about first.
- Edit product has a price box for each list.
- The till shows the Price list box only when there is a list to choose.

## 2026-12-27 (customer box at the till)
- Retail and Wholesale: type part of a name or phone number to find a customer. "+ New customer" saves a name and phone during the sale and chooses that person. Empty means "Walk-in (no name)", still the default.
- Fix: a sale put on hold no longer leaves its customer chosen for the next sale, and the customer comes back when it is resumed. Cache v55.

## 2026-12-27 (complete Add product form, suggested categories)
- Add product now has the category and picture in every edition, and the other Edit fields (cost price, second barcode, reorder level, unit, trade minimum, description, quantity discounts) under "More details".
- Typing a product name suggests a category, for example "Sunday Shoes": Fashion & Beauty. Tap the suggestion to use it; nothing is set by itself. It learns from how the shop filed similar products, then uses a built-in word list. It works offline and sends nothing.
- The Counter edition now also offers the Mwakete categories when editing a product (the list was empty there).

## 2026-12-27 (safer product removal, cards on phones)
- Products: "Remove" no longer deletes at once. It shows an X in a circle; the X asks for confirmation, then removes the product. Past sales are kept.
- "Edit" is a larger green button below the smaller red "Remove".
- On phones the product list shows cards instead of a table that scrolls sideways. Cache v54.

## 2026-12-27 (split payment in the dropdown)
- "Split payment" is now a choice in the payment method list and replaces the checkbox. Its fields appear only when it is chosen: enter the first amount and the second method pays the rest.
- Cash can now be the first payment (20.00 in cash, the rest by card) as well as the last. Change is still given on the cash part only.
- The choice goes back to cash after the sale, and is not offered when the shop accepts only one method. Saved sales keep the same format. Cache v53.
- When no cloud account is set up, the sync message now reads "Your sales are saved on this device only. Set Up Now". The link opens the Cloud account form in Business setup.

## 2026-12-26 (activity log in the cloud)
- While a cloud account is signed in, each device's activity log is copied to the business's cloud, where nobody can change or delete it. Business setup shows how far it is. **Needs the new `firestore.rules` published**; until then the app says so and works as before.
- One refused entry no longer blocks the rest, and a business that signs in later does not receive the entries of the one before.
- Brought over from draft PR 2 (step 8), without its administrator role. Cache v52.

## 2026-12-26 (safer backup restore)
- Restored records wait for the cloud account to confirm them again; none comes back marked as synced. What the cloud already has is confirmed, even when another staff member sent it first.
- A restore no longer replaces sales, payments, credit notes, shifts or stock changes that are on the device, and keeps the device's products, customers, suppliers, orders and quotes unless the file has a later version. Stock sold since the backup stays sold.
- Products restored for a new cloud account are no longer removed again by its first sync.
- Many waiting records are sent 200 at a time, so a lost connection costs one round. Started from draft PR 2 (step 4). Cache v51.

## 2026-12-26 (stronger PINs)
- Lock and approval PINs are stored with a much slower hash (PBKDF2, at least 100,000 rounds, set to what the device can do in about 0.15 seconds), so a copied record takes far longer to guess. PINs in use keep working and are upgraded at the next correct entry.
- "Forgot the PIN?" on the lock screen: enter the password of the account signed in on this device to remove the PIN. Sales and products are not touched. Needs the internet; without a signed-in account the PIN cannot be removed this way.
- Brought over from the earlier draft PR 2. Its rule for changing the approval settings was already live. Cache v50.

## 2026-12-26 (link a till with a code)
- A till is linked with a one-time code: on mwakete.com, POS & Integrations, Add a till, then type the code in Business setup. No Connection ID or Secret to copy. Each till gets a key of its own, kept so that it can sign but never be read or copied, and can be removed on its own on mwakete.com. The key works for stock, name and logo only.
- An owner connected to the store can press "Keep this till linked" instead of typing a code.
- Tills linked with a Connection ID and Secret keep working. Needs the mwakete.com update `postill1-2026-12-26`. Cache v48.

## 2026-12-26 (one stock count, receipt printers)
- One stock count for the mwakete.com store and every linked till. In Business setup, link the till (Connection ID and Secret) and tick "Share stock". A sale lowers the online count within a second or so; online orders and other tills' sales show within about 5 seconds while the till is in use, 15 when idle. Tills send what changed, never a count, so nobody's sale is overwritten, and a lost answer is never counted twice. Offline sales wait and are sent later. Works for cashiers too: no store sign-in is needed on the till.
- "Connect to Mwakete" uses the same way. Until mwakete.com has its update (`posstock1-2026-12-26`), the earlier sync keeps working.
- Products with varieties: each variety is now its own product on the till, with its own price, barcode and stock. An older single product for all of them is archived.
- Units held for online orders that are not fulfilled yet show at the till, with a warning when a sale would use them.
- Direct receipt printing to 58 mm and 80 mm ESC/POS printers by Bluetooth, USB or serial, with a test page and "print after every sale". Not possible in iPhone and iPad browsers. Tested with a simulated printer only. Cache v47.

## 2026-12-26 (later)
- Product photos from mwakete.com now show in the live POS (its security settings blocked them). They need the internet; a photo added on the device is kept, and still shows offline, until the seller changes the photo online.
- "Send in-store sales to my Mwakete online store" now sends refunds too. Goods put back on the shelf go back into online stock. Refunds of sales that were never sent are not sent.
- The same switch now counts a pack as its single units: a pack of 24 takes 24 off online stock, not 1. Cache v46.

## 2026-12-26
- Stock is now shared with a connected mwakete.com store: an online order lowers the POS count (once the order is marked Fulfilled on mwakete.com), and a shop sale lowers the online count. Before, the POS count replaced the online one, which undid online sales. A lost reply is never applied twice. The first sync after this update still uses the POS count. Products with several varieties keep their stock online.
- "Publish my products to Mwakete" lists new products with their price and stock, and no longer touches products already online. Before, it removed the price and stock of a listing that was already online; pressing Publish again repairs those from the POS price and stock. A product whose category is not one of the store's is not published, and the screen says which category names to use.
- Stores with more than 20 products online are read in full.
- "Send in-store sales to my Mwakete online store": sends only sales made after it is switched on, tries a failed one again, and pauses while the POS is connected to the store account, so a sale is never taken off twice. A device that already had it on before this update keeps sending its unsent sales. Cache v45.

## 2026-12-15 (later)
- Keep your store name and logo in step with mwakete.com: in Business setup, paste the Connection ID and Secret from mwakete.com > POS & Integrations once. After that, whichever side was changed last wins, within a minute or two while the POS is open and online (also right after a change here, and when the device comes back online). The first time, the name and logo on mwakete.com are used where they differ; a store with no logo gets the POS logo. A logo from mwakete.com is shrunk to 256 px. Messages in plain words for a wrong secret, a wrong clock, a paused connection and being offline. Unlink at any time. Only the store name and logo are shared: no sales, products, customers or stock.
- The Connection ID and Secret stay on the device and are never put in a backup (a backup file cannot plant a link either). Requests are signed in the browser (HMAC-SHA256) and go only to an Apps Script address on script.google.com.
- Needs the mwakete.com backend update (new action `posBrandSync`) to be deployed by the owner and confirmed with `?action=getVersion`.

## 2026-12-15
- Store logo and name: in Business setup the owner can add a logo (PNG, JPG or WebP; shrunk to 256 px and kept on the device). It replaces the "M" in the header, shows above receipts and invoices on screen, and shows on the sign-in panel. With no logo the store's initials show in a circle; with no name the usual "M" stays. The header shows the store name with "Mwakete POS" beneath. A copy of the name and logo is kept in the browser so the first screen can show it before the database opens. SVG files are refused. Backups include the logo and refuse an unsafe one on restore. Nothing is sent to any server (automatic sync with mwakete.com is a separate, later step).

## 2026-12-14
- Install pop-up: when the POS is opened in a browser and is not installed, a pop-up in the middle of the screen asks "Install Mwakete POS?" with Install and Not now. Install starts the browser's own install prompt. Not now closes it for that visit and it asks again next visit. iPhone/iPad and Android browsers that have no one-tap install see the steps (Share, then Add to Home Screen) with a Got it button instead. Never shown inside the installed app, and not shown on desktop browsers that cannot install apps. Cache v37.
- Help & guides: two new official guides under Security, "Privacy: what the POS keeps" and "Using Mwakete POS: the rules" (plain language, matching mwakete.com/privacy.html and terms.html, section Mwakete POS). Operator MainKT Enterprise; sales and customer records kept indefinitely; wording flagged for legal review. No behaviour change. Service worker cache v36.

## 2026-12-03
- Camera scanning now works on every phone with a camera (bundled MIT reader in `vendor/`, torch button); receipts can be shared as a picture or PDF through the phone's share sheet (WhatsApp, email) and sent from the receipt pop-up.
- Stock take, stock history, cash rounding, per-customer purchase history, cancel/correct a sale, stock report CSV, second barcode, sync history, conflict notes, quantity-break prices.
- Held sales resume at the current shelf price and say what changed.
- Security: changing or removing approval limits/PIN needs the current approval PIN; refunds are re-checked after approval and cannot be double-submitted; backup restore keeps newer products/customers; removed staff lose their saved business on the next start; markup escaping, backup file checks, product id / updatedAt guards in the rules; mail subjects cannot carry line breaks; `*.md` / `*.log` no longer published; vendored files have recorded SHA-256 hashes.
- App Check: public reCAPTCHA v3 site key set, skipped automatically when Google's script cannot be reached; not enforced (owner registers the secret in the Firebase console).
- Mwakete adapter: draft `create()` with fake-server tests; still never called by the app.
- Tests: unit 385, 25 browser suites, accessibility scan, 50 rules tests, cloud emulator flow.

## 2026-11-25 (capability work)
- Checkout: cash change due, EFTPOS / internet banking / M-PAiSA recording (never "verified"), split payments, hold and resume sales, payment methods the shop accepts.
- Products: edit, archive, description, cost price (device only), unit, picture (device only), bulk edits, filters, stock value, price history, out-of-stock alerts, quantity cap, stock warning.
- Sales history: receipt numbers, search, filters, details, record checks, CSV export.
- Receipts: delivery queue through the user's own email / SMS / WhatsApp app with confirm / fail / retry.
- Customers: email, address, group.
- Reports: today, yesterday, week, month, custom range; filters; profit estimate with its assumptions; print and CSV.
- Staff roles: cashier, manager, inventory, auditor, enforced by Firestore rules.
- Security: screen-lock PIN, idle lock, lock-out, tamper-evident activity log, device name and device id on sales.
- Barcode: keyboard scanners anywhere on the till, camera scanning where supported, unknown barcode -> new product.
- App: PNG icons, install button, update banner, sync backlog count, first-run set-up card.
- Housekeeping: Auth smoke-test account and its data deleted; web API key limited to the two Hosting origins; optional App Check wiring; Mwakete adapter clearly "not connected".
- Fixed: a saved cart could be wiped on a slow start (draft restore race).

## Earlier
Firebase Auth + Firestore sync, roles, refunds, register, stock, purchase orders, quotes, delivery notes, statements, CSV, owner report, backup, diagnostics, accessibility. See `.handoff` notes and PR history.
