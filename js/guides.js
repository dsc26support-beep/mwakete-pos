/* Guides & Links — in-app help centre (hybrid management model).
 *
 * Official content : bundled with the app (cached by the service worker), managed by Mwakete
 *                    through normal releases. It is read-only for businesses.
 * Business content : links and staff notes the owner adds. Stored locally in the existing
 *                    IndexedDB "settings" store (no schema migration). NOT shared across devices
 *                    until the authenticated backend exists.
 * This file is pure logic + HTML string builders so it can be unit-tested in Node.
 */
const GuidesCore = (() => {
  const CATEGORIES = [
    {
      id: "start",
      icon: "🚀",
      title: "Getting started",
      blurb: "Set up your business",
    },
    {
      id: "inventory",
      icon: "📦",
      title: "Inventory",
      blurb: "Products and stock",
    },
    {
      id: "sales",
      icon: "🧾",
      title: "Sales",
      blurb: "Record and review sales",
    },
    {
      id: "offline",
      icon: "📶",
      title: "Offline POS",
      blurb: "Work without internet",
    },
    {
      id: "google",
      icon: "☁️",
      title: "Cloud and backup",
      blurb: "Accounts, staff, Mwakete",
    },
    {
      id: "security",
      icon: "🔒",
      title: "Security",
      blurb: "Keep your business safe",
    },
  ];

  // Official guides describe only what the app does TODAY. Update them whenever behaviour changes.
  // tests/guides-current.test.js checks that the buttons and boxes named here still exist.
  const OFFICIAL_GUIDES = [
    /* ---------- getting started ---------- */
    {
      id: "g-setup",
      category: "start",
      popular: true,
      title: "Set up your business",
      subtitle: "Name, currency, logo and payment methods",
      description:
        "First set-up, business name, currency, AUD, Australian Dollars, logo, payment methods, cash rounding, stock warning.",
      steps: [
        "The first time you open the POS, a card on Quick sale offers to set up your shop. It asks for your business name, business type, the payments you accept and a name for this device.",
        "To change things later, open Business setup.",
        "Business setup is a list of drop-downs: tap a heading to open or close it. Under Your store, enter your business name, then tap Save settings. The currency is always AUD, Australian Dollars. If there is no name yet, tap Add your business name at the top of the screen.",
        "There, under Store logo, tap Choose a picture. Your name and logo show at the top of the screen and on receipts.",
        "Choose what happens when a sale needs more than the stock you have: warn, or do not allow the sale.",
        "Choose whether cash is rounded to the nearest 5 or 10 cents.",
        "Leave Advanced: Google connection alone. Most shops do not need it.",
      ],
    },
    {
      id: "g-tiers",
      category: "start",
      title: "Choose your business type",
      subtitle: "Counter, Retail or Wholesale, and how to switch",
      description:
        "Counter for restaurants and micro-sellers, Retail for shops, Wholesale for trade sellers. Edition.",
      steps: [
        "Open Business setup and tap Business type.",
        "Counter is the simple POS: a short product list and fast sales. It is the default.",
        "Retail adds barcode scanning, low-stock alerts, discounts, receipts, refunds, customers, reports, the Cash Box and stock changes.",
        "Wholesale adds everything in Retail plus price lists, pack sizes (cartons), trade customers, invoices, quotes and purchase orders.",
        "Every Wholesale sale becomes a tax invoice (VAT is 0% until you set your rate), paid at the till or on account.",
        "You can switch any time. Your products, sales, customers and price lists are kept. Switching to a smaller type only hides screens.",
        "Business type is a setting on this device. Set it on each till.",
      ],
    },
    {
      id: "g-install",
      category: "start",
      title: "Install the POS like an app",
      subtitle: "Put it on your home screen and keep it up to date",
      description:
        "Install, home screen, iPhone, Android, computer, update, new version.",
      steps: [
        "Open the POS in your browser while online. On a phone or tablet, tap App Install on the right edge of the screen. The small x hides it until you open the POS again.",
        "On a computer, a pop-up asks “Install Mwakete POS?”. Tap Install. Or open Business setup, Install the app, and tap the button: where the browser cannot install by itself, it shows the steps. Copy install link gives you the link for another computer, phone or till.",
        "On an iPhone or iPad, App Install shows the steps: tap the browser's Share button, then Add to Home Screen.",
        "Updates download by themselves. You are asked before the screen reloads, so a sale in progress is not interrupted.",
        "If something in these guides is not on your screen, go online, close the app and open it again to get the latest version.",
      ],
    },

    /* ---------- products and stock ---------- */
    {
      id: "g-add-products",
      category: "inventory",
      popular: true,
      title: "How to add products and prices",
      subtitle: "Name, price, stock, category and picture",
      description:
        "Products tab: name, price, opening stock, barcode, scan, no barcode, internal SKU, category, picture, photo, cost price, unit.",
      steps: [
        "Open Products.",
        "Enter the product name, price and opening stock.",
        "Barcode: tap Scan and point the camera at it, or type the number. Nothing on it? Tick No barcode: the app gives it an internal SKU such as MW-7K4P2. Without one of the two a new product is not saved.",
        "Category: as you type the name, the app may show one inside the box, for example Fashion & Beauty for shoes. Tap it, or just save: it is used. To choose another or type your own, tap beside it. If the app is not sure, it shows nothing.",
        "Picture: tap the box to take a photo or choose one. It is made small and kept on this device, with a sharper copy for your online store until you publish it. It shows beside the product on Quick sale and in the cart; without a picture, the first letter of the name shows. To switch this off, untick Show product photos in Business setup.",
        "More details holds the optional extras: cost price, second barcode, reorder level, unit, description, quantity discounts and the smallest quantity for trade sales.",
        "Tap Add product. It is saved on this device straight away.",
      ],
    },
    {
      id: "g-edit-products",
      category: "inventory",
      popular: true,
      title: "Edit, archive or remove a product",
      subtitle: "Change one product, or many at once",
      description:
        "Edit product, delete, remove, archive, restore, change price by percent, set category, bulk change.",
      steps: [
        "In Products, tap the green Edit button on a product, make your changes, then tap Save.",
        "To remove a product, tap Remove. This only shows a red X. Tap the X, then confirm. It cannot be undone. Past sales are kept.",
        "Not selling it for now? Tap Edit and tick Archived instead. It is hidden from the till, kept in reports, and can be brought back.",
        "To change many products, tick them, choose what to do (change price by %, set category, set unit, archive or restore), type the value, then tap Apply to selected.",
        "If a new price is lower than the cost price, the app asks before it saves.",
      ],
    },
    {
      id: "g-barcode",
      category: "inventory",
      title: "Scan barcodes and get low-stock alerts",
      subtitle: "With a scanner or the phone camera",
      description:
        "Barcode scanner, camera, SKU, reorder level, category, low stock list.",
      steps: [
        "When you add a product, scan its barcode or tick No barcode. If another product already has that barcode, the app says which one and opens it for you.",
        "With a scanner: on Quick sale, scan with a USB or Bluetooth scanner that types like a keyboard. The product is added to the cart.",
        "With a phone: tap Scan with camera, allow the camera, and point it at the barcode. Tap Light if it is dark, and Done when you finish.",
        "If no product has the barcode, the app offers to add it as a new product.",
        "Scan also stands beside the search box in Products, in Edit, and in the stock take: there it opens the product's line, ready for the number you counted.",
        "Low stock in Products lists items at or below their Reorder level, which is under More details (Retail and Wholesale).",
      ],
    },
    {
      id: "g-stock",
      category: "inventory",
      title: "Change stock and do a stock take",
      subtitle: "Retail and Wholesale: deliveries, damage and counting",
      description:
        "Stock tab, receive stock, damaged, lost, stock count, stocktake, movements, history.",
      steps: [
        "Sales and refunds change your stock by themselves. Use Stock for everything else.",
        "Choose the product, then what happened: goods received, damaged or lost, a count, or a correction. Enter the quantity and tap Save stock change.",
        "To count the whole shop, go to Count the whole shop and type what is really on the shelf. Leave a box blank to skip a product.",
        "Tap Check differences to see what is short or over. Tap Apply counts to set the stock to your count.",
        "Stock movements lists every change with its reason.",
        "Stock is counted on this device. Two tills do not share a count unless both are linked to your Mwakete store with Share stock turned on.",
      ],
    },
    {
      id: "g-csv",
      category: "inventory",
      title: "Import or export products with a spreadsheet",
      subtitle: "Add many products from Excel or Google Sheets",
      description: "CSV file, import, export, Excel, Google Sheets, bulk add.",
      steps: [
        "In Excel or Google Sheets, make a sheet whose first row is headings such as name, price, stock, barcode and category. Save it as CSV.",
        "In Products, open Import or export products (CSV file) and choose the file.",
        "Check the preview. Rows with a problem are shown with the reason. Nothing is saved until you press Import.",
        "A product with the same barcode, or the same name, is not added twice. Choose Skip it, or Update its price and details. Stock counts are kept unless you tick the box to replace them.",
        "Export products gives you a file of all your products.",
      ],
    },
    {
      id: "g-pack-sizes",
      category: "inventory",
      title: "Sell cartons and packs",
      subtitle: "Wholesale: pack sizes on a product",
      description: "Carton, case, pack size, units, stock, barcode.",
      steps: [
        "When you add a product, go to Pack sizes and enter a name (for example Carton) and how many units it holds (for example 24).",
        "For a product you already have, tap Edit in Products, then Add a pack size. You can also change or remove its pack sizes there. Tap Save when you finish.",
        "Leave the pack price empty to charge unit price × units for the customer's price list. Or type a fixed pack price, which is the same for every price list.",
        "A pack can have its own barcode. Scan it at the till and the whole pack is added.",
        "On Quick sale, tap the dashed pack card. Selling 3 cartons of 24 reduces stock by 72 single units.",
        "Stock is always counted in single units, so carton and single sales stay in step.",
      ],
    },
    {
      id: "g-labels",
      category: "inventory",
      title: "Print barcode labels",
      subtitle: "Wholesale: labels for products and cartons",
      description:
        "Barcode, label, sticker, price tag, label printer, A4 sheet, carton, scan.",
      steps: [
        "In Products, tick the products and tap Print labels.",
        "Choose how many of each. A carton has a line of its own, because it has its own price and barcode.",
        "If something has no code yet, tap Make internal codes for them.",
        "Choose the Label paper: an A4 sheet with 24 labels, or the size of your label printer. On an A4 sheet that was used before, fill in the First free label on the sheet.",
        "Tap Print. In the print window choose the same paper size, size 100% and no margins. Print one first and scan it.",
      ],
    },
    {
      id: "g-purchasing",
      category: "inventory",
      title: "Order stock from a supplier",
      subtitle: "Wholesale: suppliers and purchase orders",
      description: "Purchase order, supplier, receive stock, draft, ordered.",
      steps: [
        "Open Purchasing. Choose or type a supplier.",
        "Add each product with its quantity and cost, then tap Save as draft.",
        "When you have sent the order to the supplier, tap Mark ordered.",
        "When the goods arrive, tap Receive stock. The quantities are added to this device's stock.",
        "A received or cancelled order cannot be changed. If a count was wrong, correct it in Stock.",
      ],
    },

    /* ---------- selling ---------- */
    {
      id: "g-first-sale",
      category: "sales",
      popular: true,
      title: "How to record your first sale",
      subtitle: "Add items to the cart and complete a cash sale",
      description:
        "Quick sale screen, cart, cash payment, change due, receipt number.",
      steps: [
        "Add at least one product in Products (see “How to add products and prices”).",
        "Open Quick sale and tap a product to add it to the cart. Tap + or − to change the quantity. On a phone, tap the blue bar to open the cart.",
        "Check the total. Leave Payment method on Cash.",
        "Under Cash received, type what the customer gave you. The app shows the change. Leave it empty if the amount is exact.",
        "Tap Complete cash sale. The sale is saved on this device and gets a receipt number.",
        "Open Sales history to see it.",
      ],
    },
    {
      id: "g-payments",
      category: "sales",
      popular: true,
      title: "Take card, bank or split payments",
      subtitle:
        "EFTPOS, internet banking, M-PAiSA, Teremo, or two methods at once",
      description:
        "Payment method, split payment, two methods, EFTPOS, card, M-PAiSA, Teremo, post office, internet banking, reference, change.",
      steps: [
        "On Quick sale, choose the Payment method.",
        "For card, internet banking, M-PAiSA or Teremo you can type the payer's reference number.",
        "A short line above the button says what to check, for example that the EFTPOS machine says approved. For Teremo, check the transfer with the post office. The app cannot see the money itself.",
        "To take two methods for one sale, choose Split payment (two methods).",
        "Pick the first payment and type its amount. Pick what pays the rest: the app works out that amount and shows it as Left to pay.",
        "Example: the total is 48.00 and EFTPOS pays 20.00, so 28.00 is left for cash. Either payment can be the cash one.",
        "If part is cash, type the cash received to see the change.",
        "To choose which methods show, open Business setup, Your store, Payments you accept. Split payment shows only if you accept at least two.",
      ],
    },
    {
      id: "g-hold",
      category: "sales",
      title: "Put a sale on hold",
      subtitle: "Serve the next customer, then come back",
      description:
        "Hold sale, held sales, resume, park a sale, waiting customer.",
      steps: [
        "With items in the cart, tap Hold sale. The cart empties, and the next sale starts as Walk-in.",
        "To continue, finish or hold the sale in the cart, then tap Held sales and tap Resume.",
        "The items and the customer come back. If a price changed or a product was removed meanwhile, the app tells you.",
        "Discard deletes a held sale for good.",
        "Held sales are kept on this device, even if you close the app.",
      ],
    },
    {
      id: "g-discounts-receipts",
      category: "sales",
      title: "Give a discount and print a receipt",
      subtitle: "Retail and Wholesale: percent or fixed discounts",
      description:
        "Discount on a sale, receipt, print, copy, receipt printer, Bluetooth printer, 58 mm, 80 mm.",
      steps: [
        "Add products to the cart on Quick sale.",
        "Under Discount, choose Percent or Fixed amount and type the value. The new total is shown. A discount cannot be more than the sale total.",
        "Complete the sale. A receipt opens: use Print, Copy or Send / share, then Close.",
        "To see an old receipt, open Sales history and tap the sale.",
        "For a small receipt printer (58 mm or 80 mm), open Business setup, Receipt printer, connect it and print a test page. This does not work in iPhone and iPad browsers.",
        "The receipt shows how the customer paid. For card, bank, M-PAiSA and Teremo, check that the money arrived: the app cannot.",
      ],
    },
    {
      id: "g-send-receipt",
      category: "sales",
      title: "Send a receipt by WhatsApp, SMS or email",
      subtitle: "Uses your own phone or email app",
      description:
        "Send receipt, share, WhatsApp, SMS, email, Messenger, PDF, picture, delivery queue.",
      steps: [
        "After a sale, tap Send the last receipt. For an older sale, open Sales history, tap Details, then Send receipt.",
        "Choose SMS, WhatsApp or Email and check the number or address. If you chose a saved customer, their details are filled in.",
        "Tap Send now. Your own app opens with the receipt filled in, and you press send there.",
        "On a phone you can also share the receipt as a picture or PDF.",
        "Add to queue saves it for later. The queue is in Sales history, under Delivery queue.",
        "The app cannot see whether the message was delivered. Only send a receipt to a customer who asked for it.",
      ],
    },
    {
      id: "g-refunds",
      category: "sales",
      popular: true,
      title: "Refund, cancel or correct a sale",
      subtitle: "Retail and Wholesale: fix a mistake or take goods back",
      description:
        "Refund, return, credit note, cancel sale, wrong sale, mistake, correct a sale.",
      steps: [
        "A sale is never deleted. A refund is saved next to it as a credit note.",
        "Open Sales history, tap the sale, then tap Refund.",
        "Type how many of each item come back, choose how the money is returned, and say if the goods go back into stock. Tap Record refund.",
        "To undo a whole sale, tap Details on the sale, then Cancel this sale.",
        "If you made a mistake, tap Details, then Correct this sale. It refunds the sale and puts the items back in the cart, so you can fix them and sell again.",
        "Give the money back yourself. The app only records it.",
      ],
    },
    {
      id: "g-register",
      category: "sales",
      title: "Open and close the cash register",
      subtitle: "Retail and Wholesale: check the Cash Box each day",
      description:
        "Cash Box, cash register, cash drawer, float, shift, count cash, short, over, end of day.",
      steps: [
        "At the start, open Cash Box, count the cash in it and enter it as the opening float. Tap Open Cash Box.",
        "Sell as normal. Only the cash part of a split payment is counted.",
        "At the end, count the cash and type it in. The app shows if you are short or over. Not in the Cash Box lists your EFTPOS, bank, M-PAiSA and Teremo totals, to check separately.",
        "Add a note if something is different, then tap Close Cash Box.",
        "Past shifts lists earlier days. The figures are for this device only. You can still sell when the Cash Box is closed.",
      ],
    },
    {
      id: "g-customers-reports",
      category: "sales",
      popular: true,
      title: "Customers and walk-ins",
      subtitle:
        "Retail and Wholesale: save a customer and find them at the till",
      description:
        "Customers tab, walk-in, new customer, search by name or phone, purchase history.",
      steps: [
        "Walk-in means a customer with no name. Leave the Customer box empty and sell as normal.",
        "To add someone during a sale, tap the Customer box, then + New customer. Enter a name and, if you like, a phone number, then tap Save and choose.",
        "To find someone, type part of their name or phone number in the Customer box and tap the match.",
        "Open Customers to add an email, address, group or note. Tap Purchases to see what a person bought.",
        "Customers are saved on this device only, and a sale carries just an anonymous ID. The exception is a trade customer you invoice: with a cloud account, their name and credit details are copied to it. Your backup file includes all customers.",
        "Ask before you save someone's details.",
      ],
    },
    {
      id: "g-reports",
      category: "sales",
      title: "See your sales reports",
      subtitle: "Retail and Wholesale: by day, product, category or staff",
      description:
        "Reports, sales by day, category, top products, profit, stock value, whole business, export, CSV.",
      steps: [
        "Open Reports. The top shows your sales, best products and stock value.",
        "Report by period: choose today, this week, this month or your own dates. You can filter by category, payment method, staff or business type.",
        "Profit is an estimate. It needs a cost price on your products.",
        "Use Print or Export CSV to keep a copy.",
        "These reports use only the sales saved on this device.",
        "Whole business adds up every till and cashier. It needs the internet and a signed-in cloud account, and leaves out sales that have not synced yet.",
      ],
    },
    {
      id: "g-price-lists",
      category: "sales",
      popular: true,
      title: "Give trade customers special prices",
      subtitle: "Wholesale: price lists",
      description:
        "Price list, trade price, trade customer, wholesale price, percent off, discount, increase, markup, raise prices, restore normal price, base price, credit limit, payment terms.",
      steps: [
        "A price list holds different prices for some customers. Base price is the normal price on the product.",
        "Open Price lists, type a name such as Trade and tap Add price list. Its prices open straight away. Later, tap Set prices.",
        "Choose Discount or Increase, type a percent or an amount, and tap Fill all. For example, 10% off turns 90.00 into 81.00, and an increase of 2.00 turns it into 92.00. To fill only some products, search first.",
        "Change any price by hand, then tap Save prices. Nothing is saved before that. An empty box means the normal price.",
        "To undo a special price, tap the round arrow beside the product, or Back to normal prices for all of them, then Save prices. The product then follows its normal price again.",
        "You can also change one product's special prices in Products, Edit.",
        "In Customers, set the customer type to Trade customer and choose their price list. Choosing that customer at the till uses their prices.",
        "You can also pick a price list yourself at the till. The box shows only when you have a list.",
        "If you change a normal price later, the special price stays the same, so check both. The lists are saved on this device only.",
      ],
    },
    {
      id: "g-invoices",
      category: "sales",
      title: "Create an invoice and sell on account",
      subtitle: "Wholesale: tax invoices, credit, and payments received",
      description:
        "Tax invoice, on account, credit, credit limit, balance, payment received, statement, delivery note, VAT 12.5%, tax.",
      steps: [
        "Every Wholesale sale is a tax invoice. The VAT rate starts at 0%. If your prices already include VAT, leave it. If not, type your rate, for example 12.5%, in Business setup, TAX, and it is added to each invoice. Set it on every till. No VAT is added to products marked VAT exempt.",
        "To sell on credit, choose a trade customer, then set Payment method to On account (invoice). The amount is added to what they owe.",
        "If the invoice would take the customer over their credit limit you are warned and can still continue. The check can be out of date, because it uses what this device knows.",
        "The invoice opens when you finish. Print or copy it, or tap Delivery note for a list of goods without prices. You can open any invoice again from Accounts.",
        "When a customer pays, open Accounts and tap Save payment. It reduces their balance. Tap Statement to see everything they bought and paid.",
        "Payments are not matched to individual invoices when you record them. The statement counts them against the oldest invoices first.",
        "With a cloud account, invoices, payments and the trade customers on them are copied to it.",
        "Invoices are an aid, not tax advice. Try this with made-up customers before you rely on it.",
      ],
    },
    {
      id: "g-quotes",
      category: "sales",
      title: "Make a quote",
      subtitle: "Wholesale: offer a price, then turn it into an invoice",
      description:
        "Quote, quotation, offer, estimate, valid until, make invoice.",
      steps: [
        "Open Quotes. Choose a trade customer, or type a name.",
        "Add each product with its quantity and price. Set how many days the quote is valid, then tap Save quote.",
        "When the customer agrees, tap Make invoice. The goods go into the till at the quoted prices.",
        "Check the sale and complete it as normal. A quote can become only one invoice.",
      ],
    },
    {
      id: "g-digital-pay",
      category: "sales",
      title: "Check that a payment has arrived",
      subtitle: "Finishing a sale is not proof of payment",
      description:
        "Mobile money, M-PAiSA, Teremo, bank transfer, EFTPOS and card.",
      steps: [
        "EFTPOS, internet banking, M-PAiSA and Teremo sales finish as quickly as cash. But the app is not connected to your bank, and cannot see whether the money arrived.",
        "Before handing over the goods, look at your EFTPOS machine, your bank or M-PAiSA app, or ask the post office for a Teremo transfer.",
        "At the end of the day, compare the totals under Not in the Cash Box on the Cash Box screen with your machine, bank and post office.",
      ],
    },

    /* ---------- offline ---------- */
    {
      id: "g-offline",
      category: "offline",
      popular: true,
      title: "How to work without internet",
      subtitle: "Keep selling when the connection drops",
      description: "Offline mode, local saving, pending sales.",
      steps: [
        "Open Mwakete POS once while online so the app is saved on your device.",
        "If the internet drops, the top bar shows Offline mode. Keep selling as normal.",
        "Every sale is saved on this device and marked pending. An unfinished cart is kept too, even if the battery dies.",
        "Do not clear browser data or uninstall the app while sales are pending. Sales that have not synced would be lost.",
        "When the internet returns, sync starts by itself if you have a cloud account.",
      ],
    },
    {
      id: "g-sync",
      category: "offline",
      popular: true,
      title: "How to synchronise offline sales",
      subtitle: "What “waiting to sync” and “Sync needs attention” mean",
      description:
        "Sync now, set up now, pending, waiting to sync, needs attention, refused, what to do if sync fails.",
      steps: [
        "Sync copies your sales to your cloud account. If you have no cloud account, sales stay safely on this device but nowhere else.",
        "If you see “Your sales are saved on this device only”, tap Set Up Now to create a cloud account.",
        "If the button says Send Email, your email is not verified yet. Tap it, open the link we send you, and come back: syncing starts by itself.",
        "Tap Sync now to send waiting sales. A sale becomes Synced only after the server confirms it.",
        "If sync fails, nothing is lost. The sales stay pending and the app tries again by itself.",
        "If it says Teremo sales are waiting, the business owner must publish the newest cloud rules in Firebase first. The sales are safe on the device and go through by themselves after that.",
        "Still stuck? In Business setup, open Diagnostics for support and tap Email support or Messenger.",
        "If a record was refused, the reason is shown on it. Business setup, Sync history lists the last runs.",
      ],
    },

    /* ---------- cloud, backup, Mwakete ---------- */
    {
      id: "g-cloud",
      category: "google",
      popular: true,
      title: "Back up your sales with a cloud account",
      subtitle: "Free: create an account and verify your email",
      description:
        "Cloud account, create account, sign in, verify email, forgot password, set up now, backup.",
      steps: [
        "Go online, open Business setup and tap Cloud account. Or tap Set Up Now in the sync message.",
        "Type your email and a new password of at least 8 characters. Do not use your email's own password. Tap Create account.",
        "Open the link sent to your email, then come back to the POS. If it still asks, tap I have verified. Nothing syncs until your email is verified.",
        "No email? Look in spam or junk, then tap Send Email in the sync message at the top, or Send the email again. Only the newest email works. If the page says the link was already used, tap I have verified: it may have worked.",
        "Your sales, refunds, payments, shifts, stock changes and products are now copied to your private account whenever you are online.",
        "Regular customers, price list names, cost prices and pictures are not included. Trade customers you invoice are, without their phone or email. Download a backup file for the rest.",
        "Signing in to another account? Your products stay on the till. Under Cloud account you choose: Add them to this account, or Remove them from this till. To undo a wrong sign-in, sign out and sign in to the first account. Sales that were not sent yet go to the account you are signed in to.",
        "Forgot the password? Type your email and tap Forgot password.",
      ],
    },
    {
      id: "g-backup",
      category: "google",
      title: "Download and restore a backup file",
      subtitle: "Protect customers, price lists and settings",
      description:
        "Backup file, restore, lost phone, new phone, new computer, move to another device.",
      steps: [
        "Your customer list, price lists and settings live only on this device. If it is lost or broken, a backup file is the only full copy.",
        "In Business setup, open Backup and tap Download a backup file. Do this often, for example every week.",
        "Keep the file somewhere safe that is not this device. It is not encrypted, so keep it private.",
        "To restore, tap Restore from a backup file, choose the file and check the preview.",
        "Restoring puts records back and deletes nothing. Sales already on the device are kept.",
      ],
    },
    {
      id: "g-erase",
      category: "google",
      title: "Erase a till",
      subtitle: "Before you sell a device or start again",
      description:
        "Erase this till, delete everything, reset, start again, sell or give away a phone or tablet.",
      steps: [
        "Only the owner can do this. With a cloud account, sign in as the owner first and tap Sync now.",
        "In Business setup, open Erase this till and tap Download a backup file. Keep the file somewhere that is not this device.",
        "Type ERASE and tap Erase this till. Products, sales, customers, purchases and settings on this device are gone, and the till can be set up again.",
        "Your cloud account and your store on mwakete.com keep what they have. On mwakete.com, remove the old till under POS & Integrations.",
        "To get the records back, restore the backup file.",
      ],
    },
    {
      id: "g-staff",
      category: "google",
      title: "Add staff and choose what they can do",
      subtitle: "Cashier, manager, inventory or auditor",
      description:
        "Staff, cashier, manager, inventory, auditor, role, business code, staff code, join, remove access.",
      steps: [
        "You need a cloud account first. Each staff member creates their own account on their device and verifies their email.",
        "They tap Copy next to Your staff code in Business setup, Cloud account, and send it to you. The app makes this long code: it is not a name, an email or a code you choose.",
        "In your Cloud account section, enter their staff code and name, choose a role and tap Add staff member. Send them your business code.",
        "They type your business code and tap Join business.",
        "Cashier: sells and refunds, records stock, and sees only their own sales. Manager: also manages products, orders and shop settings. Inventory staff: products, stock and orders, no selling. Auditor: reads what is on the device, changes nothing. Only you, the owner, can remove a product for good and see the whole-business report.",
        "When someone leaves, tap Remove access next to their name.",
      ],
    },
    {
      id: "g-marketplace",
      category: "google",
      title: "Link the POS to your Mwakete store",
      subtitle: "Optional: share stock, name and logo with mwakete.com",
      description:
        "Mwakete Marketplace, link a till, code, share stock, online orders, buyer phone, online store, import catalogue, publish products.",
      steps: [
        "This is optional. The POS works fully without a Mwakete store.",
        "On mwakete.com, open POS & Integrations and press Add a till. You get a code that works once.",
        "In the POS, open Business setup, then Mwakete store. Under Keep in step with mwakete.com, type the code and a name for this till, then tap Link this till.",
        "Check your online stock first. With Share stock on, products with the same barcode take the online count. If this till had another number, Business setup, Mwakete store lists the products: count them on the shelf if a number looks wrong.",
        "After that, a sale here lowers your online stock, and online orders lower the stock here, while the POS is open and online. Link each till: one that does not share stock says so on Quick sale, also when it was removed or paused on mwakete.com, or switched off by Mwakete for your store.",
        "A till that is connected to mwakete.com shows two icons beside Your business, your control, on every screen: a bag for online orders and a speech bubble for messages. The red number says how many orders are open, or how many chats have something unread. It is looked up about once a minute, while online.",
        "Tap the bag to see what to prepare: the items, pick-up or delivery, paid or not, and the buyer's first name. Tap Show phone to call them. Names and phones are off at first: the owner switches on Show online orders on this till at mwakete.com, POS & Integrations. It works for tills linked with a code. Complete or cancel the order on mwakete.com. The list needs internet.",
        "Tap the speech bubble to open Messages on mwakete.com, where you read and answer. No chat is shown on the till.",
        "If names or logos differ when you link, the ones on mwakete.com are used.",
        "To copy products in or out, use Connect to Mwakete in the same section. Sign in to your cloud account first, with the same email as your store. The first time, Mwakete may email you a code to link your account: type it in the box. If no code comes, the steps are under that box. If it cannot connect, the reason is shown in red under the button. You can then import your online catalogue or publish your products. Archiving is separate: archived on mwakete.com, shoppers no longer see a product but the till can still sell it; archived here, shoppers can still order it. When you archive or remove a product here and the store is connected, the till asks whether to stop selling it on mwakete.com too. To bring it back there, open Products on mwakete.com and tap Unarchive. The buttons for importing, publishing and syncing are also under the last product on the Products page. They are there only while that work does not happen by itself: tick the boxes under Automatic syncing and they go, untick them and they come back.",
        "New products sync by themselves too, while the POS is open and online. Products you add on mwakete.com appear on the till. When you are connected, products you add on the till go to your online store, if they have a price and a category. You can switch each off under Automatic syncing.",
        "If a name or price differs, the one on mwakete.com is kept. A product you remove on the till does not come back by itself; it stays online until you remove it there.",
        "Customers and staff are never shared. Tap Unlink to stop. If a till is lost, remove it on mwakete.com.",
      ],
    },
    {
      id: "g-google",
      category: "google",
      title: "Google Sheets connection (older way)",
      subtitle: "Most shops should use a cloud account instead",
      description:
        "Google Sheets, Apps Script, Web App URL; current status and safety.",
      steps: [
        "Status today: automatic Google Sheets sign-in and setup is NOT available yet. For backup and sync, use a cloud account.",
        "Never type your Google password into Mwakete POS or share it with staff.",
        "If your owner or Mwakete support gave you an Apps Script Web App URL, paste it in Business setup, Advanced: Google connection. It must start with https://script.google.com. Do not paste mwakete.com's own address: the app refuses it.",
        "Do not use a Web App URL from someone you do not trust.",
      ],
    },
    {
      id: "g-ledger",
      category: "google",
      title: "Credit ledger in Google Sheets (advanced)",
      subtitle: "Only for owners who already use the older Google connection",
      description:
        "Apps Script, LEDGER_ENABLED, script properties, ledger not production-ready, balances.",
      steps: [
        "WARNING: the Google Sheets ledger is NOT production-ready. It has no verified sign-in, so do not use it with real customer or payment data. With a cloud account you do not need it.",
        "Deploy the latest Code.gs in your own Apps Script project and save its Web App URL in Business setup.",
        "In Apps Script open Project Settings, then Script properties, and add LEDGER_ENABLED with the value true. Until you do, invoices and payments are rejected with Ledger not enabled.",
        "Optional: add TAX_RATE (for example 12.5) so your ledger refuses invoices at any other rate.",
        "Press Sync now. Your Sheet gets Invoices, Payments and Customers tabs. Balances are worked out by the Sheet's script, not by this app.",
        "Each trade customer's credit limit is copied into the Customers tab the first time. After that, edit the limit in that tab.",
        "If records are rejected, fix the cause, then press Retry rejected records in Accounts.",
      ],
    },

    /* ---------- security ---------- */
    {
      id: "g-pin",
      category: "security",
      title: "Lock the till and approve big discounts",
      subtitle: "Screen-lock PIN, manager approval and activity log",
      description:
        "PIN, lock screen, idle, forgot PIN, manager approval, discount limit, refund limit, activity log.",
      steps: [
        "In Business setup, go to This device and screen lock.",
        "Set a Lock PIN of 4 to 8 digits and how long to wait before locking, then tap Save lock settings. Tap Lock now to lock at once.",
        "Forgot the PIN? On the lock screen, open Forgot the PIN? and enter your cloud account password. This works only if the device is signed in and online, so create a cloud account before you set a PIN.",
        "Manager approval asks for a manager's PIN when a discount or refund is above your limit. Set the limits and the PIN, then tap Save approval settings.",
        "In Business setup, open Activity log to see what was done on this device and when. You can search it and export it.",
      ],
    },
    {
      id: "g-security",
      category: "security",
      title: "Keep your business data safe",
      subtitle: "Device and account safety basics",
      description: "Device lock, shared devices, links, secrets.",
      steps: [
        "Use a screen lock on every device that runs the POS.",
        "Sales and products are stored in the browser on that device. Anyone who can open the browser profile may see them.",
        "Give each staff member their own account. Do not share yours.",
        "Create a cloud account and download a backup file regularly, so a lost device does not mean lost records.",
        "Only open links you trust. The app tells you before you leave it.",
        "Never share passwords, tokens or keys in business notes. Notes are not encrypted.",
        "Report anything suspicious to the business owner.",
      ],
    },
    {
      id: "g-privacy",
      category: "security",
      title: "Privacy: what the POS keeps",
      subtitle: "Your records, your customers and where they are stored",
      description:
        "What Mwakete POS stores, where, who can see it and how long it is kept.",
      steps: [
        "Mwakete POS is a free till run by MainKT Enterprise. It is separate from the Mwakete marketplace and does not read your shopper account or messages there.",
        "On this device: your products, sales, payments, refunds, customers, stock and shifts are saved in the browser first, so the POS works offline. This copy is not encrypted. Use a screen lock, and sign out and clear site data on a phone you lose or sell.",
        "In the cloud (only if the owner creates a cloud account): the owner signs in with an email and password handled by Google Firebase. We never see the password. Records are stored in Google Firestore under your business. Only the owner and the staff the owner added can read them, by role. This includes a copy of each device's activity log: what was done, when, on which device and by which account.",
        "Customers: you choose which details to record (name, optional phone, email, address and note; for wholesale also credit terms and TAX number). They stay on the device, with one exception: when you invoice a trade customer and have a cloud account, their name, credit limit, terms and VAT number are copied to it, and your staff's devices can receive them. Ask a customer before you record their details.",
        "Optional link to your Mwakete store: if you link the POS in Business setup, your store name and logo are kept the same in both places (the one changed last is used). If you also turn on Share stock, the product details of your online store are copied here and changes to stock counts go both ways. Your sales, customers and staff are not shared, unless you set up Send in-store sales, which sends sales without customer details. The link stays on this device and is never put in a backup. Unlink at any time.",
        "Online orders on a till: only if the owner switches it on for that till on mwakete.com. Anyone who uses the till then sees the first name and phone number of buyers with an open order. They are shown only while the list is open and are not saved on the device. Use a screen lock, and use the number only for that order.",
        "Cost prices stay on the device. Product pictures stay there too, unless you publish your products to your Mwakete store, which shows them online. Receipts are never sent by the app. It opens your own phone, email or WhatsApp app with the receipt filled in.",
        "How long: sales, payments and refunds are permanent and cannot be deleted. Customer records are kept too. The owner can edit a customer record, for example to remove a name or phone number, but not delete it. To ask for help, email admin@mwakete.com from your POS sign-in email.",
        "MainKT Enterprise can see the records needed to run the POS and to help when something goes wrong. We do not sell your information or share it for advertising.",
        "The full wording is in the Privacy Policy at mwakete.com/privacy.html, under Mwakete POS.",
      ],
    },
    {
      id: "g-terms",
      category: "security",
      title: "Using Mwakete POS: the rules",
      subtitle: "What is free, what you are responsible for",
      description: "Plain-language terms for shops and staff using the POS.",
      steps: [
        "Free: the till is free for Mwakete sellers. No card, no subscription, no setup fee. A sale in the POS is not a sale on the Mwakete marketplace, and Mwakete takes no commission on it.",
        "Your records are yours. You are responsible for entering them correctly, for the customer details you record, and for following the law that applies to your business.",
        "Records are permanent. Sales, payments and refunds cannot be deleted. Fix a mistake with a refund or credit note.",
        "Payments are recorded, not checked. Card, mobile-money and bank payments are only a record. Confirm in your bank or mobile-money app that you were paid.",
        "Check your totals. Prices, discounts and VAT are worked out on the device. Two tills can sell the same last item: each counts its own stock unless both share stock with your Mwakete store, and even then while one is offline.",
        "Staff: the owner chooses who has access and which role (cashier, manager, inventory or auditor), and removes access when someone leaves.",
        "Keep your own backups and keep backup files private. They are not encrypted.",
        "Receipts, invoices and reports are aids, not tax or accounting advice.",
        "The POS is still being tested and is provided as it is. It may have errors or be unavailable. Do not rely on it as your only copy of anything important.",
        "The full wording is in the Terms of Service at mwakete.com/terms.html, under Mwakete POS.",
      ],
    },
  ].map((g) =>
    Object.assign({ source: "official", status: "published", version: 1 }, g),
  );

  // Only URLs that are verified. Add Marketplace / Support links here once the real addresses are confirmed.
  const OFFICIAL_LINKS = [
    {
      id: "l-marketplace",
      title: "Mwakete Marketplace",
      url: "https://mwakete.com",
      note: "Your online store on Mwakete.com",
    },
    {
      id: "l-drive",
      title: "Google Drive",
      url: "https://drive.google.com/",
      note: "Where your business files live",
    },
    {
      id: "l-sheets",
      title: "Google Sheets",
      url: "https://docs.google.com/spreadsheets/",
      note: "Open your business spreadsheet",
    },
    {
      id: "l-script",
      title: "Google Apps Script",
      url: "https://script.google.com/",
      note: "Manage your business backend",
    },
  ].map((l) => Object.assign({ source: "official" }, l));

  const LIMITS = {
    title: 80,
    note: 500,
    url: 2000,
    resources: 100,
    recent: 8,
    report: 1000,
    reports: 50,
  };
  // Set to a verified Mwakete support address to enable the "Email" button. Empty = button hidden.
  const SUPPORT_EMAIL = "admin@mwakete.com";
  // Official support channels, supplied by the Mwakete owner. Phone is shown exactly as given (no country code assumed).
  const SUPPORT_CONTACTS = {
    email: SUPPORT_EMAIL,
    messenger: "https://m.me/moote.nakau",
    phone: "+68673008629",
    phoneDisplay: "+686 73008629",
  };
  const REPORT_CATEGORIES = [
    { id: "guide", title: "A guide is wrong or unclear" },
    { id: "app", title: "Something in the app is not working" },
    { id: "sync", title: "Sync problem" },
    { id: "other", title: "Something else" },
  ];
  const KEYS = {
    reports: "helpReports",
    resources: "helpResources",
    bookmarks: "helpBookmarks",
    recent: "helpRecent",
  };

  const esc = (s) =>
    String(s ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );

  /* ---------- URL safety ---------- */
  function normalizeUrl(raw) {
    const text = String(raw ?? "").trim();
    if (!text) return { ok: false, error: "Enter a web address." };
    if (text.length > LIMITS.url)
      return { ok: false, error: "That web address is too long." };
    let u;
    try {
      u = new URL(text);
    } catch {
      return { ok: false, error: "That is not a valid web address." };
    }
    if (u.protocol !== "https:")
      return { ok: false, error: "Only secure https:// links are allowed." };
    if (u.username || u.password)
      return {
        ok: false,
        error: "Links with a username or password are not allowed.",
      };
    const host = u.hostname.toLowerCase();
    const isIp =
      /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
      host.includes(":") ||
      host.startsWith("[");
    if (
      host === "localhost" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      isIp ||
      !host.includes(".")
    )
      return { ok: false, error: "Use a public website address." };
    return { ok: true, url: u.href, host };
  }

  /* ---------- search ---------- */
  function searchGuides(guides, query, category) {
    const terms = String(query ?? "")
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    return guides.filter((g) => {
      if (g.status && g.status !== "published") return false;
      if (category && g.category !== category) return false;
      const hay = (
        g.title +
        " " +
        g.subtitle +
        " " +
        g.description
      ).toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }

  /* ---------- business resources (local) ---------- */
  function validateResource(input) {
    const kind = input?.kind === "note" ? "note" : "link";
    const title = String(input?.title ?? "").trim();
    if (!title) return { ok: false, error: "Enter a title." };
    if (title.length > LIMITS.title)
      return { ok: false, error: "Title is too long." };
    const note = String(input?.note ?? "").trim();
    if (note.length > LIMITS.note)
      return {
        ok: false,
        error: "Note is too long (max " + LIMITS.note + " characters).",
      };
    if (kind === "note") {
      if (!note) return { ok: false, error: "Write the note text." };
      return { ok: true, value: { kind, title, note } };
    }
    const u = normalizeUrl(input?.url);
    if (!u.ok) return u;
    return { ok: true, value: { kind, title, url: u.url, note } };
  }

  async function readList(store, key) {
    const row = await store.get("settings", key);
    return Array.isArray(row?.value) ? row.value : [];
  }
  const writeList = (store, key, list) =>
    store.put("settings", { key, value: list });

  async function listResources(store) {
    return readList(store, KEYS.resources);
  }
  async function addResource(store, input, id, now = Date.now()) {
    const v = validateResource(input);
    if (!v.ok) return v;
    const list = await readList(store, KEYS.resources);
    if (list.length >= LIMITS.resources)
      return {
        ok: false,
        error:
          "You have reached the limit of " + LIMITS.resources + " saved items.",
      };
    const item = Object.assign(
      { id, source: "business", createdAt: now },
      v.value,
    );
    list.push(item);
    await writeList(store, KEYS.resources, list);
    return { ok: true, item };
  }
  async function removeResource(store, id) {
    const list = await readList(store, KEYS.resources);
    const next = list.filter((r) => r.id !== id);
    await writeList(store, KEYS.resources, next);
    return next.length !== list.length;
  }

  /* ---------- bookmarks and recently viewed ---------- */
  async function toggleBookmark(store, guideId) {
    const list = await readList(store, KEYS.bookmarks);
    const has = list.includes(guideId);
    const next = has ? list.filter((x) => x !== guideId) : [...list, guideId];
    await writeList(store, KEYS.bookmarks, next);
    return !has;
  }
  const listBookmarks = (store) => readList(store, KEYS.bookmarks);
  async function recordView(store, guideId) {
    const list = await readList(store, KEYS.recent);
    const next = [guideId, ...list.filter((x) => x !== guideId)].slice(
      0,
      LIMITS.recent,
    );
    await writeList(store, KEYS.recent, next);
    return next;
  }
  const listRecent = (store) => readList(store, KEYS.recent);

  /* ---------- problem reports (saved locally; NEVER marked as sent) ---------- */
  function validateReport(input) {
    const category = REPORT_CATEGORIES.find((c) => c.id === input?.category);
    if (!category)
      return { ok: false, error: "Choose what the problem is about." };
    const message = String(input?.message ?? "").trim();
    if (message.length < 5)
      return {
        ok: false,
        error: "Describe the problem (at least a few words).",
      };
    if (message.length > LIMITS.report)
      return {
        ok: false,
        error:
          "Description is too long (max " + LIMITS.report + " characters).",
      };
    const known = OFFICIAL_GUIDES.some((g) => g.id === input?.guideId);
    return {
      ok: true,
      value: {
        category: category.id,
        message,
        guideId: known ? input.guideId : "",
      },
    };
  }
  async function addReport(store, input, id, now = Date.now()) {
    const v = validateReport(input);
    if (!v.ok) return v;
    const list = await readList(store, KEYS.reports);
    if (list.length >= LIMITS.reports)
      return {
        ok: false,
        error: "Too many saved reports. Remove old ones first.",
      };
    const item = Object.assign(
      { id, createdAt: now, status: "saved" },
      v.value,
    );
    list.push(item);
    await writeList(store, KEYS.reports, list);
    return { ok: true, item };
  }
  const listReports = (store) => readList(store, KEYS.reports);
  async function removeReport(store, id) {
    const list = await readList(store, KEYS.reports);
    const next = list.filter((r) => r.id !== id);
    await writeList(store, KEYS.reports, next);
    return next.length !== list.length;
  }
  // Plain text for copy / email. Diagnostics are opt-in and contain no sales, product or customer data.
  function buildReportText(report, diagnostics) {
    const cat = REPORT_CATEGORIES.find((c) => c.id === report.category);
    const guide = OFFICIAL_GUIDES.find((g) => g.id === report.guideId);
    const lines = [
      "Mwakete POS problem report",
      "Topic: " + (cat ? cat.title : report.category),
    ];
    if (guide) lines.push("Guide: " + guide.title);
    lines.push(
      "Date: " + new Date(report.createdAt).toISOString(),
      "",
      report.message,
    );
    if (diagnostics && typeof diagnostics === "object") {
      lines.push("", "Diagnostics (shared by choice):");
      for (const k of ["appVersion", "online", "userAgent"])
        if (k in diagnostics)
          lines.push("- " + k + ": " + String(diagnostics[k]).slice(0, 300));
    }
    return lines.join("\n");
  }
  function mailtoUrl(email, report, diagnostics) {
    if (!/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(String(email ?? "")))
      return "";
    const subject = "Mwakete POS problem report";
    return (
      "mailto:" +
      email +
      "?subject=" +
      encodeURIComponent(subject) +
      "&body=" +
      encodeURIComponent(buildReportText(report, diagnostics))
    );
  }

  /* ---------- HTML builders (all dynamic text escaped) ---------- */
  function supportContacts() {
    const c = SUPPORT_CONTACTS,
      rows = [];
    if (/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(c.email))
      rows.push(
        `<div class="resource-row"><div><strong><a class="contact-link" href="mailto:${esc(c.email)}">Email: ${esc(c.email)}</a></strong><small>Choose your email app, Gmail, or copy the address</small></div></div>`,
      );
    if (normalizeUrl(c.messenger).ok)
      rows.push(
        `<div class="resource-row"><div><strong>${externalLink({ title: "Messenger chat", url: c.messenger })}</strong><small>Opens Messenger</small></div></div>`,
      );
    if (/^\+[0-9]{8,15}$/.test(c.phone))
      rows.push(
        `<div class="resource-row"><div><strong><a class="contact-link" href="tel:${esc(c.phone)}">Phone: ${esc(c.phoneDisplay)}</a></strong><small>Opens your phone app</small></div></div>`,
      );
    return rows.join("");
  }
  function reportRow(r, canEmail) {
    const cat = REPORT_CATEGORIES.find((c) => c.id === r.category);
    const guide = OFFICIAL_GUIDES.find((g) => g.id === r.guideId);
    const when = new Date(r.createdAt).toLocaleString();
    return `<div class="resource-row"><div><strong>${esc(cat ? cat.title : "Report")}</strong><small>${esc(when)}${guide ? " · " + esc(guide.title) : ""} · <b>Not sent</b> — saved on this device only</small><p class="note-text">${esc(r.message)}</p></div><div class="row-actions"><button class="text-button" data-copy-report="${esc(r.id)}">Copy</button>${canEmail ? `<button class="text-button" data-email-report="${esc(r.id)}">Email</button>` : ""}<button class="text-button" data-remove-report="${esc(r.id)}">Remove</button></div></div>`;
  }
  function externalLink(item) {
    const u = normalizeUrl(item.url);
    if (!u.ok)
      return `<span class="muted">${esc(item.title)} (invalid link hidden)</span>`;
    return `<a class="ext-link" href="${esc(u.url)}" target="_blank" rel="noopener noreferrer" data-ext="${esc(u.host)}">${esc(item.title)} <span aria-hidden="true">↗</span></a>`;
  }
  function guideCard(g, bookmarked) {
    return `<article class="guide-card"><button class="guide-open" data-guide="${esc(g.id)}"><strong>${esc(g.title)}</strong><small>${esc(g.subtitle)}</small></button><button class="bookmark${bookmarked ? " on" : ""}" data-bookmark="${esc(g.id)}" aria-pressed="${bookmarked}" aria-label="${bookmarked ? "Remove bookmark" : "Bookmark"}: ${esc(g.title)}">${bookmarked ? "★" : "☆"}</button></article>`;
  }
  function guideDetail(g, bookmarked) {
    const steps = g.steps.map((s) => `<li>${esc(s)}</li>`).join("");
    return `<div class="guide-detail"><button class="text-button" data-guide-back>← All guides</button><p class="eyebrow">${esc((CATEGORIES.find((c) => c.id === g.category) || {}).title || "")}</p><h3>${esc(g.title)}</h3><p class="muted">${esc(g.subtitle)}</p><ol class="steps">${steps}</ol><button class="button secondary" data-bookmark="${esc(g.id)}" aria-pressed="${bookmarked}">${bookmarked ? "★ Bookmarked" : "☆ Bookmark this guide"}</button> <button class="text-button" data-report-guide="${esc(g.id)}">Report a problem with this guide</button></div>`;
  }
  function resourceRow(r) {
    const body =
      r.kind === "note"
        ? `<strong>${esc(r.title)}</strong><p class="note-text">${esc(r.note)}</p>`
        : `<strong>${externalLink(r)}</strong>${r.note ? `<small>${esc(r.note)}</small>` : ""}`;
    return `<div class="resource-row"><div>${body}</div><button class="text-button" data-remove-resource="${esc(r.id)}">Remove</button></div>`;
  }

  return {
    CATEGORIES,
    OFFICIAL_GUIDES,
    OFFICIAL_LINKS,
    LIMITS,
    KEYS,
    esc,
    normalizeUrl,
    searchGuides,
    validateResource,
    listResources,
    addResource,
    removeResource,
    toggleBookmark,
    listBookmarks,
    recordView,
    listRecent,
    externalLink,
    guideCard,
    guideDetail,
    resourceRow,
    SUPPORT_EMAIL,
    SUPPORT_CONTACTS,
    supportContacts,
    REPORT_CATEGORIES,
    validateReport,
    addReport,
    listReports,
    removeReport,
    buildReportText,
    mailtoUrl,
    reportRow,
  };
})();
if (typeof module !== "undefined") module.exports = GuidesCore;
