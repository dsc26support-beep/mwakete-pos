/* CategorySuggest — suggests a category from a product name. Pure logic: no DOM, no storage, no network.
 * It looks at the shop's own products first (how similar names were filed), then at the word list below.
 * It only ever suggests: the seller decides. An unknown or unclear name gets "" rather than a guess. */
(function (root) {
  /* Words per Mwakete marketplace category id. The labels come from the marketplace list, so a renamed category follows.
   * A phrase beats a single word ("rice cooker" is Home, not Food). */
  const WORDS = {
    food: `rice, flour, sugar, salt, bread, biscuit, cracker, cookie, cake, noodle, pasta, spaghetti, cereal, oat, milk,
      butter, margarine, cheese, yoghurt, egg, chicken, beef, pork, lamb, mutton, sausage, bacon, corned beef, tuna,
      mackerel, sardine, tinned fish, canned fish, fish, soup, sauce, ketchup, mayonnaise, vinegar, cooking oil, water,
      bottled water, juice, soft drink, drink, soda, cola, coke, sprite, fanta, lemonade, cordial, beer, wine, coffee,
      tea, milo, ice cream, chocolate, lolly, candy, chewing gum, chip, snack, popcorn, peanut, honey, jam, curry, spice,
      onion, garlic, potato, potatoes, tomato, tomatoes, carrot, cabbage, apple, orange, frozen, baby formula`,
    fashion: `shoe, sandal, sandle, thong, jandal, slipper, sneaker, boot, heel, sock, shirt, t-shirt, tshirt, tee shirt,
      blouse, dress, skirt, trouser, pants, jean, short, singlet, jacket, hoodie, hat, cap, belt, handbag, purse, wallet,
      backpack, school bag, uniform, lavalava, sarong, tibuta, underwear, bra, swimwear, watch, jewellery, jewelry,
      necklace, earring, bracelet, sunglasses, perfume, deodorant, makeup, lipstick, shampoo, conditioner, hair oil,
      hair dye, body lotion, lotion, nail polish`,
    electronics: `phone, mobile, smartphone, iphone, samsung, phone case, phone cover, screen protector, sim card, charger,
      phone charger, usb, usb cable, charging cable, power bank, headphone, earphone, earbud, speaker, radio, tv,
      television, laptop, computer, tablet, ipad, keyboard, mouse, printer, ink cartridge, camera, memory card,
      hard drive, router, modem, battery`,
    home: `soap, detergent, washing powder, laundry powder, bleach, dishwashing liquid, toilet paper, tissue, broom, mop,
      bucket, basin, plate, bowl, cup, mug, glass, spoon, fork, kitchen knife, pot, frying pan, pan, kettle, rice cooker,
      stove, gas stove, fridge, freezer, washing machine, fan, blanket, pillow, bed sheet, sheet, mattress, towel,
      curtain, mat, mosquito net, mosquito coil, chair, table, shelf, shoe rack, lamp, candle, air freshener,
      water bottle, lunch box, fish pan, tea pot, tea towel, coffee mug`,
    building: `cement, timber, plywood, nail, screw, bolt, hinge, hammer, saw, drill, screwdriver, spanner, paint,
      paint brush, roofing iron, corrugated iron, pvc pipe, pipe, tap, tarpaulin, wire, electrical cable, light switch,
      power point, sand, gravel, brick, ladder, padlock, door, window, sealant, silicone, glue, wheelbarrow`,
    vehicles: `car, truck, van, motorbike, motorcycle, scooter, bicycle, bike, tyre, tire, inner tube, engine oil,
      motor oil, brake fluid, brake pad, spark plug, car battery, helmet, petrol, diesel, bike pump`,
    fishing: `fishing net, fishing line, fishing rod, fishing reel, fishing hook, fish hook, hook, lure, sinker, bait,
      outboard, outboard motor, outboard oil, boat, canoe, paddle, anchor, life jacket, marine rope, snorkel,
      diving mask, dive torch, fishing knife, cast net`,
    agriculture: `seed, seedling, fertiliser, fertilizer, compost, animal feed, chicken feed, pig feed, pig, piglet,
      coconut, copra, babai, taro, breadfruit, pandanus, kamaimai, banana, pumpkin, pawpaw, papaya, garden tool`,
    handicrafts: `handicraft, souvenir, carving, shell necklace, shell, woven basket, woven mat, basket, weaving, garland,
      handmade, craft`,
    solar: `solar, solar panel, solar light, solar lamp, solar torch, solar fan, solar battery, solar charger,
      solar inverter, solar freezer, inverter, charge controller`,
  };
  /* Words that say nothing about what the product is. */
  const SKIP = new Set(
    `the a an and or of for with in on to by from te new old big small large medium mini extra size set pack packet box
     carton bag bottle tin can piece pair kg g gram ml l litre liter m cm mm each red blue green black white yellow pink
     brown grey male female man men woman women boy girl kid child children baby adult sunday local fresh`.split(
      /\s+/,
    ),
  );
  const MAX_PHRASE = 3;

  /* "Shoes" -> "shoe", "batteries" -> "battery", "boxes" -> "box". */
  function single(w) {
    if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
    if (w.length > 4 && /(ch|sh|ss|x)es$/.test(w)) return w.slice(0, -2);
    if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss"))
      return w.slice(0, -1);
    return w;
  }
  const tokens = (name) =>
    (
      String(name == null ? "" : name)
        .slice(0, 200)
        .toLowerCase()
        .match(/[\p{L}\p{N}]+/gu) || []
    ).map(single);
  /* The words that describe the product: no sizes, numbers or colours. */
  const telling = (list) =>
    list.filter((t) => t.length > 1 && !SKIP.has(t) && !/^\d/.test(t));

  const PHRASES = new Map();
  for (const [id, text] of Object.entries(WORDS))
    for (const w of text.split(",")) PHRASES.set(tokens(w).join(" "), id);

  /* The one category with the highest score, or "" when there is none or a tie. */
  function winner(scores) {
    let best = "",
      top = 0,
      tie = false;
    for (const [k, v] of scores)
      if (v > top) [best, top, tie] = [k, v, false];
      else if (v === top) tie = true;
    return tie ? "" : best;
  }
  const add = (map, k, n) => map.set(k, (map.get(k) || 0) + n);

  /* How this shop filed similar names. A word counts only when most products with it share one category. */
  function fromShop(name, products) {
    const all = tokens(name);
    const mine = new Set(telling(all));
    if (!mine.size) return "";
    const whole = all.join(" ");
    const same = new Map();
    const byWord = new Map();
    for (const p of products || []) {
      if (!p || !p.category || typeof p.category !== "string") continue;
      const theirs = tokens(p.name);
      if (theirs.join(" ") === whole) add(same, p.category, 1);
      for (const w of new Set(theirs))
        if (mine.has(w)) {
          if (!byWord.has(w)) byWord.set(w, new Map());
          add(byWord.get(w), p.category, 1);
        }
    }
    if (same.size) return winner(same);
    const scores = new Map();
    for (const cats of byWord.values()) {
      const total = [...cats.values()].reduce((n, x) => n + x, 0);
      for (const [c, n] of cats) if (n / total > 0.6) add(scores, c, 1);
    }
    return winner(scores);
  }

  /* The word list. Longer phrases first; the last describing word ("solar LIGHT") counts slightly more. */
  function fromWords(name) {
    const t = tokens(name);
    const scores = new Map();
    let i = 0;
    while (i < t.length) {
      let used = 0;
      for (let n = Math.min(MAX_PHRASE, t.length - i); n > 0 && !used; n--) {
        const id = PHRASES.get(t.slice(i, i + n).join(" "));
        if (!id) continue;
        add(scores, id, n * n + (i + n) / 100);
        used = n;
      }
      i += used || 1;
    }
    return winner(scores);
  }

  /* opts: {products: the shop's products, categories: [{id, label}] a product may be filed under}. Returns a label or "". */
  function suggest(name, opts = {}) {
    const own = fromShop(name, opts.products);
    if (own) return own;
    const id = fromWords(name);
    const c = (opts.categories || []).find((x) => x.id === id);
    return c ? c.label : "";
  }

  const api = { WORDS, tokens, fromShop, fromWords, suggest };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.CategorySuggest = api;
})(typeof window !== "undefined" ? window : globalThis);
