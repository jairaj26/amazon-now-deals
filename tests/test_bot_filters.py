import unittest
import os
from unittest.mock import patch

from bot import config
from bot.scraper import is_inflated_brand_item, extract_brand, clean_brand_name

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

if __name__ == "__main__":
    unittest.main()
