import html
import random
import re
import time
from bs4 import BeautifulSoup
import requests
from . import config

def parse_cookie_string(cookie_str):
    """Parses a standard Cookie header string into a dictionary of cookies."""
    cookies = {}
    if not cookie_str:
        return cookies
    if cookie_str.lower().startswith("cookie:"):
        cookie_str = cookie_str[7:].strip()
    for item in cookie_str.split(";"):
        item = item.strip()
        if "=" in item:
            k, v = item.split("=", 1)
            cookies[k.strip()] = v.strip().strip("'\"")
    return cookies

def _extract_price(val_str):
    """Extracts the first valid floating-point price from a string, handling commas and 'Rs.'."""
    if not val_str:
        return None
    m = re.search(r"\d+(?:,\d+)*(?:\.\d+)?", str(val_str))
    if not m:
        return None
    try:
        return float(m.group(0).replace(",", ""))
    except (ValueError, TypeError):
        return None

def _check_captcha(html_text):
    """Detects whether Amazon served a CAPTCHA challenge page instead of results."""
    if not html_text:
        return False
    hl = html_text.lower()
    return "validatecaptcha" in hl or "api-services-support@amazon.com" in hl

# Multi-word brand names sorted by length descending so longer brand names match first
MULTI_BRANDS = sorted([
    'cadbury dairy milk', 'surf excel', 'coca-cola', 'thums up', 'tata sampann',
    'tata salt', 'tata tea', 'dairy milk', 'red label', 'mother dairy', 'paper boat',
    'raw pressery', 'too yumm', 'real fruit', 'b natural', 'brooke bond', 'taj mahal',
    'sleepy owl', 'blue tokai', 'the whole truth', 'whole truth', 'open secret',
    'yoga bar', 'wingreens farms', "ching's secret", 'chings secret', 'top ramen',
    'wai wai', '24 mantra', 'two brothers', 'organic india', 'forest essentials',
    'kama ayurveda', 'the derma co', "dr. sheth's", 'dr sheths', 'plum goodness',
    'head & shoulders', "l'oreal paris", 'loreal paris', 'godrej no.1', 'good knight',
    'all out', 'muscleblaze', 'muscle blaze', 'optimum nutrition', 'fast&up',
    'comfort after wash', 'clinic plus', 'country delight', 'milky mist', 'uncle chipps',
    'red bull', 'mountain dew', 'amazon basics', 'amazon brand', 'american tourister',
    'mother sparsh', 'kuber industries', 'shining diva fashion', 'shining diva',
    'youbella jewellery', 'bella vita', 'sehaz moods', 'yellow chimes', 'anni designer',
    'boult audio', 'lavie sport', 'fur jaden', 'fitness mantra', 'legal bribe',
    'zaveri pearls', 'oye happy', 'ant esports', 'the clownfish', 'dennis lingo',
    'fire-boltt', 'fire boltt', 'wings lifestyle', 'nu republic', 'red tape',
    'bacca bucci', 'atasi international', 'house of quirk', 'cutting edge',
    'story@home', 'story at home', 'urban space', 'party boomers',
    'wipro garnet', 'kaku fancy dresses', 'party propz', 'see designs',
    'fybros extension', 'superbottoms', 'kare in', 'jio motive'
], key=len, reverse=True)

# Pre-compiled module-level regular expressions for category inference
RE_POOJA = re.compile(
    r"\b(pooja|puja|agarbatti|incense|camphor|diya|havan|dhoop|chandan|kapoor|cotton\s*wicks?|batti|sambrani|gopuram|mangalam|holy|rakhi|rakshabandhan|rakhee|rakshasutra|lumba|raakhee)\b",
    re.IGNORECASE
)
RE_SNACKS = re.compile(
    r"\b(chocolate|chocolates|chips|namkeen|biscuit|biscuits|cookies|cookie|kurkure|sweets|mithai|chikki|popcorn|nachos|makhana|candies|candy|cake|cakes|brownie|dry\s*fruits|nuts|almonds|cashews|raisins|peanuts)\b",
    re.IGNORECASE
)
RE_DAIRY = re.compile(
    r"\b(milk|curd|yogurt|paneer|cheese|butter|bread|eggs?|fresh\s*cream|whipping\s*cream|cooking\s*cream|dairy\s*whitener)\b",
    re.IGNORECASE
)
RE_GROCERY = re.compile(
    r"\b(atta|flour|rice|dal|dals|pulses|chana|cooking\s*oil|mustard\s*oil|sunflower\s*oil|refined\s*oil|ghee|salt|sugar|masala|spices|poha|daliya|soya|grains|besan|maida|sooji)\b",
    re.IGNORECASE
)
RE_BEVERAGES = re.compile(
    r"\b(tea|coffee|juice|juices|coke|pepsi|cola|drink|drinks|soda|energy\s*drink|milkshake|lassi|buttermilk|squash|syrup)\b",
    re.IGNORECASE
)
RE_ICE_CREAM = re.compile(r"\b(ice\s*cream|cornetto|kulfi|frozen)\b", re.IGNORECASE)
RE_PERSONAL_CARE = re.compile(
    r"\b(shampoo|conditioner|soap|body\s*wash|face\s*wash|lotion|serum|sunscreen|cream|moisturiz|perfume|deodorant|deo|lipstick|kajal|makeup|skincare|hair|facial)\b",
    re.IGNORECASE
)
RE_ORAL_CARE = re.compile(
    r"\b(toothpaste|toothbrush|mouthwash|protein|supplement|vitamins?|creatine|condom)\b",
    re.IGNORECASE
)
RE_HOME_CLEANING = re.compile(
    r"\b(detergent|liquid\s*wash|dishwash|cleaner|lizol|harpic|mop|broom|repellent|garbage\s*bags?|napkin|tissue|fabric|vanish|comfort|surf|aerial|tide)\b",
    re.IGNORECASE
)
RE_KITCHEN = re.compile(
    r"\b(cooker|chopper|bottle|flask|container|tiffin|pan|knife|kettle|plate|glass|mug|utensil|board)\b",
    re.IGNORECASE
)
RE_ELECTRONICS = re.compile(
    r"\b(watch|smartwatch|cable|charger|earphones?|headphones?|mouse|keyboard|power\s*bank|adapter|battery|bulb|led|tech)\b",
    re.IGNORECASE
)
RE_LUGGAGE = re.compile(r"\b(backpack|bag|suitcase|trolley|duffle|wallet|pouch)\b", re.IGNORECASE)
RE_BABY = re.compile(r"\b(diaper|diapers|baby\s*wipes?|baby\s*lotion|baby\s*wash|baby\s*oil)\b", re.IGNORECASE)

# Pre-compiled regex for trinket/inflated MRP identification
RE_TRINKET = re.compile(
    r"\b(pooja|puja|agarbatti|incense|camphor|diya|havan|dhoop|chandan|kapoor|cotton\s*wicks?|batti|"
    r"sambrani|gopuram|mangalam|holy|rakhi|rakshabandhan|rakhee|rakshasutra|lumba|raakhee|"
    r"bracelet|bangle|finger\s*rings?|earrings?|cufflinks?|keychains?|pendant|necklace|anklet|"
    r"brooch|mehendi\s*stencils?|mehndi\s*stencils?|henna\s*stencils?|tattoo\s*(stencil|template)s?|dandiya)\b",
    re.IGNORECASE
)

# Pre-compiled regex mirroring the bookmarklet's Hidden Items keywords (requires >95% off)
RE_HIDDEN_KEYWORD = re.compile(
    r"\b(string\s+(?:fairy\s+)?lights?|fairy\s+lights?|"
    r"rakhi(?:s)?|rakhee(?:s)?|raakhee(?:s)?|raksha\s*bandhan|rakshasutra|lumba|"
    r"bracelets?|pooja|puja|cow[- ]?dung|cowdung|shagun|mehendi|mehndi|threads?|karwa|karva)\b",
    re.IGNORECASE
)

def extract_brand(title):
    """Infers the brand from product title using multi-word matching and clean token parsing."""
    if not title or not isinstance(title, str):
        return ""
    t = title.strip()
    tl = t.lower()

    for mb in MULTI_BRANDS:
        if tl.startswith(mb):
            return t[:len(mb)].strip()

    tokens = [tok for tok in re.split(r"\s+", t) if tok]
    if not tokens:
        return ""

    first = tokens[0]
    if re.match(r"^\d+%?$", first) and len(tokens) > 1:
        return f"{first} {tokens[1]}"

    return re.sub(r"[,;:\-\.]*$", "", first).strip()

def clean_brand_name(brand_val):
    """Normalizes and cleans up brand name."""
    if not brand_val:
        return ""
    if isinstance(brand_val, dict):
        brand_val = brand_val.get("name") or brand_val.get("displayName") or brand_val.get("text") or ""
    brand_str = str(brand_val).strip()
    if brand_str.lower().startswith("by ") or brand_str.lower().startswith("brand: "):
        brand_str = brand_str.split(" ", 1)[1].strip()
    return brand_str

def infer_category(title, wdg_hint=""):
    """Infers clean category name from title keywords and dark-store metadata."""
    t = (title or "").lower()
    w = (wdg_hint or "").lower()

    # 1. Pooja / Religious Needs & Rakhi
    if RE_POOJA.search(t):
        return "Pooja & Religious Needs"

    # 2. Snacks, Sweets & Treats
    if RE_SNACKS.search(t):
        return "Snacks, Sweets & Treats"

    # 3. Dairy, Bread & Eggs
    if RE_DAIRY.search(t) or "dairy" in w:
        return "Dairy, Bread & Eggs"

    # 4. Grocery & Staples
    if RE_GROCERY.search(t) or "grocery" in w:
        return "Grocery & Staples"

    # 5. Beverages & Drinks
    if RE_BEVERAGES.search(t):
        return "Beverages & Drinks"

    # 6. Ice Creams & Frozen
    if RE_ICE_CREAM.search(t):
        return "Ice Creams & Frozen"

    # 7. Personal Care & Beauty
    if RE_PERSONAL_CARE.search(t) or "beauty" in w:
        return "Personal Care & Beauty"

    # 8. Oral Care & Health
    if RE_ORAL_CARE.search(t):
        return "Oral Care & Health"

    # 9. Home Care & Cleaning
    if RE_HOME_CLEANING.search(t) or "home" in w:
        return "Home & Cleaning"

    # 10. Kitchen & Dining
    if RE_KITCHEN.search(t) or "kitchen" in w:
        return "Kitchen & Dining"

    # 11. Electronics & Gadgets
    if RE_ELECTRONICS.search(t) or "ce_" in w or "pc_" in w:
        return "Electronics & Gadgets"

    # 12. Luggage & Bags
    if RE_LUGGAGE.search(t) or "luggage" in w:
        return "Luggage & Bags"

    # 13. Baby Care
    if RE_BABY.search(t) or "baby" in w:
        return "Baby Care"

    if w:
        clean_wdg = w.replace("_display_on_website", "").replace("_", " ").strip()
        return clean_wdg.title()

    return "General Essentials"

def is_trinket_item(title, category=""):
    """
    Checks whether an item is a Pooja essential, Rakhi, or artificial fashion jewelry (trinket)
    which frequently have inflated MRPs.
    """
    if category == "Pooja & Religious Needs":
        return True
    t = (title or "").lower()
    return bool(RE_TRINKET.search(t))

def is_pooja_item(title, category=""):
    """Backward-compatible alias for is_trinket_item."""
    return is_trinket_item(title, category)

def is_hidden_keyword_item(title):
    """Checks whether a product title matches the bookmarklet's hidden keywords list."""
    t = (title or "").strip()
    return bool(t and RE_HIDDEN_KEYWORD.search(t))

def is_blacklisted_item(title, brand=""):
    """Checks whether a product is from an unconditionally blacklisted brand."""
    matcher = getattr(config, "BLACKLIST_BRANDS_REGEX", None)
    if not matcher:
        return False, None
    # Match against explicit/extracted brand when available to avoid false positives on title words
    text_to_check = (brand or "").strip() or (title or "").strip()
    if not text_to_check:
        return False, None
    match = matcher.search(text_to_check)
    if match:
        return True, match.group(0)
    return False, None

def is_inflated_item(title, brand=""):
    """
    Checks whether a product belongs to a brand known for inflated MRPs or contains
    inflated keywords (e.g. 'Fancy', 'Fake', 'Artificial', 'Brooch', 'Stencil').
    Returns (True, matched_term) or (False, None).
    """
    text_to_check = f"{brand or ''} {title or ''}".strip()
    if not text_to_check:
        return False, None

    # Check brand list
    b_matcher = getattr(config, "INFLATED_BRANDS_REGEX", None)
    if b_matcher:
        b_match = b_matcher.search(text_to_check)
        if b_match:
            return True, b_match.group(0)

    # Check keyword list
    k_matcher = getattr(config, "INFLATED_KEYWORDS_REGEX", None)
    if k_matcher:
        k_match = k_matcher.search(text_to_check)
        if k_match:
            return True, k_match.group(0)

    return False, None

def is_inflated_brand_item(title, brand=""):
    """Backward-compatible alias for is_inflated_item."""
    return is_inflated_item(title, brand)

class AmazonNowScraper:
    def __init__(self, brand_id=None, cookie_str=None):
        self.brand_id = (brand_id or config.AMAZON_BRAND_ID).strip()
        self.session = requests.Session()
        self.session.headers.update(config.DEFAULT_HEADERS)
        self.captcha_blocked = False

        # Populate session cookies if provided
        cookies = parse_cookie_string(cookie_str or config.AMAZON_COOKIE)
        if cookies:
            self.session.cookies.update(cookies)

    def _sleep_with_jitter(self, base_delay=None):
        delay = config.INTER_PAGE_DELAY if base_delay is None else base_delay
        if delay > 0:
            time.sleep(delay + random.uniform(0.1, 0.45))

    def _get_with_retries(self, url, label, timeout=15, max_attempts=3):
        """Fetches URL with exponential jittered backoff on HTTP 429/503 or transient errors."""
        resp = None
        for attempt in range(1, max_attempts + 1):
            try:
                resp = self.session.get(url, timeout=timeout)
                if resp.status_code in (429, 503):
                    if attempt < max_attempts:
                        backoff = 4.0 * attempt + random.uniform(0.5, 1.5)
                        print(f"    [⏳ {label}] HTTP {resp.status_code}. Retrying in {backoff:.1f}s (attempt {attempt}/{max_attempts})...")
                        time.sleep(backoff)
                        continue
                return resp
            except Exception as e:
                print(f"    [⚠️ {label}] Network error: {e}")
                if attempt < max_attempts:
                    time.sleep(2.0 * attempt + random.uniform(0.2, 0.8))
                else:
                    return None
        return resp

    @staticmethod
    def _has_next_page(soup, target_page, total_cards):
        """Checks desktop and mobile pagination indicators without matching disabled Previous/ellipsis spans."""
        if not soup:
            return False

        if soup.select_one(
            '.s-pagination-next.s-pagination-disabled, '
            '[aria-disabled="true"].s-pagination-next, '
            'li.a-disabled.a-last, li.a-last.a-disabled'
        ):
            return False

        for el in soup.select('span.s-pagination-item.s-pagination-disabled'):
            classes = el.get("class") or []
            if "s-pagination-previous" in classes or "s-pagination-ellipsis" in classes:
                continue
            text = f"{el.get_text(' ', strip=True)} {el.get('aria-label', '')}"
            if re.search(r"\bnext\b", text, re.IGNORECASE):
                return False

        if soup.select_one(
            f'.s-pagination-next:not(.s-pagination-disabled):not([aria-disabled="true"]), '
            f'a[href*="page={target_page}&"], a[href$="page={target_page}"]'
        ):
            return True

        if soup.select_one(
            'li.a-last:not(.a-disabled) a, .a-pagination .a-last:not(.a-disabled) a, '
            'div[widgetid="pagination-button"] li.a-last:not(.a-disabled) a'
        ):
            return True

        if soup.select_one(f'a[href*="ref=is_pp_{target_page}"], a[href*="ref=sr_pg_{target_page}"]'):
            return True

        if soup.select_one('a[aria-label*="Next" i]:not([aria-disabled="true"]), a.a-last:not(.a-disabled)'):
            return True

        return isinstance(total_cards, int) and total_cards >= 12

    def build_global_search_url(self, disc_node, page, price_facet=None, sort_mode="pct-off-with-tax"):
        rh = f"n%3A{config.TEZ_SRS_NODE}%2Cp_n_pct-off-with-tax%3A{disc_node}"
        if price_facet:
            rh += f"%2Cp_36%3A{price_facet}"
        brand_param = f"&almBrandId={self.brand_id}" if self.brand_id else ""
        return (
            f"https://www.amazon.in/s?i=amazontez&srs={config.TEZ_SRS_NODE}"
            f"&bbn={config.TEZ_SRS_NODE}&rh={rh}"
            f"&s={sort_mode}{brand_param}&dc&page={page}"
        )

    def _parse_search_card(self, card, min_disc):
        asin = (card.get("data-asin") or "").strip()
        if not asin:
            return None

        # Skip sponsored cards
        if card.select_one('.puis-sponsored-label-text, [data-component-type="sp-sponsored-result"]'):
            return None

        # Title (support both desktop and mobile card layouts)
        title_el = card.select_one('h2 span, h2 a span, h2, [data-cy="title-recipe"]')
        if not title_el:
            return None
        title = title_el.get_text(" ", strip=True)
        if not title:
            return None

        # Price extraction using robust regex helper
        bp = None
        lp = None

        offer_el = (
            card.select_one("[data-csa-c-price-to-pay][data-csa-c-strike-through-price]")
            or card.select_one("[data-csa-c-price-to-pay]")
        )
        if offer_el:
            bp = _extract_price(offer_el.get("data-csa-c-price-to-pay"))
            lp = _extract_price(offer_el.get("data-csa-c-strike-through-price"))

        if bp is None:
            price_el = card.select_one(".a-price:not([data-a-strike]) .a-offscreen")
            if price_el:
                bp = _extract_price(price_el.get_text())

        if lp is None:
            mrp_el = card.select_one(".a-price[data-a-strike] .a-offscreen")
            if mrp_el:
                lp = _extract_price(mrp_el.get_text())

        if bp is None:
            return None

        if lp is None or lp < bp:
            lp = bp

        discount = round(((lp - bp) / lp) * 100) if lp > bp else 0
        if discount == 0:
            disc_match = re.search(r"\((\d+)%\s*off\)", card.get_text(), re.IGNORECASE)
            if disc_match:
                discount = int(disc_match.group(1))

        if discount < min_disc:
            return None

        # Image
        img_el = card.select_one("img.s-image")
        img = img_el.get("src", "") if img_el else ""

        # Category / Department Hint
        hint_el = card.select_one("[data-wdg]")
        wdg_attr = hint_el.get("data-wdg", "").strip() if hint_el else ""
        category = infer_category(title, wdg_attr)

        brand = clean_brand_name(extract_brand(title))
        is_blacklisted, matched_blacklisted = is_blacklisted_item(title, brand)
        is_inflated, matched_inflated = is_inflated_item(title, brand)

        return {
            "asin": asin,
            "title": title,
            "fsp": bp,
            "mrp": lp,
            "discount": discount,
            "image": img,
            "url": f"https://www.amazon.in/dp/{asin}",
            "brand": brand,
            "category": category,
            "is_pooja": is_pooja_item(title, category),
            "is_trinket": is_trinket_item(title, category),
            "is_hidden_keyword": is_hidden_keyword_item(title),
            "is_blacklisted": is_blacklisted,
            "matched_blacklisted": matched_blacklisted,
            "is_inflated_brand": is_inflated,
            "matched_inflated_brand": matched_inflated
        }

    def _scrape_search_pages(self, disc_node, min_disc, max_pages, price_facet=None, label="Global", empty_streak_limit=3, items=None, seen_asins=None):
        """Scans paginated /s search results with duplicate-page detection and early-exit streak control."""
        if items is None:
            items = []
        if seen_asins is None:
            seen_asins = set()

        page = 1
        empty_streak = 0

        while page <= max_pages:
            url = self.build_global_search_url(disc_node, page, price_facet=price_facet)
            resp = self._get_with_retries(url, f"{label} P.{page}")
            if not resp or resp.status_code != 200:
                code = resp.status_code if resp else "NO_RESPONSE"
                print(f"    [⚠️ {label} P.{page}] HTTP {code}. Stopping scan for {label}.")
                break

            if _check_captcha(resp.text):
                self.captcha_blocked = True
                print(f"    [⚠️ CAPTCHA / Bot Check] Amazon blocked request on {label} P.{page} — please refresh AMAZON_COOKIE!")
                break

            soup = BeautifulSoup(resp.text, "html.parser")
            cards = soup.select('div[data-asin]:not([data-asin=""])[data-component-type="s-search-result"]')
            if not cards:
                cards = [c for c in soup.select('div[data-asin]') if c.get("data-asin", "").strip()]

            if not cards:
                print(f"    [ℹ️ {label} P.{page}] 0 product cards found. Reached end of {label}.")
                break

            seen_in_page = set()
            new_unique_on_page = 0
            added_on_page = 0

            for card in cards:
                asin = (card.get("data-asin") or "").strip()
                if not asin or asin in seen_in_page:
                    continue
                seen_in_page.add(asin)

                if asin in seen_asins:
                    continue
                new_unique_on_page += 1

                item = self._parse_search_card(card, min_disc)
                if item:
                    seen_asins.add(asin)
                    items.append(item)
                    added_on_page += 1
                else:
                    # Still remember raw non-sponsored ASINs from this page to detect repeated-page clamping?
                    # Only track global uniqueness for qualifying items so later brackets/pages aren't skipped
                    pass

            print(f"    [✓ {label} P.{page}] {added_on_page} deals found (≥{min_disc}% off) | Total so far: {len(items)}")

            if seen_in_page and new_unique_on_page == 0:
                print(f"    [ℹ️ {label} P.{page}] Page repeated earlier ASINs. Stopping {label}.")
                break

            if not self._has_next_page(soup, page + 1, len(cards)):
                break

            if added_on_page == 0:
                empty_streak += 1
                if empty_streak >= empty_streak_limit:
                    print(f"    [ℹ️ {label} P.{page}] {empty_streak_limit} consecutive pages with 0 qualifying deals. Stopping {label}.")
                    break
            else:
                empty_streak = 0

            page += 1
            self._sleep_with_jitter()

        return items

    def fetch_global_deals(self, min_discount=None):
        """
        Queries Amazon Now Global Search with server-side discount refinement and price slicing:
        /s?i=amazontez&srs=100147972031&bbn=100147972031&rh=n%3A100147972031%2Cp_n_pct-off-with-tax%3A<NODE>%2Cp_36%3A<BRACKET>&s=pct-off-with-tax&dc&page=<PAGE>
        """
        self.captcha_blocked = False
        min_disc = config.MIN_DISCOUNT if min_discount is None else min_discount

        # Choose the closest discount refinement node <= min_disc
        disc_node = config.DISCOUNT_NODE_MAP.get(min_disc)
        if not disc_node:
            avail = sorted([k for k in config.DISCOUNT_NODE_MAP.keys() if k <= min_disc], reverse=True)
            disc_node = config.DISCOUNT_NODE_MAP[avail[0]] if avail else config.DISCOUNT_NODE_MAP[70]

        items = []
        seen_asins = set()

        if getattr(config, 'PRICE_BRACKETS', None):
            print(f"[🔍 Global Search] Slicing Amazon Now across {len(config.PRICE_BRACKETS)} price brackets ({min_disc}%+ deals)...")
            for b_idx, bracket in enumerate(config.PRICE_BRACKETS, 1):
                b_label = bracket.get("label", f"Tier {b_idx}")
                b_facet = bracket.get("facet")
                print(f"  [🏷️ {b_label}] Scanning up to {config.MAX_PAGES_PER_BRACKET} pages (p_36:{b_facet})...")
                self._scrape_search_pages(
                    disc_node=disc_node,
                    min_disc=min_disc,
                    max_pages=config.MAX_PAGES_PER_BRACKET,
                    price_facet=b_facet,
                    label=b_label,
                    empty_streak_limit=3,
                    items=items,
                    seen_asins=seen_asins,
                )
                if self.captcha_blocked:
                    break
        else:
            max_pages = config.MAX_GLOBAL_PAGES
            print(f"[🔍 Global Search] Scanning Amazon Now for {min_disc}%+ deals (Node: {disc_node}, Max Pages: {max_pages})...")
            self._scrape_search_pages(
                disc_node=disc_node,
                min_disc=min_disc,
                max_pages=max_pages,
                price_facet=None,
                label="Global",
                empty_streak_limit=5,
                items=items,
                seen_asins=seen_asins,
            )

        print(f"[🏁 Global Search Complete] Total qualifying deals found: {len(items)}\n")
        return items

    def build_category_url(self, node_id, offset, endpoint="category"):
        return (
            f"https://www.amazon.in/tez/browse/{endpoint}"
            f"?nodeId={node_id}&brandId={self.brand_id}&offset={offset}"
        )

    def fetch_category_deals(self, category_name, node_id, endpoint="category", min_discount=None):
        min_disc = config.MIN_DISCOUNT if min_discount is None else min_discount
        items = []
        offset = 0
        has_more = True
        seen_asins = set()

        print(f"[*] Scanning Category: {category_name} (Node: {node_id}, Endpoint: {endpoint})...")

        while has_more and offset < 30:
            url = self.build_category_url(node_id, offset, endpoint=endpoint)
            try:
                resp = self._get_with_retries(url, f"{category_name} offset={offset}", timeout=12)
                if not resp or resp.status_code != 200:
                    break

                res_json = resp.json() or {}
                data = res_json.get("data") or {}
                widgets = data.get("widgets") or []
                page_prod_count = 0

                for widget in widgets:
                    prods = ((widget or {}).get("data") or {}).get("products") or []
                    page_prod_count += len(prods)
                    for p in prods:
                        if not p:
                            continue
                        asin = p.get("asin")
                        if not asin or asin in seen_asins:
                            continue

                        # Savings & price extraction
                        savings = p.get("savings") or {}
                        disc = int(savings.get("percentage", 0)) if savings.get("percentage") else 0
                        bp = (p.get("buyingPrice") or {}).get("amount")
                        lp = (p.get("listPrice") or {}).get("amount")

                        if not disc and lp and bp and lp > bp:
                            disc = round(((lp - bp) / lp) * 100)

                        if disc < min_disc:
                            continue

                        hero_img_obj = p.get("heroImage") or {}
                        prod_imgs = p.get("productImages") or []
                        first_img = prod_imgs[0] if prod_imgs and isinstance(prod_imgs[0], dict) else {}
                        hero_img = (
                            hero_img_obj.get("mediumResImageUrl")
                            or hero_img_obj.get("lowResImageUrl")
                            or first_img.get("lowResImageUrl")
                            or ""
                        )

                        title = p.get("title", "")
                        brand = clean_brand_name(p.get("brand") or p.get("brandName") or extract_brand(title))
                        is_blacklisted, matched_blacklisted = is_blacklisted_item(title, brand)
                        is_inflated, matched_inflated = is_inflated_item(title, brand)

                        items.append({
                            "asin": asin,
                            "title": title,
                            "fsp": bp,
                            "mrp": lp,
                            "discount": disc,
                            "image": hero_img,
                            "url": f"https://www.amazon.in/dp/{asin}",
                            "brand": brand,
                            "category": category_name,
                            "is_pooja": is_pooja_item(title, category_name),
                            "is_trinket": is_trinket_item(title, category_name),
                            "is_blacklisted": is_blacklisted,
                            "matched_blacklisted": matched_blacklisted,
                            "is_inflated_brand": is_inflated,
                            "matched_inflated_brand": matched_inflated
                        })
                        seen_asins.add(asin)

                if page_prod_count == 0:
                    break

                meta = data.get("metadata") or {}
                has_more = meta.get("hasMoreWidgets", True)
                next_offset = meta.get("nextOffset")
                if next_offset is not None and next_offset > offset:
                    offset = next_offset
                else:
                    offset += 1

                self._sleep_with_jitter()

            except Exception as e:
                print(f"    [!] Error scraping {category_name} (offset {offset}): {e}")
                break

        print(f"    [+] Found {len(items)} deals (≥{min_disc}%) in {category_name}")
        return items
