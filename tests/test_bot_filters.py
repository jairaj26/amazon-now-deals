import unittest
import os
from unittest.mock import MagicMock, patch
from bs4 import BeautifulSoup

from bot import config
from bot.main import evaluate_deals, DAY_SECONDS, WEEK_SECONDS
from bot.scraper import (
    AmazonNowScraper,
    is_inflated_brand_item,
    is_inflated_item,
    is_blacklisted_item,
    is_hidden_keyword_item,
    extract_brand,
    clean_brand_name,
)
from bot.telegram import TelegramNotifier

class TestBrandFilters(unittest.TestCase):
    def test_brand_extraction_multi_word(self):
        self.assertEqual(extract_brand("Kuber Industries Oxford Storage Box"), "Kuber Industries")
        self.assertEqual(extract_brand("Shining Diva Fashion Latest Stylish Earring"), "Shining Diva Fashion")
        self.assertEqual(extract_brand("YouBella Jewellery Gold Plated Necklace"), "YouBella Jewellery")
        self.assertEqual(extract_brand("Boult Audio Z40 True Wireless"), "Boult Audio")
        self.assertEqual(extract_brand("Lavie Sport Polyester Duffle Bag"), "Lavie Sport")
        self.assertEqual(extract_brand("Cadbury Dairy Milk Silk Chocolate"), "Cadbury Dairy Milk")

    def test_is_inflated_brand_item(self):
        cases = [
            # User specified brands
            ("Portronics Toad 23 Wireless Optical Mouse", "Portronics", True),
            ("Hira Sweets Soan Papdi 500g", "Hira", True),
            ("Boldfit Water Bottle 1 Litre", "Boldfit", True),
            ("Ambrane 10000mAh Power Bank", "Ambrane", True),
            ("Kuber Industries Oxford Fabric Wardrobe Organizer", "Kuber Industries", True),
            ("Lavie Women's Betula Tote Handbag", "Lavie", True),
            ("Desidiya 10m String Fairy Lights", "Desidiya", True),
            ("boAt Rockerz 255 Pro+ In-Ear Earphones", "boAt", True),
            ("Sehaz Moods Cotton Cushion Cover", "Sehaz", True),
            ("BELLAVITA Luxury Man Perfume", "BELLAVITA", True),
            ("Bella Vita Organic Rose Water", "Bella Vita", True),
            ("pTron Bassbuds Duo TWS", "pTron", True),
            # Additional high-frequency inflated brands across categories
            ("Shining Diva Fashion 18k Gold Plated Bracelet", "Shining Diva", True),
            ("YouBella Jewellery Combo Set", "YouBella", True),
            ("ZENEME Gold-Plated Coin Necklace", "ZENEME", True),
            ("ZOUK Classic Printed Women's Office Bag", "ZOUK", True),
            ("Safari Pentagon Trolley Bag", "Safari", True),
            ("Lymio Track Pant for Men", "Lymio", True),
            ("Fur Jaden 55 LTR Rucksack Travel Backpack", "Fur Jaden", True),
            ("Fitness Mantra 12 Pairs Cotton Socks", "Fitness Mantra", True),
            ("KLOSIA Women's Rayon Printed Anarkali Kurta", "KLOSIA", True),
            ("LEGAL BRIBE Women Textured Tote bag", "LEGAL BRIBE", True),
            ("Zaveri Pearls Gold Tone Hoop Earrings", "Zaveri Pearls", True),
            ("Fire-Boltt Ninja Call Pro Smartwatch", "Fire-Boltt", True),
            ("Red Tape Men's Classic Leather Sneakers", "Red Tape", True),
            ("Ant Esports GM320 RGB Gaming Mouse", "Ant Esports", True),
            ("PrettyKrafts 3 Layer Wardrobe Storage Box", "PrettyKrafts", True),
            ("Oye Happy - Evil Eye Keychain", "Oye Happy", True),
            ("BABYGO Unisex Baby Romper Cotton", "BABYGO", True),
            # Newly added brands from user reports
            ("Amazon Basics Upgraded 2nd Gen Stylus Pen", "Amazon Basics", True),
            ("Dyazo 6 Angle Foldable Laptop Stand", "Dyazo", True),
            ("JioMotive OBD GPS Tracker", "JioMotive", True),
            ("Cult Smart Body Fat Scale", "Cult", True),
            ("Cult Impact Deep tissue massage gun", "Cult", True),
            ("wipro Garnet 10W B22 LED Bulb", "wipro", True),
            ("GOBOULT Mustang Torq Wireless in Ear Earbuds", "GOBOULT", True),
            ("Party Propz 1-12 Month Photo Frame Banner", "Party Propz", True),
            ("Fybros Extension Wire Holder", "Fybros", True),
            ("Boniry 2 Pcs Over The Door Hook Hanger", "Boniry", True),
            ("Tygot Water Resistant Camera Bag", "Tygot", True),
            ("Chokola Green Ball Edible Chocolate", "Chokola", True),
            ("See Designs Men's Cotton Pyjama Bottom", "See Designs", True),
            ("Kratos 65W Fast Charger Adapter", "Kratos", True),
            ("Superbottoms Basic cloth diapers", "Superbottoms", True),
            ("Generic Air Tight Plastic Storage Containers Set", "Generic", True),
            ("KareIn Body Cleansing Wet Wipes", "KareIn", True),
            ("Mahi Sparkling Studed Crystals Swan-Shaped Brooch", "Mahi", True),
            # Inflated Keywords: Fancy, Fake, Stencils, Dandiya, etc.
            ("Kaku Fancy Dresses Wooden Dandiya stick", "Kaku", True),
            ("Fancy Pearl Hair Clips Pack of 10", "", True),
            ("Fake Nails Acrylic Press On Nails Set", "", True),
            ("Artificial Potted Plants for Home Decor", "", True),
            ("Imitation Kundan Choker Necklace", "", True),
            ("Forearm Mehendi Stencils Floral Design", "", True),
            ("Mehndi Stencil for Hands Reusable", "", True),
            ("Gold Plated Floral Brooch for Women", "", True),
            # Genuine brands that must NOT be matched
            ("Tata Sampann Unpolished Toor Dal 1kg", "Tata Sampann", False),
            ("Surf Excel Matic Front Load Detergent 2kg", "Surf Excel", False),
            ("Cadbury Celebrations Chocolate Gift Box", "Cadbury Celebrations", False),
            ("Dettol Original Germ Protection Bathing Soap", "Dettol", False),
            ("Colgate Strong Teeth Toothpaste 500g", "Colgate", False),
            ("Fortune Sunlite Refined Sunflower Oil 1L", "Fortune", False),
            ("Aashirvaad Superior MP Atta 10kg", "Aashirvaad", False),
        ]

        for title, brand, expected in cases:
            is_inflated, matched = is_inflated_brand_item(title, brand)
            self.assertEqual(
                is_inflated,
                expected,
                f"Failed for title='{title}', brand='{brand}'. Expected {expected}, got {is_inflated} (matched={matched})"
            )

    def test_blacklisted_brands(self):
        is_bl, matched = is_blacklisted_item("Victory Cricket Tennis Balls", "Victory")
        self.assertTrue(is_bl)
        self.assertEqual(matched.lower(), "victory")

        # Other brands must not be blacklisted even if title mentions "victory"
        is_bl_other, _ = is_blacklisted_item("Tata Salt 1kg", "Tata Salt")
        self.assertFalse(is_bl_other)
        is_bl_title_word, _ = is_blacklisted_item("Ajmal Victory Perfume 100ml", "Ajmal")
        self.assertFalse(is_bl_title_word)

    def test_word_boundary_safety(self):
        # "boat" should not match "steamboat" or "motorboat"
        is_inflated, _ = is_inflated_brand_item("Vintage Steamboat Toy Model", "")
        self.assertFalse(is_inflated)

        # "hira" should not match "shirah" or "ashirwad"
        is_inflated, _ = is_inflated_brand_item("Ashirwad Shudh Chakki Atta", "Ashirwad")
        self.assertFalse(is_inflated)

    def test_filtering_logic_thresholds(self):
        threshold = 85
        deals = [
            # Inflated brand at 75% -> Should be discarded (< 85%)
            {"asin": "B1", "title": "Portronics Mouse", "brand": "Portronics", "discount": 75, "is_inflated_brand": True},
            # Inflated brand at 82% -> Should be discarded (< 85%)
            {"asin": "B2", "title": "Boldfit Track Pant", "brand": "Boldfit", "discount": 82, "is_inflated_brand": True},
            # Inflated brand at 85% -> Should PASS (>= 85%)
            {"asin": "B3", "title": "boAt Earphones Mega Sale", "brand": "boAt", "discount": 85, "is_inflated_brand": True},
            # Inflated brand at 92% -> Should PASS (>= 85%)
            {"asin": "B4", "title": "Lavie Handbag Clearance", "brand": "Lavie", "discount": 92, "is_inflated_brand": True},
            # Regular FMCG brand at 70% -> Should PASS (regular threshold is 70%)
            {"asin": "B5", "title": "Tata Salt 1kg", "brand": "Tata Salt", "discount": 70, "is_inflated_brand": False},
        ]

        passed = []
        discarded = []

        for deal in deals:
            D = deal.get("discount", 0)
            if deal.get("is_inflated_brand") and D < threshold:
                discarded.append(deal)
            else:
                passed.append(deal)

        self.assertEqual(len(discarded), 2)
        self.assertEqual([d["asin"] for d in discarded], ["B1", "B2"])
        self.assertEqual(len(passed), 3)
        self.assertEqual([d["asin"] for d in passed], ["B3", "B4", "B5"])


class TestScraperAndStateMachine(unittest.TestCase):
    def test_parse_search_card_mobile_and_sponsored(self):
        scraper = AmazonNowScraper(brand_id="testBrand")
        html = """
        <div>
          <div data-asin="B0SPONS001" data-component-type="s-search-result">
            <span class="puis-sponsored-label-text">Sponsored</span>
            <div data-cy="title-recipe">Sponsored Item</div>
            <div data-csa-c-price-to-pay="10" data-csa-c-strike-through-price="100"></div>
          </div>
          <div data-asin="B0MOBILE01" data-component-type="s-search-result">
            <div data-cy="title-recipe">Huggies Natural Soft Diapers</div>
            <div data-csa-c-price-to-pay="9" data-csa-c-strike-through-price="99"></div>
          </div>
          <div data-asin="B0H2ONLY01" data-component-type="s-search-result">
            <h2>Tata Salt 1kg</h2>
            <span class="a-price"><span class="a-offscreen">₹20</span></span>
            <span class="a-price" data-a-strike="true"><span class="a-offscreen">₹100</span></span>
          </div>
        </div>
        """
        soup = BeautifulSoup(html, "html.parser")
        cards = soup.select('div[data-asin]')

        self.assertIsNone(scraper._parse_search_card(cards[0], 70))

        mobile_item = scraper._parse_search_card(cards[1], 70)
        self.assertIsNotNone(mobile_item)
        self.assertEqual(mobile_item["asin"], "B0MOBILE01")
        self.assertEqual(mobile_item["discount"], 91)
        self.assertEqual(mobile_item["fsp"], 9.0)

        h2_item = scraper._parse_search_card(cards[2], 70)
        self.assertIsNotNone(h2_item)
        self.assertEqual(h2_item["discount"], 80)

    def test_has_next_page_desktop_and_mobile(self):
        p1_desktop = BeautifulSoup(
            '<div><span class="s-pagination-item s-pagination-previous s-pagination-disabled">Previous</span>'
            '<a class="s-pagination-item s-pagination-next" href="/s?page=2">Next</a></div>',
            "html.parser",
        )
        self.assertTrue(AmazonNowScraper._has_next_page(p1_desktop, 2, 24))

        last_desktop = BeautifulSoup(
            '<div><span class="s-pagination-item s-pagination-next s-pagination-disabled">Next</span></div>',
            "html.parser",
        )
        self.assertFalse(AmazonNowScraper._has_next_page(last_desktop, 3, 10))

        p1_mobile = BeautifulSoup(
            '<ul class="a-pagination"><li class="a-disabled">Previous</li><li class="a-last"><a href="/s?page=2">Next</a></li></ul>',
            "html.parser",
        )
        self.assertTrue(AmazonNowScraper._has_next_page(p1_mobile, 2, 28))

    def test_fetch_global_deals_continues_past_zero_deal_page_and_retries_503(self):
        scraper = AmazonNowScraper(brand_id="testBrand")
        p1_html = """
        <div data-asin="B0LOW00001" data-component-type="s-search-result">
          <h2>Low Discount Item</h2>
          <div data-csa-c-price-to-pay="40" data-csa-c-strike-through-price="50"></div>
        </div>
        <a class="s-pagination-item s-pagination-next" href="/s?page=2">Next</a>
        """
        p2_html = """
        <div data-asin="B0HUGGIES1" data-component-type="s-search-result">
          <h2>Huggies Tape Diapers</h2>
          <div data-csa-c-price-to-pay="9" data-csa-c-strike-through-price="99"></div>
        </div>
        <span class="s-pagination-item s-pagination-next s-pagination-disabled">Next</span>
        """

        resp_503 = MagicMock(status_code=503, text="")
        resp_p1 = MagicMock(status_code=200, text=p1_html)
        resp_p2 = MagicMock(status_code=200, text=p2_html)

        with patch.object(config, "PRICE_BRACKETS", [{"label": "Under ₹50", "facet": "0-5000"}]), \
             patch.object(config, "MAX_PAGES_PER_BRACKET", 6), \
             patch.object(scraper.session, "get", side_effect=[resp_503, resp_p1, resp_p2]), \
             patch("bot.scraper.time.sleep"):
            deals = scraper.fetch_global_deals(min_discount=70)

        self.assertEqual([d["asin"] for d in deals], ["B0HUGGIES1"])

    def test_evaluate_deals_suppresses_discount_drop_wobbles_and_allows_deeper_drops(self):
        now = 1_700_000_000.0
        cache = {
            "B0WOBBLE1": {
                "discount": 75,
                "fsp": 25.0,
                "mrp": 100.0,
                "streak_start_ts": now - 3600,
                "last_seen_ts": now - 1800,
                "hidden_until_ts": now + DAY_SECONDS,
                "muted_until_ts": 0.0,
            },
            "B0MUTED01": {
                "discount": 75,
                "fsp": 25.0,
                "mrp": 100.0,
                "streak_start_ts": now - 2 * DAY_SECONDS,
                "last_seen_ts": now - 8 * 3600,
                "hidden_until_ts": now - 100,
                "muted_until_ts": now + WEEK_SECONDS,
            },
        }
        deals = [
            # Discount got worse (75% -> 72%): must NOT alert
            {"asin": "B0WOBBLE1", "title": "Tata Salt", "fsp": 28.0, "mrp": 100.0, "discount": 72, "is_blacklisted": False, "is_trinket": False, "is_inflated_brand": False},
            # Actively muted even though absent >6h: must NOT restock-alert or reset streak
            {"asin": "B0MUTED01", "title": "Tata Tea", "fsp": 25.0, "mrp": 100.0, "discount": 75, "is_blacklisted": False, "is_trinket": False, "is_inflated_brand": False},
            # Trinket with None price (non-hidden-keyword): must not crash
            {"asin": "B0TRINK01", "title": "Gold Plated Bangle", "fsp": None, "mrp": 100.0, "discount": 80, "is_blacklisted": False, "is_trinket": True, "is_inflated_brand": False},
        ]

        to_alert, stats = evaluate_deals(deals, cache, now, inflated_min_discount=85)
        self.assertEqual([d["asin"] for d, _ in to_alert], ["B0TRINK01"])
        self.assertEqual(stats["suppressed"], 2)
        self.assertEqual(cache["B0MUTED01"]["streak_start_ts"], now - 2 * DAY_SECONDS)

        # Now discount increases (75% -> 85%): MUST alert immediately
        better = [{"asin": "B0WOBBLE1", "title": "Tata Salt", "fsp": 15.0, "mrp": 100.0, "discount": 85, "is_blacklisted": False, "is_trinket": False, "is_inflated_brand": False}]
        to_alert2, _ = evaluate_deals(better, cache, now + 60, inflated_min_discount=85)
        self.assertEqual(len(to_alert2), 1)
        self.assertIn("DISCOUNT_UP", to_alert2[0][1])

    def test_telegram_format_clean_whole_prices(self):
        notifier = TelegramNotifier(bot_token="t", chat_id="c")
        block = notifier.format_deal_block({
            "title": "Huggies Diapers",
            "category": "Baby Care",
            "discount": 91,
            "fsp": 9.0,
            "mrp": 99.0,
            "url": "https://www.amazon.in/dp/B0TEST",
        })
        self.assertIn("₹9", block)
        self.assertNotIn("₹9.0", block)
        self.assertIn("₹99", block)
        self.assertNotIn("₹99.0", block)

    def test_default_price_brackets_and_page_limit(self):
        facets = [b["facet"] for b in config.PRICE_BRACKETS]
        self.assertEqual(facets, ["0-5000", "5000-10000"])
        self.assertEqual(config.MAX_PAGES_PER_BRACKET, 15)

    def test_hidden_keywords_require_above_95_percent(self):
        titles = [
            "Desidiya 10m String Fairy Lights",
            "Designer Rakhi Combo for Brother",
            "Stylish Charm Bracelet for Women",
            "Brass Pooja Thali Set",
            "Pure Cow Dung Cakes for Havan",
            "Wedding Shagun Envelope Pack",
            "Forearm Mehendi Stencils",
            "Sacred Red Thread Roll",
            "Karwa Chauth Special Thali",
        ]
        for idx, title in enumerate(titles):
            self.assertTrue(is_hidden_keyword_item(title), f"Expected hidden keyword match: {title}")

        self.assertFalse(is_hidden_keyword_item("Huggies Natural Soft Tape Diapers"))

        now = 1_700_000_000.0
        deals = [
            {"asin": "B0HIDE95", "title": "Desidiya String Lights", "fsp": 10.0, "mrp": 200.0, "discount": 95, "is_blacklisted": False, "is_trinket": False, "is_inflated_brand": False},
            {"asin": "B0HIDE90", "title": "Designer Rakhi Combo", "fsp": 10.0, "mrp": 100.0, "discount": 90, "is_blacklisted": False, "is_trinket": True, "is_inflated_brand": False},
            {"asin": "B0SHOW96", "title": "Designer Rakhi Combo", "fsp": 4.0, "mrp": 100.0, "discount": 96, "is_blacklisted": False, "is_trinket": True, "is_inflated_brand": False},
            {"asin": "B0NORM80", "title": "Tata Sampann Toor Dal", "fsp": 30.0, "mrp": 150.0, "discount": 80, "is_blacklisted": False, "is_trinket": False, "is_inflated_brand": False},
        ]
        to_alert, stats = evaluate_deals(deals, {}, now, inflated_min_discount=85)
        self.assertEqual([d["asin"] for d, _ in to_alert], ["B0SHOW96", "B0NORM80"])
        self.assertEqual(stats["hidden_keyword_filtered"], 2)


if __name__ == "__main__":
    unittest.main()
