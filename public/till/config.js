/* ============================================================
   FATMAN POS — settings
   The FatMan till is the Whipped till with its own shop name, menu and look.
   app.js is shared: copy it from whipped-pos/ whenever that changes.
   Change a value here, save, then upload the whole folder to Netlify again.
   ============================================================ */
window.WHIPPED_CONFIG = {

  VERSION: 'v24-fatman-25',
  /* Owner's 15 Oct 2026 choice for counts, waste and received stock. */
  COUNT_AS: {202: {kind: 'decimal', label: 'kg'},
             203: {kind: 'packs+loose', per: 24, packs: 'Sealed packs (24)', loose: 'Loose slices in the open pack'},
             201: {kind: 'packs', per: 2, packs: 'Packets (2 buns)'}},
  /* ---- Stock in by weight (18 Dec 2026) ----
     What the counter weighs on the stock scale when it arrives, by stock item id. Only items kept in g or kg. The counter
     cannot type these weights; everything else is typed, and the owner may type any of them. */
  WEIGH: { meat: [202], veg: [209, 205, 241, 239, 206, 207, 217, 240] },

  /* ---- Inventory (25 Dec 2026) ----
     The kinds of stock, in the order they are listed, and the stock item ids that start out in each. An item's own
     kind, chosen when it is added or edited, comes first; anything in no list is under the last one. */
  STOCK_KINDS: [
    { k: 'meat', l: 'Meat', ids: [202, 213, 218] },
    { k: 'veg', l: 'Vegetables', ids: [205, 206, 207, 209, 217, 239, 240, 241] },
    { k: 'dairy', l: 'Buns & dairy', ids: [201, 203, 224, 225] },
    { k: 'sauce', l: 'Sauces & spices', ids: [204, 208, 210, 214, 215, 216, 226, 227, 228, 229, 230, 231, 232, 233, 234, 235, 236, 237, 238] },
    { k: 'drink', l: 'Drinks & dessert', ids: [219, 220, 221, 222, 223, 274, 275, 276, 277, 278, 279] },
    { k: 'pack', l: 'Packaging', ids: [211, 212, 242, 243, 244, 245, 246, 247, 250, 251, 270, 271, 272, 273] },
    { k: 'shop', l: 'Cleaning & shop', ids: [] }
  ],

  /* ---- Which shop this till belongs to ----
     The database keeps each outlet's orders, PINs and devices apart. */
  OUTLET: 'fatman',
  /* Cash and Transfer at 15%; Card at 8%. */
  TAX: { enabled: true, rates: { Cash: 15, Card: 8, Transfer: 15 }, inclusive: false, showLine: true },

  /* ---- Server (Supabase), the same project as Whipped ---- */
  API_RPC_BASE: '/api/v1/rpc',
  SUPABASE_URL: '',
  SUPABASE_KEY: '',

  KEEP_DAYS: 45,
  PIN_DIGITS: 4,

  /* Trading day: open 12pm, close late. Anything before 4am counts as the previous day. */
  DAY_CUTOFF_HOUR: 4,

  /* Extra packaging cost per item on Foodpanda orders (PKR). */
  DELIVERY_PKG: 15,

  HANDLE: '@thefatmanburgers',
  /* Where the QR code at the end of the receipt takes the customer: our own review page, on this same site. The order's id
     goes with it, so the page knows what was eaten. A full https link to another page works too. Empty: no code is printed. */
  FEEDBACK_URL: '/review/',

  /* ---- Words and names on screen and on paper ---- */
  BRAND: {
    name: 'FatMan', wordmark: 'FATMAN', app: 'FatMan POS',
    tagline: 'SMASHED FRESH. DHA PHASE 6.',
    thing: 'item', things: 'items', start: 'tap an item to start',
    statement: 'FatMan Burger', salePrefix: 'FatMan Sale', filePrefix: 'fatman', staff: 'Counter'
  },

  /* ---- Where orders come from ----
     A channel with an account goes on that account unless the customer pays now. */
  CHANNELS: [
    { v: 'Counter', l: 'Counter' },
    { v: 'Foodpanda', l: 'Foodpanda', acct: 'Foodpanda' }
  ],

  /* ---- Staff ----
     Whoever unlocks the till picks their name; it goes on every order, void, expense, count and waste.
     Same names as the attendance list. Add or remove here; an empty list switches the question off. */
  STAFF: ["Atif", "Arman", "Yaqoob"],

  /* A kitchen slip prints with every new order: number, time, items large, no prices. */
  KITCHEN_SLIP: true,

  /* Expenses and the drawer (22 Dec 2026, on again 25 Dec 2026). true: daily buys and expenses logged at the counter come
     off the drawer; each form has a "Paid with cash from the till" tick, on at the counter, for the odd bill paid some other
     way. false: an expense is only recorded and the drawer does not go down. Each expense keeps the rule it was saved
     under, so past days do not change. */
  EXPENSES_FROM_TILL: true,

  /* A waiter's order (18 Dec 2026): the till rings its bell, but prints the customer's slip only when the counter
     taps Print slip in Orders. The kitchen's slip still goes to the kitchen printer by itself. true: the till prints it at once. */
  WAITER_SLIP_AUTO: false,

  /* A Kitchen tab for the tablet at the pass: open orders oldest first, Served stamps the time. */
  KITCHEN_DISPLAY: true,
  VENDORS: false,
  /* Pay at the end: orders are rung by table number, paid when the table settles. */
  TABLES: false,   /* 11 Oct 2026: FatMan rings orders by the customer's name against the waiter, not by table */

  /* ---- Waiters and kitchen notes (11 October) ----
     WAITERS: the names offered when an order is rung; any name typed on a till is remembered there too.
     NOTE_CHIPS: the one-tap notes offered on a line; staff can always type another. */
  WAITERS: [],
  /* ADDON_FOR: categories whose lines can take the priced add-ons from the ADDON_CAT category (Extra Patty +350 and so on). */
  ADDON_FOR: ['Burgers', 'Chicken'],
  ADDON_CAT: 'Add-ons',
  /* LOYALTY: every nth visit (by phone number) the named menu item is free; the till offers it, the receipt counts visits. */
  LOYALTY: { every: 10, item: 'Salted Fries' },
  EMPTY_ART: '/img/empty.png',   /* the mascot shown when the order is empty (Bloom, 12 Oct 2026) */
  /* Dine in or takeaway on every order (12 Oct 2026): the first is the evening default (seating opens 19:00), the last the daytime default. */
  SERVICE: ['Dine in', 'Takeaway'],
  SERVICE_EVENING_FROM: 19,
  /* Pay at the end: the order goes to the kitchen as Unpaid straight away; 'Mark paid' is on the Orders tab. */
  PAY_LATER_SIMPLE: true,
  /* A table number on every dine-in order: it is how the table cameras are matched to the order. */
  TABLE_NO: true,
  /* A table with an unpaid dine-in order cannot be given to another dine-in order until that one is paid or voided (22 Dec 2026). */
  TABLE_LOCK: true,
  /* At day close the card machine's batch total and the bank transfers received are typed in and set against what the till rang. */
  CARD_AT_CLOSE: true,
  NOTE_CHIPS: ['No onions', 'No pickles', 'No jalapeños', 'No tomato', 'No sauce', 'Extra cheese', 'Extra sauce', 'Well done', 'Spicy', 'Cut in half', 'Pack separately'],

  /* ---- Bank card deals (11 October) ----
     From the HBL poster: the discount the customer gets when paying with a listed card. Staff tap Discount, then the
     card; the order carries the deal, the receipt names it, the owner's day shows deals apart from other discounts,
     and a deal order can only be closed as Card. Edit this list when HBL changes it. */
  BANK_DEALS: [
    { bank: 'HBL', pct: 30, cards: [
      'World Elite Debit', 'World Elite Debit Visa Platinum Dubai',
      'MasterCard World Elite Debit, HBL Pay', 'MasterCard World Debit, HBL Pay'] },
    { bank: 'HBL', pct: 25, cards: [
      'VISA Platinum Credit', 'MasterCard World Debit', 'VISA Platinum Credit, HBL Pay',
      'World Islamic Business Debit', 'World Conventional Business Debit', 'World Conventional Business Debit, Advances'] }
  ],

  /* ---- Accounts ----
     Used once, to start the list. After that, add or remove accounts from the Owner screen. */
  ACCOUNTS: ['Foodpanda', 'Whipped', 'Greenwich', 'Naveed Bhai', 'Munib Bhai', 'Omair Bhai'],

  /* ---- Stock pictures ----
     This file is open to anyone who types its address, so it holds no costs (23 Dec 2026). What stock costs, the recipes
     and what a menu item costs to make are in the database; a till gets them after signing in. Do not add them here.
     Stock item id: its photo in /img, for items that have none of their own. */
  STOCK_PICS: {
    201: 'stock-201', 202: 'stock-202', 203: 'stock-203', 207: 'stock-207', 210: 'stock-210',
    213: 'stock-213', 217: 'stock-217', 218: 'stock-218', 219: 'drink-soft', 220: 'drink-water',
    221: 'drink-slush', 222: 'dessert-cheesecake', 223: 'dessert-brownie', 224: 'stock-224', 225: 'stock-225',
    226: 'stock-226', 227: 'stock-227', 228: 'stock-228', 229: 'stock-229', 242: 'stock-242',
    243: 'stock-243', 271: 'stock-271', 272: 'stock-272', 273: 'stock-273', 274: 'stock-274',
    275: 'stock-275', 276: 'stock-276', 277: 'stock-277', 278: 'stock-278', 279: 'stock-279'
  },

  /* ---- Menu (offline fallback only) ----
     A signed-in till loads the menu, with its costs, from the server (pos_menu) and keeps it for when it is offline.
     This list is only for a device that has never loaded it. Edit DB (seed-menu / upsert) for real prices.
     c = category, n = name, p = selling price, i = photo key.
     parts = what one deal holds (c, n, q); alt = what that part may be swapped for at the same price. */
  MENU: [
    {c:'Deals', n:'Chicken Strips Deal', p:1249, i:'deal-strips', parts: [
      {c:'Chicken', n:'Chicken Strips, 4 pcs + fries', q:1}, {c:'Drinks', n:'Soft Drink', q:2}]},
    {c:'Deals', n:'Meal Deal', p:2999, i:'deal-meal', parts: [
      {c:'Burgers', n:'Oklahoma Smash Single', q:2},
      {c:'Fries', n:'Salted Fries', q:1, alt:['Masala Fries', 'Peri Peri Fries']},
      {c:'Drinks', n:'Soft Drink', q:2}]},
    {c:'Burgers', n:'OG Smash Single', p:1250, i:'og-single'},
    {c:'Burgers', n:'OG Smash Double', p:1649, i:'og-double'},
    {c:'Burgers', n:'Oklahoma Smash Single', p:1190, i:'ok-single'},
    {c:'Burgers', n:'Oklahoma Smash Double', p:1600, i:'ok-double'},
    {c:'Burgers', n:'FatMan Special Single', p:1325, i:'sp-single'},
    {c:'Burgers', n:'FatMan Special Double', p:1719, i:'sp-double'},
    {c:'Fries', n:'Salted Fries', p:450, i:'fries-salted'},
    {c:'Fries', n:'Masala Fries', p:450, i:'fries-masala'},
    {c:'Fries', n:'Peri Peri Fries', p:450, i:'fries-peri'},
    {c:'Fries', n:'FatMan Loaded Fries', p:950, i:'fries-loaded'},
    {c:'Chicken', n:'Chicken Strips, 4 pcs + fries', p:965, i:'chicken-strips'},
    {c:'Add-ons', n:'Pickles', p:100, i:'addon-pickles'},
    {c:'Add-ons', n:'Extra Patty', p:350, i:'addon-patty'},
    {c:'Add-ons', n:'Beef Bacon', p:300, i:'addon-bacon'},
    {c:'Add-ons', n:'Cheese Slice', p:125, i:'addon-cheese'},
    {c:'Add-ons', n:'Jalapeno', p:100, i:'addon-jalapeno'},
    {c:'Drinks', n:'Soft Drink', p:200, i:'drink-soft'},
    {c:'Drinks', n:'Water', p:100, i:'drink-water'},
    {c:'Drinks', n:'Slush', p:400, i:'drink-slush'},
    {c:'Dessert', n:'Cheesecake', p:850, i:'dessert-cheesecake'},
    {c:'Dessert', n:'Brownie', p:550, i:'dessert-brownie'}
  ]
};
/* An app.js still in a browser's cache copies k into its orders, and the server refuses an order whose cost is not a number. */
window.WHIPPED_CONFIG.MENU.forEach(function (m) { m.k = 0; });
