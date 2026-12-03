# Tax review brief for an accountant

**Purpose:** Mwakete POS adds tax to Wholesale invoices. The developer is **not** a tax adviser and has **not** checked this against Kiribati law. This page states exactly what the software does, with worked examples, and lists the questions a qualified accountant should answer before the Wholesale invoices are used for real business.

**Status:** the credit ledger that stores invoices is **not production-ready** (see `SECURITY.md`). Do not use it with real customer data until that is resolved, regardless of the answers below.

## What the software does today

1. **Where tax applies:** Wholesale invoices only. Counter and Retail sales never carry tax.
2. **Rate:** one rate for the whole business, default **12.5%**, changeable in Business setup (0 to 100, at most 2 decimals). The rate is copied onto each invoice when it is created, so changing it later never alters old invoices.
3. **Prices are entered before tax.** Tax is added on top. Prices are not tax-inclusive.
4. **Exempt goods:** each product has a "Tax exempt" switch. Every product is taxed unless it is switched on. The software has **no list of which goods are exempt or zero-rated**; the owner decides.
5. **Discount:** a discount reduces the sale before tax. It is shared across the taxable and exempt parts in proportion to their value (so an invoice that is half exempt gets half of the discount taken off the taxable part).
6. **Rounding:** tax is calculated **once per invoice** on the total taxable amount (after the discount), in whole cents, **rounding halves up**. It is not rounded line by line.
7. **Total** = items − discount + tax.
8. **Invoice shows:** seller name and tax number (if entered), "TAX INVOICE" and number (`INV-<device code>-<number>`), date, customer name and tax number (if entered), each line, subtotal, discount, tax rate and amount, total, and whether it was paid or on account.
9. **Invoice numbers** are sequential per device. Two devices have different codes. A number can be skipped if a sale could not be saved.
10. **Reports** exclude tax (they subtract it from the gross invoice total).
11. **Not supported:** credit notes, refunds, voiding or editing an invoice, tax on supplier purchases (input tax), tax-inclusive pricing, more than one rate, withholding, statements.

## Worked examples (produced by running the real code, rate 12.5%)

### 1. Simple: two taxable items
| Line | Qty | Unit price | Taxable? |
| --- | ---: | ---: | --- |
| Rice 1kg | 2 | 100.00 | yes |

Subtotal 200.00 · discount 0.00 · taxable amount 200.00 · **tax 25.00** · **total 225.00**

### 2. One exempt line
| Line | Qty | Unit price | Taxable? |
| --- | ---: | ---: | --- |
| Rice 1kg | 1 | 100.00 | yes |
| Salt 1kg (exempt) | 2 | 50.00 | no (exempt) |

Subtotal 200.00 · discount 0.00 · taxable amount 100.00 · **tax 12.50** · **total 212.50**

### 3. Discount with an exempt line (discount shared in proportion)
| Line | Qty | Unit price | Taxable? |
| --- | ---: | ---: | --- |
| Rice 1kg | 1 | 100.00 | yes |
| Salt 1kg (exempt) | 1 | 100.00 | no (exempt) |

Subtotal 200.00 · discount 20.00 · taxable amount after discount **90.00** (the 20.00 discount is split 10.00 / 10.00) · **tax 11.25** · **total 191.25**

### 4. Half-up edge: a tax of 0.005 rounds up
One item at 0.04: subtotal 0.04 · **tax 0.01** · **total 0.05**

### 5 and 6. Rounded once per invoice, not per line
Three sweets at 0.04, entered either as one line of 3 or as three separate lines, both give subtotal 0.12 · **tax 0.02** · **total 0.14**. Rounding each line separately would give 0.01 + 0.01 + 0.01 = 0.03, so the two methods can differ by a cent or more on large invoices.

### 7. Larger invoice
| Line | Qty | Unit price | Taxable? |
| --- | ---: | ---: | --- |
| Carton rice x24 | 12 | 204.00 | yes |
| Oil 5L | 8 | 31.75 | yes |
| Salt (exempt) | 100 | 1.20 | no (exempt) |

Subtotal 2822.00 · discount 150.00 · taxable amount after discount 2558.38 · **tax 319.80** · **total 2991.80**

## Questions for the accountant
Please answer each, and say where the rule comes from so it can be documented.

1. **Rate:** is 12.5% correct for the goods this business sells? Is there more than one rate?
2. **Exempt or zero-rated goods:** which categories (for example basic foods) must be exempt or zero-rated, and does the invoice need to say so? Should the software warn about any categories?
3. **Registration:** does this business need to be registered to charge tax? Is there a turnover threshold? What is the correct **tax number format** and where must it appear?
4. **Mandatory invoice content:** what must a valid tax invoice show (wording such as "Tax Invoice", customer details, dates, sequential numbering, supplier address)? Is the layout above sufficient?
5. **Prices before or after tax:** may a Wholesale business show prices before tax and add tax at the end, as here?
6. **Rounding:** is rounding **once per invoice, half up** acceptable, or must it be per line? (Examples 5 and 6 show the difference.)
7. **Discounts:** is sharing a discount in proportion over taxable and exempt goods correct? Does an early-payment or volume discount need different treatment?
8. **Sales on account:** when is tax due: at invoice date or when paid? Does the software need to record it differently?
9. **Corrections:** how must a mistake be corrected (credit note and a new invoice)? The software cannot do this yet.
10. **Invoice numbers:** are numbers that skip (a sale that failed to save) acceptable, and is one number series per device acceptable?
11. **Records:** how long must invoices and the ledger be kept, in what form, and who may inspect them? Is a Google Sheet acceptable?
12. **Purchases:** can tax paid to suppliers be claimed? If so, purchase orders (coming) will need to record it.
13. **Reports and returns:** what totals does the business need to file (tax collected, taxable and exempt sales)? The software's reports show sales excluding tax only.

## How to give feedback
Send the answers (and the rule each comes from) to the repository owner. Anything that differs from "What the software does today" is a change request, not a bug; it must be implemented, tested and documented before the tax feature is relied on.
