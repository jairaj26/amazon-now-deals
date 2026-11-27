/*!
 * Amazon Now Deals Explorer
 * https://github.com/jairaj26/amazon-now-deals
 *
 * Copyright (c) 2026 Jairaj Munirathnam
 * Released under the MIT License
 * https://opensource.org/licenses/MIT
 *
 * Features:
 * - Global Deals Slicer: Uses server-side p_36 price brackets & discount refiners (/s?i=amazontez)
 * - Sidebar Controls: 50%, 60%, 70% off with clean price tiers (Under ₹50, ₹50-₹100, etc.)
 * - Keyword Search: Full pagination with instant deal capture
 * - Category Explorer: Multi-subcategory concurrent worker scanning
 * - Live Results Grid: Dynamic filtering by brand, category, search, and sorting
 */

(function () {
  'use strict';

  // Helper: Sleep / delay for rate limiting
  function esc(s) {
    return (s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function parsePrice(str) {
    if (!str) return null;
    var m = String(str).match(/\d+(?:,\d+)*(?:\.\d+)?/);
    if (!m) return null;
    var val = parseFloat(m[0].replace(/,/g, ''));
    return isNaN(val) ? null : val;
  }

  function createLoadingTab(title) {
    var tab = window.open('', '_blank');
    if (tab) {
      try {
        tab.document.open();
        var loadingHtml = [
          '<!DOCTYPE html>',
          '<html>',
          '<head>',
          '  <title>' + esc(title || 'Scanning Deals...') + '</title>',
          '  <meta charset="utf-8">',
          '  <meta name="viewport" content="width=device-width, initial-scale=1">',
          '  <style>',
          '    * { box-sizing: border-box; margin: 0; padding: 0; }',
          '    body {',
          '      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;',
          '      display: flex;',
          '      align-items: center;',
          '      justify-content: center;',
          '      min-height: 100vh;',
          '      background: #f8fafc;',
          '      color: #0f172a;',
          '      padding: 20px;',
          '    }',
          '    .card {',
          '      text-align: center;',
          '      padding: 36px 32px;',
          '      background: #ffffff;',
          '      border: 1px solid #e2e8f0;',
          '      border-radius: 16px;',
          '      box-shadow: 0 10px 25px -5px rgba(0,0,0,0.06), 0 8px 10px -6px rgba(0,0,0,0.02);',
          '      width: 420px;',
          '      max-width: 100%;',
          '    }',
          '    .spinner {',
          '      width: 42px;',
          '      height: 42px;',
          '      border: 3.5px solid #e2e8f0;',
          '      border-top-color: #058552;',
          '      border-radius: 50%;',
          '      animation: spin 0.8s linear infinite;',
          '      margin: 0 auto 18px;',
          '    }',
          '    @keyframes spin { to { transform: rotate(360deg); } }',
          '    .title {',
          '      font-size: 16px;',
          '      font-weight: 700;',
          '      color: #0f172a;',
          '      margin-bottom: 6px;',
          '    }',
          '    .track {',
          '      width: 100%;',
          '      height: 8px;',
          '      background: #f1f5f9;',
          '      border-radius: 9999px;',
          '      overflow: hidden;',
          '      margin: 18px 0 12px;',
          '      border: 1px solid #e2e8f0;',
          '    }',
          '    .bar {',
          '      width: 8%;',
          '      height: 100%;',
          '      background: linear-gradient(90deg, #058552, #10b981);',
          '      border-radius: 9999px;',
          '      transition: width 0.3s ease;',
          '    }',
          '    .status {',
          '      font-size: 13px;',
          '      font-weight: 600;',
          '      color: #334155;',
          '      margin-bottom: 4px;',
          '    }',
          '    .sub {',
          '      font-size: 12px;',
          '      color: #64748b;',
          '    }',
          '  </style>',
          '</head>',
          '<body>',
          '  <div class="card">',
          '    <div class="spinner"></div>',
          '    <div class="title" id="__aznowTitle">' + esc(title || 'Scanning Amazon Now Deals...') + '</div>',
          '    <div class="track"><div class="bar" id="__aznowProgressBar"></div></div>',
          '    <div class="status" id="__aznowProgressText">Initializing scanner...</div>',
          '    <div class="sub" id="__aznowProgressSub">Please keep this tab open</div>',
          '  </div>',
          '</body>',
          '</html>'
        ].join('\n');
        tab.document.write(loadingHtml);
        tab.document.close();
      } catch (e) {}
    }
    return tab;
  }

  function updateLoadingProgress(tab, pct, statusText, subText) {
    if (!tab || tab.closed) return;
    try {
      var d = tab.document;
      if (!d) return;
      var bar = d.getElementById('__aznowProgressBar');
      if (bar) bar.style.width = Math.max(5, Math.min(100, pct)) + '%';
      var txt = d.getElementById('__aznowProgressText');
      if (txt && statusText) txt.textContent = statusText;
      var sub = d.getElementById('__aznowProgressSub');
      if (sub && subText) sub.textContent = subText;
    } catch (e) {}
  }

  function sleep(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  // Remove any previous instance of the FAB
  if (window.__aznowFab) {
    window.__aznowFab.remove();
  }

  // Dynamic Brand ID detection (no hardcoded fallback unless user is outside Tez)
  function detectBrandId() {
    var stored = sessionStorage.getItem('__aznowBrandId');
    if (stored) return stored;

    var sp = new URLSearchParams(location.search);
    var bId = sp.get('qcbrand') || sp.get('brandId') || sp.get('almBrandId');
    if (bId) return bId;

    var brandLink = document.querySelector('a[href*="brandId="], a[href*="qcbrand="], a[href*="almBrandId="]');
    if (brandLink) {
      var m = brandLink.href.match(/(?:brandId|qcbrand|almBrandId)=([^&]+)/);
      if (m && m[1]) return m[1];
    }

    var stateScripts = document.querySelectorAll('script[type="a-state"]');
    for (var i = 0; i < stateScripts.length; i++) {
      try {
        var txt = stateScripts[i].textContent || '';
        if (txt.indexOf('almBrandId') !== -1) {
          var parsed = JSON.parse(txt);
          if (parsed && parsed.almBrandId) return parsed.almBrandId;
        }
      } catch (e) {}
    }

    var htmlMatch = document.documentElement.innerHTML.match(/almBrandId['"&:=\s]+([A-Za-z0-9_-]{8,14})/);
    if (htmlMatch && htmlMatch[1]) return htmlMatch[1];

    return null;
  }

  var brandId = detectBrandId();
  if (brandId) {
    sessionStorage.setItem('__aznowBrandId', brandId);
  }

  function ensureBrandId() {
    if (!brandId) {
      brandId = detectBrandId() || prompt('Please enter your Amazon Now Brand ID (e.g. qqfsWw9RkO):');
      if (brandId) sessionStorage.setItem('__aznowBrandId', brandId);
    }
    return brandId;
  }

  // Auto-detect current search keyword from URL or input
  var initialKeyword = '';
  try {
    var sp = new URLSearchParams(location.search);
    initialKeyword = sp.get('searchKeyword') || sp.get('keyword') || sp.get('k') || '';
    if (!initialKeyword) {
      var domSearch = document.querySelector('input[type="search"], input[name="field-keywords"], input[name="k"]');
      if (domSearch && domSearch.value) {
        initialKeyword = domSearch.value.trim();
      }
    }
  } catch (e) {}

  // Amazon India Discount Refinement Node Map (rnid: 2665398031)
  var discountPillsData = [
    { pct: 50, node: '2665401031', label: '50%' },
    { pct: 60, node: '27060456031', label: '60%' },
    { pct: 70, node: '27060457031', label: '70%' }
  ];

  var selectedMinDiscount = 70;
  var selectedDiscountNode = '27060457031';
  var TEZ_SRS_NODE = '100147972031';

  // Mapping of category nodes requiring merch endpoint vs category endpoint
  var merchMap = {
    216450600031: 1
  };

  // Structured Categories & Subcategories
  var categoriesData = [
    {
      icon: '🌾',
      name: 'Grocery & Staples',
      subs: [
        ['Atta & Flours', '204870009031'],
        ['Rice & Grains', '204870014031'],
        ['Dals & Pulses', '204870007031'],
        ['Chana & Whole Pulses', '204870004031'],
        ['Cooking Oils & Ghee', '204870005031'],
        ['Olive & Premium Oils', '204870010031'],
        ['Spices & Masalas', '204870013031'],
        ['Salt & Sugar', '204870008031'],
        ['Poha & Daliya', '204870012031'],
        ['Soya Chunks', '204870016031'],
        ['Instant Noodles & Pasta', '219564344031']
      ]
    },
    {
      icon: '🥛',
      name: 'Dairy, Bread & Eggs',
      subs: [
        ['Fresh Milk', '204870018031'],
        ['Bread & Bakery', '204870003031'],
        ['Curd & Yogurt', '204870006031'],
        ['Paneer & Fresh Dairy', '204870011031'],
        ['Cheese & Butter', '204870015031'],
        ['Fresh Cream', '204870019031'],
        ['Dairy Whitener & Powder', '204924567031'],
        ['Plant & Coconut Milk', '204870001031']
      ]
    },
    {
      icon: '🍿',
      name: 'Snacks, Sweets & Treats',
      subs: [
        ['Chocolates', '204924526031'],
        ['Premium Chocolates', '204924531031'],
        ['Chips & Crisps', '204924530031'],
        ['Indian Namkeen', '215540425031'],
        ['Bhujia & Sev', '204924562031'],
        ['Wafers & Biscuits', '204924537031'],
        ['Kurkure & Extruded', '204924550031'],
        ['Popcorn', '204924539031'],
        ['Nachos & Mad Angles', '204924540031'],
        ['Sweets & Mithai', '204924552031'],
        ['Chikki & Peanut Treats', '204924571031'],
        ['Roasted Makhana', '204924555031'],
        ['Candies & Marshmallows', '204924572031'],
        ['Cakes & Brownies', '204924573031'],
        ['Chewing Gums & Mints', '204924561031'],
        ['Dry Fruits & Nuts', '204924525031'],
        ['Almonds & Cashews (Raw)', '204924569031']
      ]
    },
    {
      icon: '🥤',
      name: 'Beverages & Drinks',
      subs: [
        ['Cold Drinks & Sodas', '204924556031'],
        ['Tea (Leaf & Bags)', '204924559031'],
        ['Coffee (Instant & Filter)', '204924558031'],
        ['Fruit Juices & Nectars', '204924568031'],
        ['Milkshakes & Flavored Milk', '204870017031'],
        ['Lassi & Buttermilk', '204924557031'],
        ['Club Soda & Mixes', '204924563031'],
        ['Electrolytes & Energy Drinks', '205015903031']
      ]
    },
    {
      icon: '🍦',
      name: 'Ice Creams & Frozen',
      subs: [
        ['Gourmet Ice Cream Tubs', '216450650031'],
        ['Ice Cream Cones & Cornettos', '216450641031'],
        ['Ice Cream Sticks & Bars', '216450655031'],
        ['Ice Cubes & Party Ice', '216450649031'],
        ['Ice Cream Store', '216450600031']
      ]
    },
    {
      icon: '🧴',
      name: 'Personal Care & Beauty',
      subs: [
        ['Facial Cleansers & Face Wash', '204992615031'],
        ['Sunscreens (SPF)', '204992651031'],
        ['Face Serums & Treatments', '204992652031'],
        ['Face Creams & Moisturizers', '204992632031'],
        ['Bathing Soaps & Bars', '204992631031'],
        ['Body Wash & Shower Gel', '204992628031'],
        ['Body Lotions', '204992627031'],
        ['Hair Care & Shampoos', '204992645031'],
        ['Hair Growth Serums', '205015907031'],
        ['Men Grooming & Shaving', '204992619031'],
        ['Feminine Hygiene', '204992654031'],
        ['Makeup & Lipsticks', '204992616031']
      ]
    },
    {
      icon: '🪥',
      name: 'Oral Care & Health',
      subs: [
        ['Toothpaste', '205015906031'],
        ['Toothbrushes', '205015905031'],
        ['Mouthwash', '205015911031'],
        ['Teeth Whitening & Floss', '205015902031'],
        ['Whey & Plant Protein', '205015895031'],
        ['Nutrition Drinks (Ensure)', '205015896031'],
        ['Creatine Monohydrate', '205015912031'],
        ['Multivitamins & Supplements', '205015904031'],
        ['Condoms & Sexual Wellness', '205015909031'],
        ['Lubricants', '205015908031']
      ]
    },
    {
      icon: '🧹',
      name: 'Home Care & Cleaning',
      subs: [
        ['Liquid Detergent (Matic)', '204952379031'],
        ['Detergent Powders', '204952381031'],
        ['Detergent Bars', '204952380031'],
        ['Detergent Pods & Capsules', '204952375031'],
        ['Fabric Conditioners', '204952386031'],
        ['Fabric Whiteners (Vanish)', '204952385031'],
        ['Dishwash Gels & Bars', '204924564031'],
        ['Dishwasher Tablets & Salts', '204924565031'],
        ['Floor Cleaners (Lizol)', '204952368031'],
        ['Toilet Cleaners (Harpic)', '204952388031'],
        ['Bathroom Cleaners', '204952387031'],
        ['Glass & Machine Cleaners', '204952373031'],
        ['Antiseptic Liquids (Dettol)', '204952378031'],
        ['Puja Needs & Agarbatti', '204952383031'],
        ['Dog Food', '204952372031'],
        ['Cat Food', '204952374031']
      ]
    },
    {
      icon: '🍳',
      name: 'Kitchen & Home',
      subs: [
        ['Pressure Cookers', '206264740031'],
        ['Storage Containers', '206264741031'],
        ['Lunch Boxes & Tiffins', '206264742031'],
        ['Insulated Bottles & Flasks', '206264743031'],
        ['Fast Chargers & Cables', '205015892031'],
        ['Cloth Stands & Hangers', '204952370031']
      ]
    },
    {
      icon: '🥦',
      name: 'Fresh Produce & Meat',
      subs: [
        ['Fresh Vegetables', '218833871031'],
        ['Fresh Fruits', '218833884031'],
        ['Meat & Seafood', '218876203031']
      ]
    },
    {
      icon: '👶',
      name: 'Baby Care',
      subs: [
        ['Diapers & Baby Care', '211421666031']
      ]
    },
    {
      icon: '🌿',
      name: 'Paan Corner',
      subs: [
        ['Rolling Papers & Lighters', '219564338031']
      ]
    }
  ];

  // URL builders
  function buildGlobalSearchUrl(discNodeId, page, priceFacet, sortMode) {
    var rh = 'n%3A' + TEZ_SRS_NODE + '%2Cp_n_pct-off-with-tax%3A' + discNodeId;
    if (priceFacet) {
      rh += '%2Cp_36%3A' + priceFacet;
    }
    var sParam = sortMode || 'pct-off-with-tax';
    var almParam = brandId ? '&almBrandId=' + encodeURIComponent(brandId) : '';
    return (
      'https://www.amazon.in/s?i=amazontez&srs=' +
      TEZ_SRS_NODE +
      '&bbn=' +
      TEZ_SRS_NODE +
      '&rh=' +
      rh +
      '&s=' +
      sParam +
      almParam +
      '&dc&page=' +
      page
    );
  }

  function buildKeywordSearchUrl(keyword, discNodeId, page, sortMode) {
    var sParam = sortMode || 'pct-off-with-tax';
    var almParam = brandId ? '&almBrandId=' + encodeURIComponent(brandId) : '';
    return (
      'https://www.amazon.in/s?i=amazontez&srs=' +
      TEZ_SRS_NODE +
      '&bbn=' +
      TEZ_SRS_NODE +
      '&k=' +
      encodeURIComponent(keyword) +
      '&rh=n%3A' +
      TEZ_SRS_NODE +
      '%2Cp_n_pct-off-with-tax%3A' +
      discNodeId +
      '&s=' +
      sParam +
      almParam +
      '&dc&page=' +
      page
    );
  }

  function buildKeywordRawSearchUrl(keyword, page, sortMode) {
    var sParam = sortMode || 'relevanceblender';
    var almParam = brandId ? '&almBrandId=' + encodeURIComponent(brandId) : '';
    return (
      'https://www.amazon.in/s?i=amazontez&srs=' +
      TEZ_SRS_NODE +
      '&bbn=' +
      TEZ_SRS_NODE +
      '&k=' +
      encodeURIComponent(keyword) +
      '&rh=n%3A' +
      TEZ_SRS_NODE +
      '&s=' +
      sParam +
      almParam +
      '&dc&page=' +
      page
    );
  }

  function buildCategoryUrl(nodeId, offset) {
    var endpoint = merchMap[nodeId] ? 'merch' : 'category';
    return (
      'https://www.amazon.in/tez/browse/' +
      endpoint +
      '?nodeId=' +
      nodeId +
      '&brandId=' +
      brandId +
      '&offset=' +
      offset
    );
  }

  // Smart category inference based on title and dark-store metadata
  function inferCategory(title, wdgHint) {
    var t = (title || '').toLowerCase();
    var w = (wdgHint || '').toLowerCase();

    // 1. Pooja / Religious Needs (distinct priority)
    if (/\b(pooja|puja|agarbatti|incense|camphor|diya|havan|dhoop|chandan|kapoor|cotton\s*wicks?|batti|sambrani|gopuram|mangalam|holy|rakhi|rakshabandhan|rakhee|rakshasutra|lumba|raakhee)\b/i.test(t)) {
      return 'Pooja & Religious Needs';
    }

    // 2. Snacks, Sweets & Treats
    if (/\b(chocolate|chocolates|chips|namkeen|biscuit|biscuits|cookies|cookie|kurkure|sweets|mithai|chikki|popcorn|nachos|makhana|candies|candy|cake|cakes|brownie|dry\s*fruits|nuts|almonds|cashews|raisins|peanuts)\b/i.test(t)) {
      return 'Snacks, Sweets & Treats';
    }

    // 3. Dairy, Bread & Eggs
    if (/\b(milk|curd|yogurt|paneer|cheese|butter|bread|eggs?|fresh\s*cream|whipping\s*cream|cooking\s*cream|dairy\s*whitener)\b/i.test(t) || w.indexOf('dairy') !== -1) {
      return 'Dairy, Bread & Eggs';
    }

    // 4. Grocery & Staples
    if (/\b(atta|flour|rice|dal|dals|pulses|chana|cooking\s*oil|mustard\s*oil|sunflower\s*oil|refined\s*oil|ghee|salt|sugar|masala|spices|poha|daliya|soya|grains|besan|maida|sooji)\b/i.test(t) || w.indexOf('grocery') !== -1) {
      return 'Grocery & Staples';
    }

    // 5. Beverages & Drinks
    if (/\b(tea|coffee|juice|juices|coke|pepsi|cola|drink|drinks|soda|energy\s*drink|milkshake|lassi|buttermilk|squash|syrup)\b/i.test(t)) {
      return 'Beverages & Drinks';
    }

    // 6. Ice Creams & Frozen
    if (/\b(ice\s*cream|cornetto|kulfi|frozen)\b/i.test(t)) {
      return 'Ice Creams & Frozen';
    }

    // 7. Personal Care & Beauty
    if (/\b(shampoo|conditioner|soap|body\s*wash|face\s*wash|lotion|serum|sunscreen|cream|moisturiz|perfume|deodorant|deo|lipstick|kajal|makeup|skincare|hair|facial)\b/i.test(t) || w.indexOf('beauty') !== -1) {
      return 'Personal Care & Beauty';
    }

    // 8. Oral Care & Health
    if (/\b(toothpaste|toothbrush|mouthwash|protein|supplement|vitamins?|creatine|condom)\b/i.test(t)) {
      return 'Oral Care & Health';
    }

    // 9. Home Care & Cleaning
    if (/\b(detergent|liquid\s*wash|dishwash|cleaner|lizol|harpic|mop|broom|repellent|garbage\s*bags?|napkin|tissue|fabric|vanish|comfort|surf|aerial|tide)\b/i.test(t) || w.indexOf('home') !== -1) {
      return 'Home & Cleaning';
    }

    // 10. Kitchen & Dining
    if (/\b(cooker|chopper|bottle|flask|container|tiffin|pan|knife|kettle|plate|glass|mug|utensil|board)\b/i.test(t) || w.indexOf('kitchen') !== -1) {
      return 'Kitchen & Dining';
    }

    // 11. Electronics & Gadgets
    if (/\b(watch|smartwatch|cable|charger|earphones?|headphones?|mouse|keyboard|power\s*bank|adapter|battery|bulb|led|tech)\b/i.test(t) || w.indexOf('ce_') !== -1 || w.indexOf('pc_') !== -1) {
      return 'Electronics & Gadgets';
    }

    // 12. Luggage & Bags
    if (/\b(backpack|bag|suitcase|trolley|duffle|wallet|pouch)\b/i.test(t) || w.indexOf('luggage') !== -1) {
      return 'Luggage & Bags';
    }

    // 13. Baby Care
    if (/\b(diaper|diapers|baby\s*wipes?|baby\s*lotion|baby\s*wash|baby\s*oil)\b/i.test(t) || w.indexOf('baby') !== -1) {
      return 'Baby Care';
    }

    // Fallback: Clean WDG hint or 'General'
    if (w) {
      var cleanWdg = w.replace(/_display_on_website/g, '').replace(/_/g, ' ').trim();
      return cleanWdg.charAt(0).toUpperCase() + cleanWdg.slice(1);
    }

    return 'General Essentials';
  }

  // Extract brand from product data and title
  function extractBrand(title, y) {
    var rawBrand =
      (y && y.brand && (typeof y.brand === 'string' ? y.brand : (y.brand.name || y.brand.displayName || y.brand.text))) ||
      (y && y.brandName) ||
      (y && y.brandText) ||
      (y && y.byLine) ||
      (y && y.byline) ||
      (y && y.brandOrManufacturer) ||
      (y && y.manufacturer) ||
      (y && y.productOverview && y.productOverview.brand) ||
      (y && y.attributes && y.attributes.brand) ||
      '';

    if (typeof rawBrand === 'string' && rawBrand.trim()) {
      return rawBrand.replace(/^(by|brand:)\s+/i, '').trim();
    }

    if (y && y.extraProductDetails && Array.isArray(y.extraProductDetails)) {
      for (var i = 0; i < y.extraProductDetails.length; i++) {
        var epd = y.extraProductDetails[i];
        if (epd && (epd.id === 'manufacturer' || epd.id === 'brand') && typeof epd.value === 'string' && epd.value.trim()) {
          return epd.value.trim();
        }
      }
    }

    if (!title || typeof title !== 'string') return '';
    var t = title.trim();
    var tl = t.toLowerCase();

    var multiBrands = [
      'cadbury dairy milk',
      'surf excel',
      'coca-cola',
      'thums up',
      'tata sampann',
      'tata salt',
      'tata tea',
      'dairy milk',
      'red label',
      'mother dairy',
      'paper boat',
      'raw pressery',
      'too yumm',
      'real fruit',
      'b natural',
      'brooke bond',
      'taj mahal',
      'sleepy owl',
      'blue tokai',
      'the whole truth',
      'whole truth',
      'open secret',
      'yoga bar',
      'wingreens farms',
      "ching's secret",
      'chings secret',
      'top ramen',
      'wai wai',
      '24 mantra',
      'two brothers',
      'organic india',
      'forest essentials',
      'kama ayurveda',
      'the derma co',
      "dr. sheth's",
      'dr sheths',
      'plum goodness',
      'head & shoulders',
      "l'oreal paris",
      'loreal paris',
      'godrej no.1',
      'good knight',
      'all out',
      'muscleblaze',
      'muscle blaze',
      'optimum nutrition',
      'fast&up',
      'comfort after wash',
      'clinic plus',
      'country delight',
      'milky mist',
      'uncle chipps',
      'red bull',
      'mountain dew',
      'amazon basics',
      'amazon brand',
      'american tourister',
      'mother sparsh'
    ];

    for (var m = 0; m < multiBrands.length; m++) {
      var mb = multiBrands[m];
      if (tl.indexOf(mb) === 0) {
        return t.slice(0, mb.length).trim();
      }
    }

    var cleanTokens = t.split(/\s+/).filter(Boolean);
    if (cleanTokens.length === 0) return '';

    var first = cleanTokens[0];
    if (/^\d+%?$/.test(first) && cleanTokens.length > 1) {
      return first + ' ' + cleanTokens[1];
    }

    first = first.replace(/[,;:\-\.]*$/, '');
    return first;
  }

  // Parse product object from Tez API
  function parseProduct(y, defaultCat) {
    if (!y || !y.asin) return null;

    var disc = y.savings && y.savings.percentage ? parseInt(y.savings.percentage, 10) : 0;
    var bp = y.buyingPrice ? y.buyingPrice.amount : null;
    var lp = y.listPrice ? y.listPrice.amount : null;

    if (!disc && lp && bp && lp > bp) {
      disc = Math.round(((lp - bp) / lp) * 100);
    }

    var img =
      (y.heroImage && (y.heroImage.mediumResImageUrl || y.heroImage.lowResImageUrl || y.heroImage.highResImageUrl)) ||
      (y.productImages && y.productImages[0] && (y.productImages[0].lowResImageUrl || y.productImages[0].highResImageUrl)) ||
      '';

    var rawBrand = extractBrand(y.title, y);

    var categories = [];
    if (defaultCat && typeof defaultCat === 'string' && defaultCat.trim()) {
      categories.push(defaultCat.trim());
    } else {
      categories.push(inferCategory(y.title || '', ''));
    }

    return {
      t: y.title || '',
      a: y.asin,
      bp: bp,
      lp: lp,
      d: disc,
      img: img,
      pz: y.packSize || '',
      b: rawBrand,
      c: categories
    };
  }

  // Resilient multi-layout pagination checker (Desktop + Mobile + Touch responsive layouts)
  function hasNextSearchPage(doc, targetPage, totalCards) {
    if (!doc) return false;

    // 1. Check for explicit disabled Next indicator (terminal page on desktop & mobile).
    // Do NOT match generic .s-pagination-disabled spans like the "Previous" button on Page 1 or ellipsis.
    if (
      doc.querySelector(
        '.s-pagination-next.s-pagination-disabled, [aria-disabled="true"].s-pagination-next, li.a-disabled.a-last, li.a-last.a-disabled'
      )
    ) {
      return false;
    }

    var disabledItems = doc.querySelectorAll('span.s-pagination-item.s-pagination-disabled');
    for (var dIdx = 0; dIdx < disabledItems.length; dIdx++) {
      var dEl = disabledItems[dIdx];
      if (
        !dEl.classList.contains('s-pagination-previous') &&
        !dEl.classList.contains('s-pagination-ellipsis') &&
        /\bnext\b/i.test((dEl.textContent || '') + ' ' + (dEl.getAttribute('aria-label') || ''))
      ) {
        return false;
      }
    }

    // 2. Desktop selectors for next page button or specific target page number
    if (
      doc.querySelector(
        '.s-pagination-next:not(.s-pagination-disabled):not([aria-disabled="true"]), a[href*="page=' +
          targetPage +
          '&"], a[href$="page=' +
          targetPage +
          '"]'
      )
    ) {
      return true;
    }

    // 3. Mobile selectors for next page (<ul class="a-pagination"><li class="a-last"><a>...</a></li>)
    var mobileNext = doc.querySelector(
      'li.a-last:not(.a-disabled) a, .a-pagination .a-last:not(.a-disabled) a, div[widgetid="pagination-button"] li.a-last:not(.a-disabled) a'
    );
    if (mobileNext) {
      return true;
    }

    // 4. Mobile ref markers for targetPage specifically (avoid matching Previous page links)
    if (
      doc.querySelector(
        'a[href*="ref=is_pp_' + targetPage + '"], a[href*="ref=sr_pg_' + targetPage + '"]'
      )
    ) {
      return true;
    }

    // 5. Generic next link with aria-label or class
    if (doc.querySelector('a[aria-label*="Next" i]:not([aria-disabled="true"]), a.a-last:not(.a-disabled)')) {
      return true;
    }

    // 6. Heuristic: if current page returned a full page of results (>= 12 cards) and no terminal indicator
    if (typeof totalCards === 'number' && totalCards >= 12) {
      return true;
    }

    return false;
  }

  // Parse HTML page from Amazon Now Global Search (/s?i=amazontez)
  function parseHtmlSearchPage(htmlText) {
    var doc = new DOMParser().parseFromString(htmlText, 'text/html');
    var cards = doc.querySelectorAll('div[data-asin]:not([data-asin=""])[data-component-type="s-search-result"]');
    if (!cards || cards.length === 0) {
      cards = doc.querySelectorAll('div[data-asin]:not([data-asin=""])');
    }
    var parsed = [];
    var seenInPage = {};

    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      var asin = card.getAttribute('data-asin');
      if (!asin || seenInPage[asin]) continue;

      // Skip sponsored cards
      if (card.querySelector('.puis-sponsored-label-text, [data-component-type="sp-sponsored-result"]')) {
        continue;
      }

      var titleEl = card.querySelector('h2 span, h2 a span, h2, [data-cy="title-recipe"]');
      if (!titleEl) continue;
      var title = titleEl.textContent.trim();
      if (!title) continue;

      var offerEl = card.querySelector('[data-csa-c-price-to-pay][data-csa-c-strike-through-price]') || card.querySelector('[data-csa-c-price-to-pay]');
      var bp = null;
      var lp = null;

      if (offerEl) {
        var bpAttr = offerEl.getAttribute('data-csa-c-price-to-pay');
        var lpAttr = offerEl.getAttribute('data-csa-c-strike-through-price');
        bp = parsePrice(bpAttr);
        lp = parsePrice(lpAttr);
      }

      if (bp === null || isNaN(bp)) {
        var priceTextEl = card.querySelector('.a-price:not([data-a-strike]) .a-offscreen');
        if (priceTextEl) bp = parsePrice(priceTextEl.textContent);
      }
      if (lp === null || isNaN(lp)) {
        var mrpTextEl = card.querySelector('.a-price[data-a-strike] .a-offscreen');
        if (mrpTextEl) lp = parsePrice(mrpTextEl.textContent);
      }

      if (bp === null || isNaN(bp)) continue;
      if (lp === null || isNaN(lp)) lp = bp;

      var disc = lp > bp ? Math.round(((lp - bp) / lp) * 100) : 0;
      if (!disc) {
        var discTextMatch = card.textContent.match(/\((\d+)%\s*off\)/i);
        if (discTextMatch) disc = parseInt(discTextMatch[1], 10);
      }

      var imgEl = card.querySelector('img.s-image');
      var img = imgEl ? (imgEl.getAttribute('src') || '') : '';

      var hintEl = card.querySelector('[data-wdg]');
      var wdgAttr = hintEl ? (hintEl.getAttribute('data-wdg') || '') : '';
      var cat = inferCategory(title, wdgAttr);

      seenInPage[asin] = true;
      parsed.push({
        t: title,
        a: asin,
        bp: bp,
        lp: lp,
        d: disc,
        img: img,
        pz: '',
        b: extractBrand(title, null),
        c: [cat]
      });
    }

    return {
      items: parsed,
      totalCards: (cards && cards.length) || parsed.length
    };
  }

  // Open Results Tab with Full Grid & Filtering
  function openResultsTab(pageTitle, items, targetTab) {
    items.sort(function (a, b) {
      return b.d - a.d;
    });

    var itemsJson = JSON.stringify(items).replace(/<\/script>/gi, '<\\/script>');
    var safeTitle = esc(pageTitle);

    var html = [
      '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">',
      '<meta name="viewport" content="width=device-width,initial-scale=1">',
      '<title>' + safeTitle + ' — ' + items.length + ' Deals</title>',
      '<style>',
      '*{box-sizing:border-box;margin:0;padding:0}',
      'body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#f4f6f8;color:#1a1a1a;padding:12px}',
      '.header{background:#fff;padding:14px 16px;border-radius:8px;margin-bottom:12px;box-shadow:0 1px 3px rgba(0,0,0,.08);display:flex;flex-direction:column;gap:10px}',
      '.header-top{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}',
      '.header-title{font-size:16px;font-weight:700;color:#0f1111}',
      '.header-badge{background:#e8f0fe;color:#1a73e8;font-weight:600;font-size:12px;padding:4px 10px;border-radius:14px;white-space:nowrap}',
      '.controls{display:flex;flex-wrap:wrap;align-items:center;gap:10px}',
      '.search-wrap{flex:2;min-width:180px}',
      '.search-wrap input{width:100%;padding:8px 12px;border:1px solid #d0d7de;border-radius:6px;font-size:13px;outline:none;background:#f9f9f9;font-family:inherit;transition:border-color .15s,background .15s}',
      '.search-wrap input:focus{border-color:#1a73e8;background:#fff}',
      '.filter-wrap,.sort-wrap{display:flex;align-items:center;gap:6px;flex:1;min-width:140px}',
      '.filter-label,.sort-label{font-size:12px;font-weight:600;color:#555;white-space:nowrap}',
      '.filter-wrap select,.sort-wrap select{width:100%;padding:8px 10px;border:1px solid #d0d7de;border-radius:6px;font-size:13px;background:#fff;color:#111;outline:none;cursor:pointer;font-family:inherit}',
      '.filter-wrap select:focus,.sort-wrap select:focus{border-color:#1a73e8}',
      '.hidden-dd-wrap{position:relative;flex:0 0 auto}',
      '.hidden-dd-btn{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:8px 10px;border:1px solid #d8b4fe;border-radius:6px;background:#faf5ff;font-size:12.5px;font-weight:700;color:#6b21a8;cursor:pointer;user-select:none;white-space:nowrap;font-family:inherit;transition:background .15s,border-color .15s,color .15s}',
      '.hidden-dd-btn:hover{background:#f3e8ff;border-color:#c084fc}',
      '.hidden-dd-btn.inactive{background:#f8fafc;border-color:#d0d7de;color:#475569}',
      '.hidden-dd-badge{font-size:11px;font-weight:700;background:#e9d5ff;color:#581c87;padding:1px 6px;border-radius:10px}',
      '.hidden-dd-btn.inactive .hidden-dd-badge{background:#e2e8f0;color:#475569}',
      '.hidden-dd-menu{display:none;position:absolute;top:calc(100% + 4px);right:0;min-width:250px;max-width:calc(100vw - 24px);background:#fff;border:1px solid #d8b4fe;border-radius:8px;box-shadow:0 10px 25px rgba(88,28,135,.15);z-index:50;padding:8px}',
      '.hidden-dd-menu.open{display:block}',
      '.hidden-dd-hdr{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:2px 4px 6px;margin-bottom:4px;border-bottom:1px solid #f3e8ff;font-size:11px;font-weight:700;color:#6b21a8}',
      '.hidden-dd-actions{display:flex;gap:8px}',
      '.hidden-dd-actions button{background:none;border:none;color:#7e22ce;font-size:11px;font-weight:700;cursor:pointer;padding:0;font-family:inherit}',
      '.hidden-dd-actions button:hover{text-decoration:underline}',
      '.hidden-dd-list{display:flex;flex-direction:column;gap:2px;max-height:260px;overflow-y:auto}',
      '.hidden-dd-item{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 6px;border-radius:5px;cursor:pointer;font-size:12.5px;color:#1e293b;user-select:none}',
      '.hidden-dd-item:hover{background:#faf5ff}',
      '.hidden-dd-item-left{display:flex;align-items:center;gap:7px}',
      '.hidden-dd-item input{width:14px;height:14px;accent-color:#7e22ce;cursor:pointer;flex-shrink:0}',
      '.hidden-dd-item-cnt{font-size:11px;color:#64748b;font-weight:600}',
      '.grid{display:grid;grid-template-columns:repeat(5,1fr);gap:10px}',
      '@media(max-width:1024px){.grid{grid-template-columns:repeat(4,1fr);gap:8px}}',
      '@media(max-width:768px){',
      'body{padding:8px}',
      '.header{padding:10px 12px;margin-bottom:8px;gap:8px}',
      '.header-title{font-size:14px}',
      '.controls{flex-direction:column;align-items:stretch;gap:6px}',
      '.search-wrap{min-width:100%}',
      '.search-wrap input{padding:8px 10px;font-size:12px}',
      '.filter-wrap,.sort-wrap{min-width:100%;justify-content:space-between}',
      '.filter-wrap select,.sort-wrap select{flex:1;padding:7px 10px;font-size:12px}',
      '.hidden-dd-wrap{width:100%}',
      '.hidden-dd-btn{width:100%;padding:7px 10px;font-size:12px}',
      '.hidden-dd-menu{left:0;right:0;width:100%;min-width:0}',
      '.grid{grid-template-columns:repeat(3,1fr);gap:6px}',
      '}',
      '.card{display:flex;flex-direction:column;background:#fff;border-radius:8px;border:1px solid #e2e8f0;overflow:hidden;text-decoration:none;color:inherit;position:relative;transition:transform .15s,box-shadow .15s;cursor:pointer}',
      '.card:hover{transform:translateY(-2px);box-shadow:0 4px 14px rgba(0,0,0,.12);border-color:#cbd5e1}',
      '.img-wrap{width:100%;height:140px;background:#fafafa;position:relative;display:flex;align-items:center;justify-content:center;padding:8px;overflow:hidden}',
      '@media(max-width:768px){.img-wrap{height:105px;padding:4px}}',
      '.img-wrap img{max-width:100%;max-height:100%;object-fit:contain}',
      '.discount-badge{position:absolute;top:6px;left:6px;background:#058552;color:#fff;border-radius:4px;box-shadow:0 2px 5px rgba(5,133,82,.35);z-index:2;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:3px 6px;text-align:center;line-height:1}',
      '.disc-pct{font-size:12px;font-weight:800;letter-spacing:-0.2px}',
      '.disc-off{font-size:9px;font-weight:700;margin-top:1px;letter-spacing:0.2px;opacity:.95}',
      '@media(max-width:768px){',
      '.discount-badge{top:4px;left:4px;padding:2px 5px}',
      '.disc-pct{font-size:10px}',
      '.disc-off{font-size:8px}',
      '}',
      '.card-body{padding:8px 10px 10px;display:flex;flex-direction:column;flex:1;justify-content:space-between;gap:6px}',
      '@media(max-width:768px){.card-body{padding:6px 6px 8px;gap:4px}}',
      '.brand-name{font-size:10px;font-weight:700;color:#565959;text-transform:uppercase;letter-spacing:0.3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '@media(max-width:768px){.brand-name{font-size:9px}}',
      '.title{font-size:12px;font-weight:600;line-height:1.35;color:#0f1111;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word;min-height:32px}',
      '@media(max-width:768px){.title{font-size:11px;line-height:1.25;min-height:28px}}',
      '.pack-size{font-size:11px;color:#565959;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '@media(max-width:768px){.pack-size{font-size:10px}}',
      '.price-wrap{margin-top:auto;display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 6px}',
      '.price{font-size:15px;font-weight:700;color:#0f1111}',
      '@media(max-width:768px){.price{font-size:13px}}',
      '.mrp{font-size:11px;color:#565959;text-decoration:line-through}',
      '@media(max-width:768px){.mrp{font-size:10px}}',
      '.no-results{text-align:center;padding:40px 20px;color:#666;font-size:14px;background:#fff;border-radius:8px;border:1px solid #e2e8f0}',
      '</style></head><body>',
      '<div class="header">',
      '<div class="header-top">',
      '<div class="header-title">' + safeTitle + '</div>',
      '<div class="header-badge" id="countBadge">' + items.length + ' items</div>',
      '</div>',
      '<div class="controls">',
      '<div class="search-wrap"><input type="search" id="searchInput" placeholder="Search deals..." autocomplete="off"></div>',
      '<div class="filter-wrap" id="brandSelectWrap" style="display:none"><span class="filter-label">Brand:</span><select id="brandSelect"><option value="">All Brands</option></select></div>',
      '<div class="filter-wrap" id="priceSelectWrap"><span class="filter-label">Price:</span><select id="priceSelect"><option value="">All Prices</option><option value="0-50">Under ₹50</option><option value="50-100">₹50 – ₹100</option><option value="100-200">₹100 – ₹200</option><option value="200-500">₹200 – ₹500</option><option value="500+">Above ₹500</option></select></div>',
      '<div class="sort-wrap"><span class="sort-label">Sort:</span><select id="sortSelect"><option value="discount-desc" selected>Discount: High to Low</option><option value="price-asc">Price: Low to High</option><option value="price-desc">Price: High to Low</option><option value="title-asc">Title: A to Z</option></select></div>',
      '<div class="hidden-dd-wrap" id="hiddenDdWrap">' +
        '<button type="button" class="hidden-dd-btn" id="hiddenDdBtn" aria-expanded="false">' +
          '<span>Hidden Items</span>' +
          '<span style="display:flex;align-items:center;gap:4px"><span class="hidden-dd-badge" id="hiddenDdBadge">0</span><span>&#9662;</span></span>' +
        '</button>' +
        '<div class="hidden-dd-menu" id="hiddenDdMenu">' +
          '<div class="hidden-dd-hdr"><span>Hide &lt;95% off</span><span class="hidden-dd-actions"><button type="button" id="hiddenAllBtn">All</button><button type="button" id="hiddenNoneBtn">None</button></span></div>' +
          '<div class="hidden-dd-list" id="hiddenDdList"></div>' +
        '</div>' +
      '</div>',
      '</div>',
      '</div>',
      '<div id="grid" class="grid"></div>',
      '<div id="noResults" class="no-results" style="display:none">No matching items found</div>',
      '<script>',
      'var rawItems = ' + itemsJson + ';',
      'var HIDDEN_MIN_SHOW_DISCOUNT = 95;',
      'var HIDDEN_KEYWORDS = [',
      '  { id: "string-lights", label: "String Lights", re: /\\b(string\\s+(?:fairy\\s+)?lights?|fairy\\s+lights?)\\b/i },',
      '  { id: "rakhi", label: "Rakhi", re: /\\b(rakhi(?:s)?|rakhee(?:s)?|raakhee(?:s)?|raksha\\s*bandhan|rakshasutra|lumba)\\b/i },',
      '  { id: "bracelet", label: "Bracelet", re: /\\b(bracelets?)\\b/i },',
      '  { id: "pooja", label: "Pooja", re: /\\b(pooja|puja)\\b/i },',
      '  { id: "cow-dung", label: "Cow Dung", re: /\\b(cow[- ]?dung|cowdung)\\b/i },',
      '  { id: "shagun", label: "Shagun", re: /\\b(shagun)\\b/i },',
      '  { id: "mehendi", label: "Mehendi", re: /\\b(mehendi|mehndi)\\b/i },',
      '  { id: "thread", label: "Thread", re: /\\b(threads?)\\b/i },',
      '  { id: "karwa", label: "Karwa", re: /\\b(karwa|karva)\\b/i }',
      '];',
      'var activeHiddenState = {};',
      'var hiddenKwCounts = {};',
      'HIDDEN_KEYWORDS.forEach(function(kw){ activeHiddenState[kw.id] = true; hiddenKwCounts[kw.id] = 0; });',
      'rawItems.forEach(function(it){',
      '  if(!it || !it.t || it.d >= HIDDEN_MIN_SHOW_DISCOUNT) return;',
      '  HIDDEN_KEYWORDS.forEach(function(kw){ if(kw.re.test(it.t)) hiddenKwCounts[kw.id]++; });',
      '});',
      'function isHiddenClutterItem(it){',
      '  if(!it || !it.t || it.d >= HIDDEN_MIN_SHOW_DISCOUNT) return false;',
      '  for(var i=0;i<HIDDEN_KEYWORDS.length;i++){',
      '    var kw = HIDDEN_KEYWORDS[i];',
      '    if(activeHiddenState[kw.id] && kw.re.test(it.t)) return true;',
      '  }',
      '  return false;',
      '}',
      'var hiddenDdWrap = document.getElementById("hiddenDdWrap");',
      'var hiddenDdBtn = document.getElementById("hiddenDdBtn");',
      'var hiddenDdMenu = document.getElementById("hiddenDdMenu");',
      'var hiddenDdList = document.getElementById("hiddenDdList");',
      'var hiddenCheckboxes = {};',
      'HIDDEN_KEYWORDS.forEach(function(kw){',
      '  var lbl = document.createElement("label");',
      '  lbl.className = "hidden-dd-item";',
      '  var left = document.createElement("span");',
      '  left.className = "hidden-dd-item-left";',
      '  var chk = document.createElement("input");',
      '  chk.type = "checkbox";',
      '  chk.checked = true;',
      '  chk.addEventListener("change", function(){ activeHiddenState[kw.id] = chk.checked; update(); });',
      '  hiddenCheckboxes[kw.id] = chk;',
      '  var txt = document.createElement("span");',
      '  txt.textContent = kw.label;',
      '  left.appendChild(chk);',
      '  left.appendChild(txt);',
      '  var cnt = document.createElement("span");',
      '  cnt.className = "hidden-dd-item-cnt";',
      '  cnt.textContent = hiddenKwCounts[kw.id];',
      '  lbl.appendChild(left);',
      '  lbl.appendChild(cnt);',
      '  hiddenDdList.appendChild(lbl);',
      '});',
      'hiddenDdBtn.addEventListener("click", function(e){',
      '  e.stopPropagation();',
      '  var open = hiddenDdMenu.classList.toggle("open");',
      '  hiddenDdBtn.setAttribute("aria-expanded", open ? "true" : "false");',
      '});',
      'hiddenDdMenu.addEventListener("click", function(e){ e.stopPropagation(); });',
      'document.addEventListener("click", function(){',
      '  if(hiddenDdMenu.classList.contains("open")){',
      '    hiddenDdMenu.classList.remove("open");',
      '    hiddenDdBtn.setAttribute("aria-expanded", "false");',
      '  }',
      '});',
      'document.getElementById("hiddenAllBtn").addEventListener("click", function(){',
      '  HIDDEN_KEYWORDS.forEach(function(kw){ activeHiddenState[kw.id] = true; hiddenCheckboxes[kw.id].checked = true; });',
      '  update();',
      '});',
      'document.getElementById("hiddenNoneBtn").addEventListener("click", function(){',
      '  HIDDEN_KEYWORDS.forEach(function(kw){ activeHiddenState[kw.id] = false; hiddenCheckboxes[kw.id].checked = false; });',
      '  update();',
      '});',
      'function esc(s){return (s||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");}',
      'var brandCounts = {};',
      'rawItems.forEach(function(it){if(it.b){brandCounts[it.b]=(brandCounts[it.b]||0)+1;}});',
      'var brands = Object.keys(brandCounts).sort(function(a,b){return a.localeCompare(b,undefined,{sensitivity:"base"});});',
      'var brandWrap = document.getElementById("brandSelectWrap");',
      'var brandSel = document.getElementById("brandSelect");',
      'if(brands.length > 0){',
      '  brandWrap.style.display = "flex";',
      '  brands.forEach(function(b){',
      '    var opt = document.createElement("option");',
      '    opt.value = b;',
      '    opt.textContent = b + " (" + brandCounts[b] + ")";',
      '    brandSel.appendChild(opt);',
      '  });',
      '}',
      'function render(list){',
      '  var g = document.getElementById("grid");',
      '  var nr = document.getElementById("noResults");',
      '  if(!list.length){ g.innerHTML=""; nr.style.display="block"; return; }',
      '  nr.style.display="none";',
      '  g.innerHTML = list.map(function(e){',
      '    var st = esc(e.t);',
      '    var discBadge = e.d ? (\'<div class="discount-badge"><span class="disc-pct">\' + e.d + \'%</span><span class="disc-off">Off</span></div>\') : "";',
      '    var brandEl = e.b ? (\'<div class="brand-name">\' + esc(e.b) + \'</div>\') : "";',
      '    var packEl = e.pz ? (\'<div class="pack-size">\' + esc(e.pz) + \'</div>\') : "";',
      '    var priceEl = e.bp !== null ? (\'<span class="price">₹\' + e.bp + \'</span>\') : "";',
      '    var mrpEl = (e.lp && e.lp !== e.bp) ? (\'<span class="mrp">₹\' + e.lp + \'</span>\') : "";',
      '    return \'<a class="card" href="https://www.amazon.in/dp/\' + esc(e.a) + \'" target="_blank" rel="noopener">\' +',
      '      \'<div class="img-wrap">\' + discBadge + \'<img src="\' + esc(e.img) + \'" loading="lazy" onerror="this.remove()"></div>\' +',
      '      \'<div class="card-body">\' + brandEl + \'<div class="title" title="\' + st + \'">\' + st + \'</div>\' + packEl +',
      '      \'<div class="price-wrap">\' + priceEl + mrpEl + \'</div></div></a>\';',
      '  }).join("");',
      '}',
      'function update(){',
      '  var q = (document.getElementById("searchInput").value || "").trim().toLowerCase();',
      '  var sm = document.getElementById("sortSelect").value;',
      '  var selBrand = brandSel.value;',
      '  var selPrice = document.getElementById("priceSelect").value;',
      '  var hiddenClutterCount = 0;',
      '  var list = rawItems.filter(function(it){',
      '    if(q && (!it.t || it.t.toLowerCase().indexOf(q)===-1) && (!it.b || it.b.toLowerCase().indexOf(q)===-1)) return false;',
      '    if(selBrand && it.b !== selBrand) return false;',
      '    if(selPrice){',
      '      if(it.bp === null || it.bp === undefined) return false;',
      '      if(selPrice === "0-50" && !(it.bp <= 50)) return false;',
      '      if(selPrice === "50-100" && !(it.bp > 50 && it.bp <= 100)) return false;',
      '      if(selPrice === "100-200" && !(it.bp > 100 && it.bp <= 200)) return false;',
      '      if(selPrice === "200-500" && !(it.bp > 200 && it.bp <= 500)) return false;',
      '      if(selPrice === "500+" && !(it.bp > 500)) return false;',
      '    }',
      '    if(isHiddenClutterItem(it)){',
      '      hiddenClutterCount++;',
      '      return false;',
      '    }',
      '    return true;',
      '  });',
      '  if(sm === "discount-desc"){ list.sort(function(a,b){ return b.d - a.d; }); }',
      '  else if(sm === "price-asc"){ list.sort(function(a,b){ return ((a.bp===null||a.bp===undefined)?1e9:a.bp) - ((b.bp===null||b.bp===undefined)?1e9:b.bp); }); }',
      '  else if(sm === "price-desc"){ list.sort(function(a,b){ return ((b.bp===null||b.bp===undefined)?-1:b.bp) - ((a.bp===null||a.bp===undefined)?-1:a.bp); }); }',
      '  else if(sm === "title-asc"){ list.sort(function(a,b){ return (a.t||"").localeCompare(b.t||""); }); }',
      '  render(list);',
      '  var activeKwCount = HIDDEN_KEYWORDS.filter(function(kw){ return activeHiddenState[kw.id]; }).length;',
      '  hiddenDdBtn.classList.toggle("inactive", activeKwCount === 0);',
      '  var hcBadge = document.getElementById("hiddenDdBadge");',
      '  hcBadge.textContent = hiddenClutterCount > 0 ? ("-" + hiddenClutterCount) : (activeKwCount + "/" + HIDDEN_KEYWORDS.length);',
      '  var cb = document.getElementById("countBadge");',
      '  var isFiltered = q || selBrand || selPrice || hiddenClutterCount > 0;',
      '  cb.textContent = isFiltered ? (list.length + " of " + rawItems.length + " items") : (list.length + " items");',
      '}',
      'document.getElementById("searchInput").addEventListener("input", update);',
      'document.getElementById("sortSelect").addEventListener("change", update);',
      'document.getElementById("priceSelect").addEventListener("change", update);',
      'brandSel.addEventListener("change", update);',
      'update();',
      '<' + '/script></body></html>'
    ].join('\n');

    var tab = (targetTab && !targetTab.closed) ? targetTab : window.open('', '_blank');
    if (tab) {
      tab.document.open();
      tab.document.write(html);
      tab.document.close();
    } else {
      alert('Popup blocked! Please allow popups for Amazon to view deals.');
    }
  }
  // Create UI Root Container
  var root = document.createElement('div');
  root.id = '__aznowFab';
  root.style.cssText =
    'position:fixed;bottom:16px;right:16px;z-index:9999999;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;';

  // Popup Menu Panel
  var panel = document.createElement('div');
  panel.style.cssText =
    'display:flex;flex-direction:column;margin-bottom:10px;background:#ffffff;padding:14px;border-radius:12px;border:1px solid #d0d7de;box-shadow:0 12px 32px rgba(0,0,0,0.18),0 2px 6px rgba(0,0,0,0.08);width:360px;max-width:calc(100vw - 28px);height:86vh;max-height:720px;min-height:500px;box-sizing:border-box;';

  // Header inside Popup
  var hdr = document.createElement('div');
  hdr.style.cssText =
    'display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #e2e8f0;padding-bottom:10px;margin-bottom:10px;';
  hdr.innerHTML =
    '<div style="display:flex;align-items:center;gap:6px;"><span style="font-size:16px;">⚡</span><span style="font-weight:700;font-size:14px;color:#0f1111;">Amazon Now Deals</span></div><div id="__aznowClose" style="cursor:pointer;font-size:18px;color:#64748b;width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;line-height:1;transition:background .15s;">✕</div>';
  panel.appendChild(hdr);

  // Section 0: Discount Filter Pills (10%, 25%, 35%, 50%, 60%, 70%)
  // Section 0: Side-by-Side Discount & Price Range Controls Row
  var filterRow = document.createElement('div');
  filterRow.style.cssText = 'display:flex;gap:8px;margin-bottom:10px;';

  // Left Column: Min Discount Dropdown
  var discCol = document.createElement('div');
  discCol.style.cssText = 'flex:1;display:flex;flex-direction:column;gap:4px;';
  var discLabel = document.createElement('div');
  discLabel.textContent = 'Min Discount';
  discLabel.style.cssText = 'font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:0.5px;';
  var discSelect = document.createElement('select');
  discSelect.id = '__aznowDiscSelect';
  discSelect.style.cssText =
    'width:100%;padding:7px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;font-weight:700;color:#0f1111;background:#f8fafc;outline:none;cursor:pointer;font-family:inherit;box-sizing:border-box;';

  discountPillsData.forEach(function (d) {
    var opt = document.createElement('option');
    opt.value = d.pct;
    opt.textContent = d.label + '+ Off';
    discSelect.appendChild(opt);
  });
  discSelect.value = String(selectedMinDiscount);
  discCol.appendChild(discLabel);
  discCol.appendChild(discSelect);

  // Right Column: Price Range Dropdown
  var priceCol = document.createElement('div');
  priceCol.style.cssText = 'flex:1;display:flex;flex-direction:column;gap:4px;';
  var priceLabel = document.createElement('div');
  priceLabel.textContent = 'Price Range';
  priceLabel.style.cssText = 'font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:0.5px;';
  var priceSelect = document.createElement('select');
  priceSelect.id = '__aznowPriceSelect';
  priceSelect.style.cssText =
    'width:100%;padding:7px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;font-weight:700;color:#0f1111;background:#f8fafc;outline:none;cursor:pointer;font-family:inherit;box-sizing:border-box;';
  priceCol.appendChild(priceLabel);
  priceCol.appendChild(priceSelect);

  filterRow.appendChild(discCol);
  filterRow.appendChild(priceCol);
  panel.appendChild(filterRow);

  // Global Deals Fetch Button
  var globalBtn = document.createElement('button');
  globalBtn.style.cssText =
    'width:100%;padding:10px 12px;margin-bottom:10px;background:#058552;border:1px solid #046c42;border-radius:8px;font-size:12.5px;font-weight:700;color:#ffffff;cursor:pointer;text-align:center;box-shadow:0 2px 6px rgba(5,133,82,0.25);transition:all .15s;touch-action:manipulation;';
  panel.appendChild(globalBtn);

  var quickKwHdr = null;
  var selectedPriceFacets = ['0-5000'];

  function getSelectedPriceDisplay() {
    var val = priceSelect.value;
    for (var i = 0; i < priceSelect.options.length; i++) {
      if (priceSelect.options[i].value === val) {
        return priceSelect.options[i].text.replace(/\s*\(.*?\)/, '').trim();
      }
    }
    return 'Deals';
  }

  function updateGlobalButtonUI() {
    var pLabel = getSelectedPriceDisplay();
    globalBtn.textContent = '🔥 Fetch Deals (' + selectedMinDiscount + '%+ Off | ' + pLabel + ')';
    if (quickKwHdr) {
      quickKwHdr.textContent = '⚡ Quick Keywords (' + selectedMinDiscount + '%+ Off)';
    }
  }

  function populatePriceDropdown() {
    var curVal = priceSelect.value || '0-5000';
    priceSelect.innerHTML = '';
    var opts = [
      { label: 'Under ₹50', val: '0-5000' },
      { label: '₹50 – ₹100', val: '5000-10000' },
      { label: '₹100 – ₹200', val: '10000-20000' },
      { label: '₹200 – ₹500', val: '20000-50000' },
      { label: 'Above ₹500', val: '50000-' }
    ];

    opts.forEach(function (o) {
      var opt = document.createElement('option');
      opt.value = o.val;
      opt.textContent = o.label;
      priceSelect.appendChild(opt);
    });

    // Preserve previously selected price if valid, else default to Under ₹50
    var match = opts.some(function (o) { return o.val === curVal; });
    priceSelect.value = match ? curVal : opts[0].val;
    selectedPriceFacets = priceSelect.value.split(',');
    updateGlobalButtonUI();
  }

  discSelect.onchange = function () {
    var pct = parseInt(discSelect.value, 10);
    selectedMinDiscount = pct;
    for (var i = 0; i < discountPillsData.length; i++) {
      if (discountPillsData[i].pct === pct) {
        selectedDiscountNode = discountPillsData[i].node;
        break;
      }
    }
    populatePriceDropdown();
    updateCategoryUI();
  };

  priceSelect.onchange = function () {
    selectedPriceFacets = priceSelect.value.split(',');
    updateGlobalButtonUI();
  };

  // Populate initial price options (defaults to Under ₹50)
  populatePriceDropdown();

    // Tab Navigation (Segmented Switcher)
  var tabNav = document.createElement('div');
  tabNav.style.cssText =
    'display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-bottom:10px;background:#f1f5f9;padding:3px;border-radius:8px;';
  var tabBtnKw = document.createElement('button');
  tabBtnKw.textContent = '🔍 By Keyword';
  tabBtnKw.style.cssText =
    'padding:7px 10px;border-radius:6px;font-size:12px;font-weight:700;cursor:pointer;border:none;background:#2563eb;color:#ffffff;transition:all .15s;touch-action:manipulation;';
  var tabBtnCat = document.createElement('button');
  tabBtnCat.textContent = '📂 By Category';
  tabBtnCat.style.cssText =
    'padding:7px 10px;border-radius:6px;font-size:12px;font-weight:600;cursor:pointer;border:none;background:transparent;color:#64748b;transition:all .15s;touch-action:manipulation;';
  tabNav.appendChild(tabBtnKw);
  tabNav.appendChild(tabBtnCat);
  panel.appendChild(tabNav);

  // Tab 1 Container: By Keyword
  var tabContentKw = document.createElement('div');
  tabContentKw.style.cssText =
    'display:flex;flex-direction:column;gap:10px;flex:1;min-height:0;overflow-y:auto;padding-right:2px;';

  // Keyword Search Input Row
  var searchSec = document.createElement('div');
  searchSec.style.cssText = 'display:flex;flex-direction:column;gap:5px;';
  searchSec.innerHTML =
    '<div style="font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:0.5px;">Search Any Product</div>' +
    '<div style="display:flex;gap:6px;">' +
      '<input type="text" id="__aznowKwInput" placeholder="e.g. atta, rice, sweets..." value="' +
      initialKeyword.replace(/"/g, '&quot;') +
      '" style="flex:1;min-width:0;padding:8px 10px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;outline:none;box-sizing:border-box;font-family:inherit;background:#f8fafc;transition:border-color .15s,background .15s;">' +
      '<button id="__aznowKwBtn" style="padding:8px 14px;background:#ffd814;border:1px solid #fcd200;border-radius:6px;font-size:12px;font-weight:700;color:#0f1111;cursor:not-allowed;text-align:center;box-sizing:border-box;touch-action:manipulation;opacity:0.5;white-space:nowrap;">Search</button>' +
    '</div>';
  tabContentKw.appendChild(searchSec);

  // Quick Keywords Grid
  var quickSec = document.createElement('div');
  quickSec.style.cssText = 'display:flex;flex-direction:column;gap:6px;margin-top:4px;';
  quickKwHdr = document.createElement('div');
  quickKwHdr.style.cssText =
    'font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:0.5px;';
  quickKwHdr.textContent = '⚡ Quick Keywords (' + selectedMinDiscount + '%+ Off)';
  quickSec.appendChild(quickKwHdr);

  var quickGrid = document.createElement('div');
  quickGrid.style.cssText = 'display:grid;grid-template-columns:repeat(2,1fr);gap:6px;';
  var quickKeywords = [
    'Atta', 'Rice', 'Dal', 'Sweets',
    'Cooking Oil', 'Ghee', 'Biscuits', 'Chocolates',
    'Dry Fruits', 'Milk', 'Tea & Coffee', 'Snacks',
    'Detergent', 'Shampoo', 'Soap', 'Diapers'
  ];
  var quickKwButtons = [];

  quickKeywords.forEach(function (kw) {
    var btn = document.createElement('button');
    btn.textContent = kw;
    btn.style.cssText =
      'padding:8px 10px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;font-size:11.5px;font-weight:600;color:#1e293b;cursor:pointer;text-align:center;transition:all .12s;touch-action:manipulation;';
    btn.onmouseover = function () {
      if (!btn.disabled) {
        btn.style.background = '#eff6ff';
        btn.style.borderColor = '#93c5fd';
        btn.style.color = '#1d4ed8';
      }
    };
    btn.onmouseout = function () {
      if (!btn.disabled) {
        btn.style.background = '#f8fafc';
        btn.style.borderColor = '#e2e8f0';
        btn.style.color = '#1e293b';
      }
    };
    btn.onclick = function () {
      handleKeywordSearch(kw);
    };
    quickKwButtons.push(btn);
    quickGrid.appendChild(btn);
  });
  quickSec.appendChild(quickGrid);
  tabContentKw.appendChild(quickSec);
  panel.appendChild(tabContentKw);

  // Tab 2 Container: By Category
  var tabContentCat = document.createElement('div');
  tabContentCat.style.cssText =
    'display:none;flex-direction:column;flex:1;min-height:0;overflow:hidden;';

  // Section Divider inside Category tab
  var divider = document.createElement('div');
  divider.style.cssText =
    'display:flex;align-items:center;justify-content:space-between;padding:0 0 8px;';
  divider.innerHTML =
    '<span style="font-size:10.5px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:0.5px;">Browse Categories</span>' +
    '<span style="font-size:10.5px;font-weight:600;color:#64748b;">Max 3 subcategories</span>';
  tabContentCat.appendChild(divider);

  // Scrollable Category List
  var list = document.createElement('div');
  list.style.cssText =
    'overflow-y:auto;flex:1;min-height:0;padding-right:4px;display:flex;flex-direction:column;gap:6px;margin:0 0 10px;-webkit-overflow-scrolling:touch;';
  tabContentCat.appendChild(list);

  // Footer Action Area inside Category tab
  var footerSec = document.createElement('div');
  footerSec.style.cssText =
    'display:flex;flex-direction:column;gap:8px;padding-top:10px;border-top:1px solid #e2e8f0;background:#fff;';

  var statusRow = document.createElement('div');
  statusRow.style.cssText =
    'display:flex;align-items:center;justify-content:space-between;font-size:11.5px;color:#64748b;';
  statusRow.innerHTML =
    '<span>Selected: <strong id="__aznowSelCount" style="color:#0f1111;">0 / 3</strong></span>' +
    '<span id="__aznowClearBtn" style="color:#ef4444;cursor:pointer;font-weight:600;display:none;">Clear All</span>';
  footerSec.appendChild(statusRow);

  var fetchCatBtn = document.createElement('button');
  fetchCatBtn.style.cssText =
    'display:block;width:100%;padding:10px;background:#f1f5f9;border:1px solid #e2e8f0;border-radius:8px;font-size:12.5px;font-weight:700;color:#94a3b8;cursor:not-allowed;text-align:center;box-sizing:border-box;touch-action:manipulation;transition:all .15s ease;';
  fetchCatBtn.textContent = 'Select up to 3 subcategories';
  fetchCatBtn.disabled = true;
  footerSec.appendChild(fetchCatBtn);
  tabContentCat.appendChild(footerSec);
  panel.appendChild(tabContentCat);

  function switchTab(mode) {
    if (mode === 'kw') {
      tabBtnKw.style.background = '#2563eb';
      tabBtnKw.style.color = '#ffffff';
      tabBtnKw.style.fontWeight = '700';
      tabBtnCat.style.background = 'transparent';
      tabBtnCat.style.color = '#64748b';
      tabBtnCat.style.fontWeight = '600';
      tabContentKw.style.display = 'flex';
      tabContentCat.style.display = 'none';
    } else {
      tabBtnCat.style.background = '#2563eb';
      tabBtnCat.style.color = '#ffffff';
      tabBtnCat.style.fontWeight = '700';
      tabBtnKw.style.background = 'transparent';
      tabBtnKw.style.color = '#64748b';
      tabBtnKw.style.fontWeight = '600';
      tabContentKw.style.display = 'none';
      tabContentCat.style.display = 'flex';
    }
  }

  tabBtnKw.onclick = function () { switchTab('kw'); };
  tabBtnCat.onclick = function () { switchTab('cat'); };

  // Main Floating Button (FAB)
  var fab = document.createElement('button');
  fab.innerHTML = '<span style="margin-right:4px;">⚡</span>Deals';
  fab.style.cssText =
    'background:#ffd814;border:1px solid #fcd200;border-radius:24px;padding:12px 20px;font-size:14px;font-weight:700;color:#0f1111;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,0.18);float:right;touch-action:manipulation;';
  fab.onclick = function () {
    panel.style.display = panel.style.display === 'none' || !panel.style.display ? 'flex' : 'none';
  };

  hdr.querySelector('#__aznowClose').onclick = function () {
    panel.style.display = 'none';
  };

  var kwInput = searchSec.querySelector('#__aznowKwInput');
  var kwBtn = searchSec.querySelector('#__aznowKwBtn');
  var clearBtn = statusRow.querySelector('#__aznowClearBtn');
  var selCount = statusRow.querySelector('#__aznowSelCount');

  var selectedCategories = [];
  var categoryCards = [];
  var subcategoryButtons = [];

  kwInput.onfocus = function () {
    kwInput.style.background = '#fff';
    kwInput.style.borderColor = '#1a73e8';
  };
  kwInput.onblur = function () {
    kwInput.style.background = '#f8fafc';
    kwInput.style.borderColor = '#cbd5e1';
  };

  // Dynamic state updater for Keyword Search Button
  function updateSearchUI() {
    var val = (kwInput.value || '').trim();
    if (val.length > 0) {
      kwBtn.disabled = false;
      kwBtn.style.opacity = '1';
      kwBtn.style.cursor = 'pointer';
      var preview = val.length > 10 ? val.slice(0, 10) + '...' : val;
      kwBtn.textContent = 'Search "' + preview + '" (' + selectedMinDiscount + '%+)';
    } else {
      kwBtn.disabled = true;
      kwBtn.style.opacity = '0.5';
      kwBtn.style.cursor = 'not-allowed';
      kwBtn.textContent = 'Search (' + selectedMinDiscount + '%+)';
    }
  }

  kwInput.addEventListener('input', updateSearchUI);
  updateSearchUI();

  // Dynamic state updater for Subcategory and Category UI
  function updateCategoryUI() {
    updateSearchUI();
    subcategoryButtons.forEach(function (btn) {
      var isSelected = selectedCategories.some(function (item) {
        return item.nodeId === btn.__nodeId;
      });
      if (isSelected) {
        btn.style.background = '#eff6ff';
        btn.style.borderColor = '#3b82f6';
        btn.style.color = '#1d4ed8';
        btn.style.fontWeight = '600';
        btn.querySelector('.chk').innerHTML =
          '<span style="display:inline-flex;align-items:center;justify-content:center;width:17px;height:17px;border-radius:4px;background:#2563eb;color:#fff;font-size:10.5px;font-weight:700;">✓</span>';
      } else {
        btn.style.background = '#ffffff';
        btn.style.borderColor = '#e2e8f0';
        btn.style.color = '#334155';
        btn.style.fontWeight = '400';
        btn.querySelector('.chk').innerHTML =
          '<span style="display:inline-block;width:15px;height:15px;border-radius:4px;border:1.5px solid #cbd5e1;background:#fff;box-sizing:border-box;"></span>';
      }
    });

    categoryCards.forEach(function (cardObj) {
      var group = cardObj.catGroup;
      var selectedInGroup = selectedCategories.filter(function (it) {
        return it.parentCat === group.name;
      }).length;
      if (selectedInGroup > 0) {
        cardObj.countBadge.style.display = 'inline-block';
        cardObj.countBadge.textContent = selectedInGroup;
        cardObj.header.style.color = '#1d4ed8';
      } else {
        cardObj.countBadge.style.display = 'none';
        cardObj.header.style.color = '#1e293b';
      }
    });

    selCount.textContent = selectedCategories.length + ' selected';
    clearBtn.style.display = selectedCategories.length > 0 ? 'inline' : 'none';

    if (selectedCategories.length === 0) {
      fetchCatBtn.disabled = true;
      fetchCatBtn.style.background = '#f1f5f9';
      fetchCatBtn.style.borderColor = '#e2e8f0';
      fetchCatBtn.style.color = '#94a3b8';
      fetchCatBtn.style.cursor = 'not-allowed';
      fetchCatBtn.style.boxShadow = 'none';
      fetchCatBtn.textContent = 'Select subcategories to fetch';
    } else {
      fetchCatBtn.disabled = false;
      fetchCatBtn.style.background = '#ffd814';
      fetchCatBtn.style.borderColor = '#fcd200';
      fetchCatBtn.style.color = '#0f1111';
      fetchCatBtn.style.cursor = 'pointer';
      fetchCatBtn.style.boxShadow = '0 2px 6px rgba(252,210,0,0.35)';
      fetchCatBtn.textContent =
        '🔥 Fetch ' +
        selectedCategories.length +
        ' Subcategories →';
    }
  }

  clearBtn.onclick = function () {
    selectedCategories = [];
    updateCategoryUI();
  };

  // Populate UI with Categories & Subcategories
  categoriesData.forEach(function (catGroup) {
    var catCard = document.createElement('div');
    catCard.style.cssText =
      'display:flex;flex-direction:column;border:1px solid #e2e8f0;border-radius:8px;background:#fff;transition:border-color .15s;box-sizing:border-box;';

    var catHeader = document.createElement('button');
    catHeader.style.cssText =
      'display:flex;align-items:center;justify-content:space-between;padding:10px 12px;background:#f8fafc;border:none;border-radius:7px;cursor:pointer;font-size:12.5px;font-weight:600;color:#1e293b;text-align:left;user-select:none;touch-action:manipulation;width:100%;box-sizing:border-box;transition:background .15s;';

    var titleSpan = document.createElement('span');
    titleSpan.style.cssText = 'display:flex;align-items:center;gap:6px;';
    titleSpan.innerHTML =
      '<span style="font-size:14px;">' +
      (catGroup.icon || '📦') +
      '</span><span>' +
      catGroup.name +
      '</span>';

    var rightArea = document.createElement('div');
    rightArea.style.cssText = 'display:flex;align-items:center;gap:6px;';

    var countBadge = document.createElement('span');
    countBadge.style.cssText =
      'display:none;background:#2563eb;color:#fff;font-size:10.5px;font-weight:700;padding:1px 7px;border-radius:10px;line-height:1.3;';

    var arrowSpan = document.createElement('span');
    arrowSpan.style.cssText = 'color:#94a3b8;font-size:11px;font-weight:700;';
    arrowSpan.textContent = '▸';

    rightArea.appendChild(countBadge);
    rightArea.appendChild(arrowSpan);
    catHeader.appendChild(titleSpan);
    catHeader.appendChild(rightArea);

    var subsContainer = document.createElement('div');
    subsContainer.style.cssText =
      'display:none;flex-direction:column;gap:4px;padding:8px 10px 10px;background:#fcfcfd;border-top:1px solid #f1f5f9;border-bottom-left-radius:7px;border-bottom-right-radius:7px;box-sizing:border-box;';

    var cardObj = {
      card: catCard,
      header: catHeader,
      container: subsContainer,
      arrow: arrowSpan,
      countBadge: countBadge,
      catGroup: catGroup
    };
    categoryCards.push(cardObj);

    var catActionsRow = document.createElement('div');
    catActionsRow.style.cssText =
      'display:flex;justify-content:space-between;align-items:center;padding:4px 2px 6px;border-bottom:1px solid #f1f5f9;margin-bottom:4px;';
    catActionsRow.innerHTML =
      '<span style="font-size:11px;color:#64748b;font-weight:600;">' + catGroup.subs.length + ' Subcategories</span>' +
      '<div style="display:flex;gap:8px;font-size:11px;">' +
        '<button type="button" class="__azSelAll" style="background:none;border:none;color:#2563eb;font-weight:700;cursor:pointer;padding:0;">Select All</button>' +
        '<span style="color:#cbd5e1">|</span>' +
        '<button type="button" class="__azClearAll" style="background:none;border:none;color:#ef4444;font-weight:600;cursor:pointer;padding:0;">Clear</button>' +
      '</div>';
    subsContainer.appendChild(catActionsRow);

    catActionsRow.querySelector('.__azSelAll').onclick = function () {
      catGroup.subs.forEach(function (sub) {
        var subName = sub[0];
        var subNode = sub[1];
        if (!selectedCategories.some(function (it) { return it.nodeId === subNode; })) {
          selectedCategories.push({ name: subName, nodeId: subNode, parentCat: catGroup.name });
        }
      });
      updateCategoryUI();
    };

    catActionsRow.querySelector('.__azClearAll').onclick = function () {
      selectedCategories = selectedCategories.filter(function (it) {
        return it.parentCat !== catGroup.name;
      });
      updateCategoryUI();
    };

    catHeader.onclick = function () {
      var isOpen = subsContainer.style.display === 'flex';
      if (isOpen) {
        subsContainer.style.display = 'none';
        arrowSpan.textContent = '▸';
        catHeader.style.borderRadius = '7px';
        catCard.style.borderColor = '#e2e8f0';
      } else {
        categoryCards.forEach(function (other) {
          other.container.style.display = 'none';
          other.arrow.textContent = '▸';
          other.header.style.borderRadius = '7px';
          other.card.style.borderColor = '#e2e8f0';
        });
        subsContainer.style.display = 'flex';
        arrowSpan.textContent = '▾';
        catHeader.style.borderRadius = '7px 7px 0 0';
        catCard.style.borderColor = '#93c5fd';
        setTimeout(function () {
          catCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }, 50);
      }
    };

    catGroup.subs.forEach(function (sub) {
      var subName = sub[0];
      var subNode = sub[1];
      var btn = document.createElement('button');
      btn.__nodeId = subNode;
      btn.__catName = subName;
      btn.__parentCat = catGroup.name;
      btn.style.cssText =
        'display:flex;align-items:center;justify-content:space-between;padding:8px 10px;border:1px solid #e2e8f0;border-radius:6px;background:#ffffff;text-align:left;font-size:12px;cursor:pointer;user-select:none;color:#334155;touch-action:manipulation;transition:all .12s ease;box-sizing:border-box;width:100%;';
      btn.innerHTML =
        '<span>' +
        subName +
        '</span><span class="chk" style="margin-left:6px;flex-shrink:0;"></span>';

      btn.onclick = function () {
        var idx = selectedCategories.findIndex(function (item) {
          return item.nodeId === subNode;
        });
        if (idx >= 0) {
          selectedCategories.splice(idx, 1);
        } else {
          selectedCategories.push({ name: subName, nodeId: subNode, parentCat: catGroup.name });
        }
        updateCategoryUI();
      };

      subcategoryButtons.push(btn);
      subsContainer.appendChild(btn);
    });

    catCard.appendChild(catHeader);
    catCard.appendChild(subsContainer);
    list.appendChild(catCard);
  });

  function setAllControlsDisabled(disabled) {
    globalBtn.disabled = disabled;
    globalBtn.style.opacity = disabled ? '0.7' : '1';
    globalBtn.style.cursor = disabled ? 'wait' : 'pointer';

    kwBtn.disabled = disabled;
    kwBtn.style.opacity = disabled ? '0.7' : (kwInput.value.trim() ? '1' : '0.5');
    kwBtn.style.cursor = disabled ? 'wait' : (kwInput.value.trim() ? 'pointer' : 'not-allowed');
    kwInput.disabled = disabled;

    fetchCatBtn.disabled = disabled;
    fetchCatBtn.style.opacity = disabled ? '0.7' : (selectedCategories.length ? '1' : '0.5');
    fetchCatBtn.style.cursor = disabled ? 'wait' : (selectedCategories.length ? 'pointer' : 'not-allowed');

    clearBtn.style.pointerEvents = disabled ? 'none' : 'auto';
    clearBtn.style.opacity = disabled ? '0.5' : '1';

    discSelect.disabled = disabled;
    priceSelect.disabled = disabled;

    if (typeof quickKwButtons !== 'undefined' && Array.isArray(quickKwButtons)) {
      quickKwButtons.forEach(function (btn) {
        btn.disabled = disabled;
        btn.style.opacity = disabled ? '0.5' : '1';
        btn.style.cursor = disabled ? 'wait' : 'pointer';
      });
    }

    subcategoryButtons.forEach(function (btn) {
      btn.disabled = disabled;
      btn.style.opacity = disabled ? '0.5' : '1';
    });
    categoryCards.forEach(function (cardObj) {
      cardObj.header.disabled = disabled;
    });
  }

  async function fetchPageWithRetry(url, maxRetries) {
    var attempts = (typeof maxRetries === 'number' ? maxRetries : 2) + 1;
    for (var attempt = 0; attempt < attempts; attempt++) {
      try {
        var res = await fetch(url, { credentials: 'include' });
        if (res.ok) {
          return await res.text();
        }
        if ((res.status === 429 || res.status === 503) && attempt < attempts - 1) {
          await sleep(1500 * (attempt + 1) + Math.floor(Math.random() * 1000));
          continue;
        }
        return '';
      } catch (e) {
        if (attempt < attempts - 1) {
          await sleep(1000 + Math.floor(Math.random() * 800));
          continue;
        }
        return '';
      }
    }
    return '';
  }

  // 1. Global Store Fetch Handler (/s?i=amazontez with dynamic selected price brackets, Concurrency = 2)
  globalBtn.onclick = async function () {
    var pLabel = getSelectedPriceDisplay();
    var targetTab = createLoadingTab('Loading Deals: ' + pLabel + ' (' + selectedMinDiscount + '%+ Off)...');
    setAllControlsDisabled(true);
    try {
      var seenAsins = {};
      var items = [];
      var facet = (selectedPriceFacets && selectedPriceFacets[0]) || '0-5000';

      updateLoadingProgress(targetTab, 15, 'Scanning ' + pLabel + ' (Page 1)...', 'Connecting to Amazon Now...');
      globalBtn.textContent = 'Fetching ' + pLabel + ' P.1 (' + items.length + ' deals)...';
      var p1Html = await fetchPageWithRetry(buildGlobalSearchUrl(selectedDiscountNode, 1, facet));

      var pagesFetched = 0;
      if (p1Html) {
        pagesFetched = 1;
        var p1Parsed = parseHtmlSearchPage(p1Html);
        var p1Added = 0;
        for (var j = 0; j < p1Parsed.items.length; j++) {
          var prod = p1Parsed.items[j];
          if (prod.d >= selectedMinDiscount && !seenAsins[prod.a]) {
            seenAsins[prod.a] = 1;
            items.push(prod);
            p1Added++;
          }
        }

        // Estimate total pages from Page 1 result count for smooth progress bar
        var estTotalPages = 0;
        var resCountMatch =
          p1Html.match(/Show\s+([\d,]+)\s+results?/i) ||
          p1Html.match(/of\s+(?:over\s+)?([\d,]+)\s+results/i) ||
          p1Html.match(/([\d,]+)\s+results?\s+for/i);
        if (resCountMatch && p1Parsed.totalCards > 0) {
          var totalReported = parseInt(resCountMatch[1].replace(/,/g, ''), 10);
          if (totalReported > 0) {
            estTotalPages = Math.max(1, Math.ceil(totalReported / p1Parsed.totalCards));
          }
        }

        updateLoadingProgress(
          targetTab,
          30,
          'Page 1 scanned (' + items.length + ' deals found)',
          estTotalPages > 1 ? ('Estimated ~' + estTotalPages + ' pages total. Scanning deeper...') : 'Scanning deeper pages...'
        );

        var doc1 = new DOMParser().parseFromString(p1Html, 'text/html');
        var canPaginate = (p1Parsed.totalCards > 0) && hasNextSearchPage(doc1, 2, p1Parsed.totalCards);

        if (canPaginate) {
          var page = 2;
          var MAX_PAGES = 15;
          var BATCH_SIZE = 2;
          var hasMore = true;
          var emptyStreak = (p1Added === 0) ? 1 : 0;
          var targetMaxPage = estTotalPages > 1 ? Math.min(estTotalPages, MAX_PAGES) : MAX_PAGES;

          while (hasMore && page <= MAX_PAGES) {
            var batch = [];
            for (var b = 0; b < BATCH_SIZE && page + b <= MAX_PAGES; b++) {
              batch.push(page + b);
            }

            var progressPct = Math.min(92, Math.round(30 + ((page - 1) / targetMaxPage) * 62));
            updateLoadingProgress(
              targetTab,
              progressPct,
              'Scanning ' + pLabel + ' (Pages ' + batch.join(', ') + ' of ' + targetMaxPage + ')...',
              items.length + ' qualifying deal' + (items.length === 1 ? '' : 's') + ' found so far'
            );

            globalBtn.textContent = 'Fetching ' + pLabel + ' P.' + batch.join(', P.') + ' (' + items.length + ' deals)...';

            var results = await Promise.all(
              batch.map(function (p) {
                return fetchPageWithRetry(buildGlobalSearchUrl(selectedDiscountNode, p, facet));
              })
            );

            var shouldStop = false;
            for (var i = 0; i < results.length; i++) {
              var h = results[i];
              if (!h) { shouldStop = true; break; }
              var pp = parseHtmlSearchPage(h);
              if (pp.totalCards === 0) { shouldStop = true; break; }

              var newUniqueOnPage = 0;
              var added = 0;
              for (var j = 0; j < pp.items.length; j++) {
                var prod = pp.items[j];
                if (!seenAsins[prod.a]) {
                  newUniqueOnPage++;
                  seenAsins[prod.a] = 1;
                  if (prod.d >= selectedMinDiscount) {
                    items.push(prod);
                    added++;
                  }
                }
              }

              // Stop immediately if Amazon repeated a page we already scanned
              if (pp.items.length > 0 && newUniqueOnPage === 0) {
                shouldStop = true;
                break;
              }

              pagesFetched++;

              var d = new DOMParser().parseFromString(h, 'text/html');
              var nextPageNum = batch[i] + 1;
              if (!hasNextSearchPage(d, nextPageNum, pp.totalCards)) {
                shouldStop = true;
                break;
              }

              if (added === 0) {
                emptyStreak++;
                if (emptyStreak >= 3) {
                  shouldStop = true;
                  break;
                }
              } else {
                emptyStreak = 0;
              }
            }

            if (shouldStop) break;
            page += batch.length;
            await sleep(400 + Math.floor(Math.random() * 450));
          }
        }
      }

      var pageWord = pagesFetched === 1 ? 'page' : 'pages';
      updateLoadingProgress(targetTab, 100, 'Finishing up...', items.length + ' deals across ' + pagesFetched + ' ' + pageWord + '! Opening grid...');
      await sleep(150);
      openResultsTab('Amazon Now (' + selectedMinDiscount + '%+ Off | ' + pLabel + ' | ' + pagesFetched + ' ' + pageWord + ')', items, targetTab);
    } finally {
      setAllControlsDisabled(false);
      updateGlobalButtonUI();
      updateCategoryUI();
    }
  };

  // 2. Keyword Search Fetch Handler (System A: /s?i=amazontez with keyword and discount filter)
  async function handleKeywordSearch(kwOverride) {
    var kw = typeof kwOverride === 'string' ? kwOverride.trim() : (kwInput.value || '').trim();
    if (!kw) {
      kwInput.focus();
      return;
    }
    kwInput.value = kw;

    var targetTab = createLoadingTab('Searching: "' + kw + '"...');
    setAllControlsDisabled(true);

    try {
      var seenAsins = {};
      var items = [];
      var page = 1;
      var MAX_PAGES = 15;
      var BATCH_SIZE = 2;
      var emptyStreak = 0;

      // 1. Fetch unfiltered Page 1 to ensure all Page 1 items are captured
      updateLoadingProgress(targetTab, 15, 'Searching for "' + kw + '" (Page 1)...', 'Connecting to Amazon Now...');
      kwBtn.textContent = 'Scanning P1...';
      var p1DealsCount = 0;
      var p1TotalCards = 0;
      var p1Doc = null;
      try {
        var p1Html = await fetch(buildKeywordRawSearchUrl(kw, 1), {
          credentials: 'include'
        })
          .then(function (r) {
            return r.ok ? r.text() : '';
          })
          .catch(function () {
            return '';
          });

        if (p1Html) {
          var p1Parsed = parseHtmlSearchPage(p1Html);
          p1TotalCards = p1Parsed.totalCards;
          p1Doc = new DOMParser().parseFromString(p1Html, 'text/html');
          for (var i = 0; i < p1Parsed.items.length; i++) {
            var p1Prod = p1Parsed.items[i];
            if (!seenAsins[p1Prod.a]) {
              seenAsins[p1Prod.a] = 1;
              // Always display all Page 1 products!
              items.push(p1Prod);
            }
            if (p1Prod.d >= selectedMinDiscount) {
              p1DealsCount++;
            }
          }
        }
      } catch (e) {}

      var canScanDeeper = p1TotalCards > 0 && hasNextSearchPage(p1Doc, 2, p1TotalCards);
      updateLoadingProgress(
        targetTab,
        35,
        'Page 1 scanned (' + items.length + ' deals found)',
        canScanDeeper ? 'Scanning deeper pages...' : 'Done scanning.'
      );

      // 2. Fetch Page 2+ if there are more pages available
      if (canScanDeeper) {
        var page = 2;
        while (page <= MAX_PAGES) {
          var batchPages = [];
          for (var b = 0; b < BATCH_SIZE && page + b <= MAX_PAGES; b++) {
            batchPages.push(page + b);
          }

          var progressPct = Math.min(92, Math.round(35 + ((page - 1) / MAX_PAGES) * 58));
          updateLoadingProgress(
            targetTab,
            progressPct,
            'Searching "' + kw + '" (Pages ' + batchPages.join(', ') + ')...',
            items.length + ' deal' + (items.length === 1 ? '' : 's') + ' found so far'
          );

          kwBtn.textContent = 'P' + batchPages.join(', P') + ' (' + items.length + ')';

          var results = await Promise.all(
            batchPages.map(function (p) {
              return fetchPageWithRetry(buildKeywordSearchUrl(kw, selectedDiscountNode, p));
            })
          );

          var stopLoop = false;
          for (var i = 0; i < results.length; i++) {
            var html = results[i];
            if (!html) {
              stopLoop = true;
              break;
            }
            var parsedPage = parseHtmlSearchPage(html);
            if (parsedPage.totalCards === 0) {
              stopLoop = true;
              break;
            }

            var addedOnPage = 0;
            for (var j = 0; j < parsedPage.items.length; j++) {
              var prod = parsedPage.items[j];
              if (prod.d >= selectedMinDiscount && !seenAsins[prod.a]) {
                seenAsins[prod.a] = 1;
                items.push(prod);
                addedOnPage++;
              }
            }

            var pageDoc = new DOMParser().parseFromString(html, 'text/html');
            var nextPageNum = batchPages[i] + 1;
            if (!hasNextSearchPage(pageDoc, nextPageNum, parsedPage.totalCards)) {
              stopLoop = true;
              break;
            }

            if (addedOnPage === 0) {
              emptyStreak++;
              if (emptyStreak >= 2) {
                stopLoop = true;
                break;
              }
            } else {
              emptyStreak = 0;
            }
          }

          if (stopLoop) break;
          page += batchPages.length;
          await sleep(400 + Math.floor(Math.random() * 450));
        }
      }

      updateLoadingProgress(targetTab, 100, 'Finishing up...', items.length + ' deals found! Opening grid...');
      await sleep(150);
      openResultsTab('Search: "' + kw + '" (' + selectedMinDiscount + '%+ Off)', items, targetTab);
    } finally {
      setAllControlsDisabled(false);
      updateGlobalButtonUI();
      updateSearchUI();
      updateCategoryUI();
    }
  }

  kwBtn.onclick = function () { handleKeywordSearch(); };
  kwInput.onkeydown = function (e) {
    if (e.key === 'Enter') {
      handleKeywordSearch();
    }
  };

  // 3. Category Fetch Handler
  fetchCatBtn.onclick = async function () {
    if (selectedCategories.length === 0) return;
    if (!ensureBrandId()) return;

    var catNames = selectedCategories
      .map(function (item) {
        return item.name;
      })
      .join(' & ');

    var targetTab = createLoadingTab('Scanning ' + catNames + '...');
    setAllControlsDisabled(true);
    try {
      var seenAsins = {};
      var items = [];
      var catQueue = selectedCategories.slice();
      var completedCount = 0;
      var totalCount = selectedCategories.length;
      updateLoadingProgress(targetTab, 10, 'Preparing ' + totalCount + ' categories...', 'Scanning starting...');

      async function processCategoryWorker() {
        while (catQueue.length > 0) {
          var curCat = catQueue.shift();
          if (!curCat) break;

          var pct = Math.min(92, Math.round(10 + (completedCount / totalCount) * 82));
          updateLoadingProgress(
            targetTab,
            pct,
            'Scanning (' + (completedCount + 1) + '/' + totalCount + ') ' + curCat.name + '...',
            items.length + ' deals found so far'
          );

          fetchCatBtn.textContent =
            '(' + (completedCount + 1) + '/' + totalCount + ') ' + curCat.name + ' P1 (' + items.length + ' deals)';

          // 1. Fetch Page 1 (offset 0)
          var p1Json = null;
          try {
            var p1Res = await fetch(buildCategoryUrl(curCat.nodeId, 0), { credentials: 'include' });
            if (p1Res.ok) p1Json = await p1Res.json();
          } catch (e) {}

          if (p1Json && p1Json.data) {
            var p1Data = p1Json.data;
            var p1Widgets = p1Data.widgets || [];
            var p1DealsCount = 0;

            for (var w = 0; w < p1Widgets.length; w++) {
              var p1Prods = (p1Widgets[w].data && p1Widgets[w].data.products) || [];
              for (var p = 0; p < p1Prods.length; p++) {
                var prod = parseProduct(p1Prods[p], curCat.name);
                if (prod && prod.a) {
                  // Always display all Page 1 products!
                  if (!seenAsins[prod.a]) {
                    seenAsins[prod.a] = prod;
                    items.push(prod);
                  } else {
                    var existing = seenAsins[prod.a];
                    if (curCat.name && existing.c && existing.c.indexOf(curCat.name) === -1) {
                      existing.c.push(curCat.name);
                    }
                  }
                  if (prod.d >= selectedMinDiscount) {
                    p1DealsCount++;
                  }
                }
              }
            }

            var p1Meta = p1Data.metadata || {};
            var hasMoreP1 = p1Meta.hasMoreWidgets !== false;

            // 2. Fetch Page 2+ (offset 1+) ONLY if Page 1 has at least 3 items with >= min discount
            if (p1DealsCount >= 3 && hasMoreP1) {
              var offset = typeof p1Meta.nextOffset === 'number' && p1Meta.nextOffset > 0 ? p1Meta.nextOffset : 1;
              var MAX_CAT_PAGES = 6;
              var hasMore = true;

              while (hasMore && offset < MAX_CAT_PAGES) {
                fetchCatBtn.textContent =
                  '(' + (completedCount + 1) + '/' + totalCount + ') ' + curCat.name + ' P' + (offset + 1) + ' (' + items.length + ' deals)';

                var json = null;
                try {
                  var res = await fetch(buildCategoryUrl(curCat.nodeId, offset), { credentials: 'include' });
                  if (res.ok) json = await res.json();
                } catch (e) {}

                if (!json || !json.data) break;

                var data = json.data;
                var widgets = data.widgets || [];
                var prodsCount = 0;

                for (var w = 0; w < widgets.length; w++) {
                  var prods = (widgets[w].data && widgets[w].data.products) || [];
                  for (var p = 0; p < prods.length; p++) {
                    var prod = parseProduct(prods[p], curCat.name);
                    if (prod && prod.a && prod.d >= selectedMinDiscount) {
                      if (!seenAsins[prod.a]) {
                        seenAsins[prod.a] = prod;
                        items.push(prod);
                      } else {
                        var existing = seenAsins[prod.a];
                        if (curCat.name && existing.c && existing.c.indexOf(curCat.name) === -1) {
                          existing.c.push(curCat.name);
                        }
                      }
                      prodsCount++;
                    }
                  }
                }

                var meta = data.metadata || {};
                if (meta.hasMoreWidgets === false || prodsCount === 0) break;

                if (typeof meta.nextOffset === 'number' && meta.nextOffset > offset) {
                  offset = meta.nextOffset;
                } else {
                  offset++;
                }

                await sleep(250);
              }
            }
          }

          completedCount++;
          var pctDone = Math.min(92, Math.round(10 + (completedCount / totalCount) * 82));
          updateLoadingProgress(
            targetTab,
            pctDone,
            'Finished ' + curCat.name + ' (' + completedCount + '/' + totalCount + ')',
            items.length + ' deals found so far'
          );
          await sleep(150);
        }
      }

      // Concurrency 2: Process categories with 2 concurrent workers in parallel!
      var numWorkers = Math.min(2, selectedCategories.length);
      var workers = [];
      for (var w = 0; w < numWorkers; w++) {
        workers.push(processCategoryWorker());
      }
      await Promise.all(workers);

      updateLoadingProgress(targetTab, 100, 'Finishing up...', items.length + ' deals found! Opening grid...');
      await sleep(150);
      openResultsTab(catNames + ' (' + selectedMinDiscount + '%+ Off)', items, targetTab);
    } finally {
      setAllControlsDisabled(false);
      selectedCategories = [];
      updateSearchUI();
      updateCategoryUI();
    }
  };

  root.appendChild(panel);
  root.appendChild(fab);
  document.body.appendChild(root);
  window.__aznowFab = root;
})();
