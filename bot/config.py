import os
from pathlib import Path
import re

# Helper: Load .env file automatically without external dependencies
def _load_dotenv():
    env_paths = [
        Path.cwd() / ".env",
        Path(__file__).resolve().parent.parent / ".env",
        Path(__file__).resolve().parent / ".env"
    ]
    for p in env_paths:
        if p.exists() and p.is_file():
            try:
                with open(p, "r", encoding="utf-8") as f:
                    for line in f:
                        line = line.strip()
                        if not line or line.startswith("#") or "=" not in line:
                            continue
                        k, v = line.split("=", 1)
                        k = k.strip()
                        v = v.strip().strip("'\"")
                        if k not in os.environ:
                            os.environ[k] = v
                break
            except Exception:
                pass

_load_dotenv()

# Telegram Configuration
TELEGRAM_BOT_TOKEN = os.getenv("TELEGRAM_BOT_TOKEN", "").strip()
TELEGRAM_CHAT_ID = os.getenv("TELEGRAM_CHAT_ID", "").strip()

# Amazon Now Session & Store Configuration
# Note: AMAZON_COOKIE contains the session and delivery location/pincode tokens.
# AMAZON_BRAND_ID is optional since /s?i=amazontez resolves the dark store from AMAZON_COOKIE.
AMAZON_COOKIE = os.getenv("AMAZON_COOKIE", "").strip()
AMAZON_BRAND_ID = os.getenv("AMAZON_BRAND_ID", "").strip()

# Deal Filters & Runtime Settings
MIN_DISCOUNT = int(os.getenv("MIN_DISCOUNT", "70"))
INFLATED_BRAND_MIN_DISCOUNT = int(os.getenv("INFLATED_BRAND_MIN_DISCOUNT", "85"))
HIDDEN_KEYWORD_MIN_DISCOUNT = int(os.getenv("HIDDEN_KEYWORD_MIN_DISCOUNT", "96"))  # Above 95% off
MAX_WORKERS = int(os.getenv("MAX_WORKERS", "5"))
INTER_PAGE_DELAY = float(os.getenv("INTER_PAGE_DELAY", "0.8"))
CACHE_FILE = os.getenv("CACHE_FILE", os.path.join("data", "posted_deals.json"))
DRY_RUN = os.getenv("DRY_RUN", "false").lower() in ("true", "1", "yes")
EXCLUDE_POOJA = os.getenv("EXCLUDE_POOJA", "true").lower() in ("true", "1", "yes")
TRINKET_MAX_PRICE = float(os.getenv("TRINKET_MAX_PRICE", "15.0"))
MAX_ITEMS_PER_MESSAGE = int(os.getenv("MAX_ITEMS_PER_MESSAGE", "10"))

# Brands known for inflated MRPs and artificial high discounts
# Items from these brands must meet INFLATED_BRAND_MIN_DISCOUNT (default 85%) to be alerted.
DEFAULT_INFLATED_BRANDS = [
    # Explicitly targeted inflated MRP brands:
    "Portronics",
    "Hira",
    "Boldfit",
    "Ambrane",
    "Kuber Industries",
    "Kuber",
    "Lavie",
    "Lavie Sport",
    "Desidiya",
    "boAt",
    "Sehaz",
    "Sehaz Moods",
    "BELLAVITA",
    "Bella Vita",
    "pTron",

    # Audio, Wearables & Tech Accessories:
    "Amazon Basics",
    "Noise",
    "Boult Audio",
    "Boult",
    "GOBOULT",
    "GoBoult",
    "Mivi",
    "Zebronics",
    "Fire-Boltt",
    "Fire Boltt",
    "Hammer",
    "Crossbeats",
    "Wings Lifestyle",
    "Wings",
    "Gizmore",
    "Pebble",
    "TAGG",
    "Cultsport",
    "Cult",
    "Ant Esports",
    "Amkette",
    "Nu Republic",
    "Quantum",
    "Ubon",
    "VingaJoy",
    "Oraimo",
    "Dyazo",
    "Kratos",
    "JioMotive",
    "Jio Motive",
    "Tygot",
    "wipro",
    "Wipro Garnet",
    "Wipro",
    "Fybros",

    # Bags, Luggage, Travel & Wallets:
    "Fur Jaden",
    "ZOUK",
    "Safari",
    "ADISA",
    "Destinio",
    "Wooum",
    "LEGAL BRIBE",
    "F Gear",
    "The Clownfish",
    "Clownfish",
    "Kamiliant",
    "Lino Perros",
    "Baggit",
    "Caprese",
    "Exotic",

    # Fashion, Footwear & Ethnic Apparel:
    "Lymio",
    "KLOSIA",
    "ANNI Designer",
    "ANNI",
    "GRECIILOOKS",
    "Yashika",
    "Dervin",
    "Janasya",
    "Vaamsi",
    "Siril",
    "GoSriKi",
    "Gosriki",
    "Rajnandini",
    "Dennis Lingo",
    "Highlander",
    "Locomotive",
    "Ketch",
    "Nermosa",
    "Red Tape",
    "RedTape",
    "Bacca Bucci",
    "See Designs",
    "Kaku Fancy Dresses",
    "Kaku",

    # Artificial Jewellery & Fashion Accessories:
    "Shining Diva Fashion",
    "Shining Diva",
    "YouBella Jewellery",
    "YouBella",
    "ZENEME",
    "Yellow Chimes",
    "Sukkhi",
    "Zaveri Pearls",
    "Zaveri",
    "Atasi International",
    "Voylla",
    "Karatcart",
    "I Jewels",
    "Total Fashion",
    "Mahi",

    # Home, Kitchen, Storage & Organizers:
    "Stealodeal",
    "Billebon",
    "Sturlite",
    "Lifelong",
    "PrettyKrafts",
    "House of Quirk",
    "Cutting EDGE",
    "Story@Home",
    "Story at Home",
    "Cortina",
    "Swayam",
    "Urban Space",
    "HOKIPO",
    "Hokipo",
    "FlyNGO",
    "Flyngo",
    "PESCA",
    "Pesca",
    "Party Boomers",
    "Party Propz",
    "Boniry",
    "Generic",

    # Fitness, Baby, Personal Care & Miscellaneous:
    "Fitness Mantra",
    "BABYGO",
    "Superbottoms",
    "SuperBottoms",
    "KareIn",
    "Kare In",
    "Chokola",
    "Oye Happy",
    "Strauss",
    "Creature"
]

def _load_inflated_brands():
    """Loads configured inflated MRP brand list, allowing complete override or appending via env."""
    custom = os.getenv("INFLATED_BRANDS")
    if custom is not None and custom.strip():
        brands = [b.strip() for b in custom.split(",") if b.strip()]
    else:
        brands = list(DEFAULT_INFLATED_BRANDS)

    extra = os.getenv("EXTRA_INFLATED_BRANDS", "").strip()
    if extra:
        for b in extra.split(","):
            b = b.strip()
            if b and b.lower() not in [x.lower() for x in brands]:
                brands.append(b)
    return brands

INFLATED_BRANDS = _load_inflated_brands()

def _compile_matcher(items):
    """Compiles a regex with word boundaries for fast case-insensitive detection."""
    if not items:
        return re.compile(r"(?!)")
    sorted_items = sorted(items, key=len, reverse=True)
    pattern_str = r"\b(" + "|".join(re.escape(x) for x in sorted_items) + r")\b"
    return re.compile(pattern_str, re.IGNORECASE)

INFLATED_BRANDS_REGEX = _compile_matcher(INFLATED_BRANDS)

# Keywords that strongly indicate artificially inflated items, cheap novelty goods, or imitation items
# Items matching these keywords must meet INFLATED_BRAND_MIN_DISCOUNT (default 85%) to be alerted.
DEFAULT_INFLATED_KEYWORDS = [
    "Fancy",
    "Fake",
    "Artificial",
    "Imitation",
    "Replica",
    "Brooch",
    "Mehendi Stencils",
    "Mehendi Stencil",
    "Mehndi Stencils",
    "Mehndi Stencil",
    "Henna Stencils",
    "Henna Stencil",
    "Tattoo Template",
    "Tattoo Templates",
    "Tattoo Stencil",
    "Tattoo Stencils",
    "Dandiya",
    "Garba Stick",
    "Garba Sticks",
    "Plastic Storage Containers",
    "Fridge Storage Boxes"
]

def _load_inflated_keywords():
    """Loads configured inflated keywords, allowing override or appending via env."""
    custom = os.getenv("INFLATED_KEYWORDS")
    if custom is not None and custom.strip():
        keywords = [k.strip() for k in custom.split(",") if k.strip()]
    else:
        keywords = list(DEFAULT_INFLATED_KEYWORDS)

    extra = os.getenv("EXTRA_INFLATED_KEYWORDS", "").strip()
    if extra:
        for k in extra.split(","):
            k = k.strip()
            if k and k.lower() not in [x.lower() for x in keywords]:
                keywords.append(k)
    return keywords

INFLATED_KEYWORDS = _load_inflated_keywords()
INFLATED_KEYWORDS_REGEX = _compile_matcher(INFLATED_KEYWORDS)

# Brands or sellers to completely blacklist (0% tolerance, never alerted regardless of discount)
DEFAULT_BLACKLIST_BRANDS = [
    "Victory"
]

def _load_blacklist_brands():
    """Loads blacklisted brands that are unconditionally discarded."""
    custom = os.getenv("BLACKLIST_BRANDS")
    if custom is not None and custom.strip():
        brands = [b.strip() for b in custom.split(",") if b.strip()]
    else:
        brands = list(DEFAULT_BLACKLIST_BRANDS)

    extra = os.getenv("EXTRA_BLACKLIST_BRANDS", "").strip()
    if extra:
        for b in extra.split(","):
            b = b.strip()
            if b and b.lower() not in [x.lower() for x in brands]:
                brands.append(b)
    return brands

BLACKLIST_BRANDS = _load_blacklist_brands()
BLACKLIST_BRANDS_REGEX = _compile_matcher(BLACKLIST_BRANDS)

# Specialized Retail Store node for Amazon Now (Tez)
TEZ_SRS_NODE = "100147972031"

# Amazon India Global Search Discount Refinement Node Map (rnid: 2665398031)
DISCOUNT_NODE_MAP = {
    10: "2665399031",
    25: "2665400031",
    35: "2665402031",
    50: "2665401031",
    60: "27060456031",
    70: "27060457031"
}

# Maximum global search pages to fetch per run (fallback if PRICE_BRACKETS disabled)
MAX_GLOBAL_PAGES = int(os.getenv("MAX_GLOBAL_PAGES", "15"))

# Price brackets for deep deal discovery via p_36 (in paise: 1 INR = 100 paise)
# Slices the store into distinct price tiers so deep discounts (e.g. 96%, 99%)
# are not buried by high-priced or sponsored items.
PRICE_BRACKETS = [
    {"label": "Under ₹50", "facet": "0-5000"},
    {"label": "₹50 - ₹100", "facet": "5000-10000"},
    # Skipped costlier tiers to focus budget on <= ₹100 deals:
    # {"label": "₹100 - ₹200", "facet": "10000-20000"},
    # {"label": "₹200 - ₹500", "facet": "20000-50000"},
    # {"label": "₹500+", "facet": "50000-"},
]

# Pages to scan per price bracket (defaults to 15, matching the bookmarklet, with early-exit on pagination end)
MAX_PAGES_PER_BRACKET = int(os.getenv("MAX_PAGES_PER_BRACKET", "15"))

# HTTP & API Headers
# Modern Android Mobile User-Agent allows Amazon to return the mobile list view containing
# data-csa-c-price-to-pay and data-csa-c-strike-through-price attributes.
USER_AGENT = os.getenv(
    "USER_AGENT",
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36"
)

DEFAULT_HEADERS = {
    "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    "accept-language": "en-US,en;q=0.9",
    "user-agent": USER_AGENT,
    "origin": "https://www.amazon.in",
    "referer": "https://www.amazon.in/tez/browse/home"
}

# Backward compatibility category list (if category-specific scan is invoked)
CATEGORIES = [
    {"name": "Bath & Body", "nodeId": "204992653031", "endpoint": "category"},
    {"name": "Hair Care", "nodeId": "204992645031", "endpoint": "category"},
    {"name": "Oral Care", "nodeId": "205015906031", "endpoint": "category"},
    {"name": "Cleaners & Repellents", "nodeId": "204952388031", "endpoint": "category"},
    {"name": "Detergent & Laundry", "nodeId": "204952381031", "endpoint": "category"},
    {"name": "Chips & Namkeen", "nodeId": "215540425031", "endpoint": "category"},
    {"name": "Beverages & Drinks", "nodeId": "204924538031", "endpoint": "category"},
    {"name": "Tea & Coffee", "nodeId": "204924535031", "endpoint": "category"},
    {"name": "Baby Care", "nodeId": "211421666031", "endpoint": "category"},
    {"name": "Atta, Dal & Rice", "nodeId": "204870002031", "endpoint": "category"}
]
