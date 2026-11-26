"""
Amazon Now Deals Scraper & Telegram Bot
Copyright (c) 2026 Jairaj Munirathnam
Licensed under the MIT License (https://opensource.org/licenses/MIT)
"""

import argparse
from datetime import datetime, timezone, timedelta
import json
import os
import sys
import time

if sys.stdout and hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass

from . import config
from .scraper import AmazonNowScraper, is_hidden_keyword_item
from .telegram import TelegramNotifier

# Indian Standard Time (UTC+5:30)
IST = timezone(timedelta(hours=5, minutes=30))

DAY_SECONDS = 86400.0
WEEK_SECONDS = 7 * DAY_SECONDS

def load_cache(cache_path):
    """Loads previously posted deals state from cache."""
    if os.path.exists(cache_path):
        try:
            with open(cache_path, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            pass
    return {}

def save_cache(cache, cache_path):
    """Saves posted deals state to cache atomically, pruning records not seen in over 30 days."""
    cache_dir = os.path.dirname(os.path.abspath(cache_path))
    os.makedirs(cache_dir, exist_ok=True)
    now = time.time()
    retention_period = 30 * DAY_SECONDS

    pruned = {}
    for key, record in cache.items():
        last_seen = record.get("last_seen_ts", record.get("timestamp", 0.0))
        if now - last_seen < retention_period:
            pruned[key] = record

    tmp_path = f"{cache_path}.tmp"
    with open(tmp_path, "w", encoding="utf-8") as f:
        json.dump(pruned, f, indent=2, ensure_ascii=False)
    os.replace(tmp_path, cache_path)

def evaluate_deals(all_deals, cache, now, inflated_min_discount, hidden_min_discount=None):
    """Filters scraped deals and applies cooldown/dedup rules; returns (deals_to_alert, stats)."""
    if hidden_min_discount is None:
        hidden_min_discount = getattr(config, "HIDDEN_KEYWORD_MIN_DISCOUNT", 96)

    deals_to_alert = []
    suppressed_count = 0
    hidden_keyword_filtered_count = 0
    pooja_filtered_count = 0
    inflated_brand_filtered_count = 0
    blacklisted_count = 0

    for deal in all_deals:
        asin = deal.get("asin")
        if not asin:
            continue

        # Check blacklist (100% unconditionally discarded regardless of discount)
        if deal.get("is_blacklisted"):
            blacklisted_count += 1
            continue

        D = deal.get("discount", 0)

        # Hide bookmarklet hidden keywords unless discount is strictly above 95% off (>= 96%)
        is_hidden_kw = deal.get("is_hidden_keyword")
        if is_hidden_kw is None:
            is_hidden_kw = is_hidden_keyword_item(deal.get("title", ""))
        if is_hidden_kw and D < hidden_min_discount:
            hidden_keyword_filtered_count += 1
            continue

        # Exclude Pooja / Rakhi / Trinket items unless price is <= TRINKET_MAX_PRICE (e.g. ₹15)
        is_trinket = deal.get("is_trinket") or deal.get("is_pooja")
        if config.EXCLUDE_POOJA and is_trinket:
            fsp_val = deal.get("fsp")
            if fsp_val is not None and fsp_val > config.TRINKET_MAX_PRICE:
                pooja_filtered_count += 1
                continue

        # Exclude items from inflated MRP brands or inflated keywords if discount is below threshold
        if deal.get("is_inflated_brand") and D < inflated_min_discount:
            inflated_brand_filtered_count += 1
            continue

        cached = cache.get(asin)
        cached_disc = cached.get("discount", 0) if cached else 0
        cached_fsp = cached.get("fsp") if cached else None
        curr_fsp = deal.get("fsp")

        is_better_discount = bool(cached and D > cached_disc)
        is_price_drop = bool(
            cached and curr_fsp is not None and cached_fsp is not None and curr_fsp < cached_fsp
        )

        # Case 1: New ASIN OR genuine deeper deal (higher discount or lower buying price)
        if not cached:
            deals_to_alert.append((deal, "NEW_DEAL"))
        elif is_better_discount or is_price_drop:
            trigger = (
                f"DISCOUNT_UP ({cached_disc}% -> {D}%)"
                if is_better_discount
                else f"PRICE_DROP (₹{cached_fsp} -> ₹{curr_fsp})"
            )
            deals_to_alert.append((deal, trigger))
        else:
            # Case 2: Same or worse discount -> obey cooldown / 7-day mute state machine
            last_seen = cached.get("last_seen_ts", 0.0)
            cached["last_seen_ts"] = now

            muted_until = cached.get("muted_until_ts", 0.0)
            hidden_until = cached.get("hidden_until_ts", 0.0)

            # Rule A: Active 7-day mute suppresses even if restocked
            if now < muted_until:
                suppressed_count += 1
                continue

            # Rule B: Previous 7-day mute just expired -> re-alert and refresh deal snapshot
            if muted_until > 0.0 and now >= muted_until:
                deals_to_alert.append((deal, "MUTE_EXPIRED (7-Day Re-alert)"))
                continue

            # If absent > 6 hours and outside active windows, treat return as restock
            if last_seen > 0 and (now - last_seen > 6 * 3600):
                cached["streak_start_ts"] = now
                if now >= hidden_until:
                    deals_to_alert.append((deal, "RESTOCKED"))
                    continue

            # Rule C: Check if item remained at this deal for 1 full day (24h) -> start 7-day mute
            streak_start = cached.get("streak_start_ts") or cached.get("last_posted_ts") or cached.get("timestamp") or now
            cached["streak_start_ts"] = streak_start

            if (now - streak_start) >= DAY_SECONDS:
                cached["muted_until_ts"] = now + WEEK_SECONDS
            suppressed_count += 1

    return deals_to_alert, {
        "suppressed": suppressed_count,
        "hidden_keyword_filtered": hidden_keyword_filtered_count,
        "pooja_filtered": pooja_filtered_count,
        "inflated_filtered": inflated_brand_filtered_count,
        "blacklisted": blacklisted_count,
    }

def main():
    parser = argparse.ArgumentParser(description="Amazon Now (Tez) Deals Scraper & Telegram Bot")
    parser.add_argument("--dry-run", action="store_true", default=config.DRY_RUN, help="Print deals without posting to Telegram")
    parser.add_argument("--brand-id", default=config.AMAZON_BRAND_ID, help="Target Amazon Now brandId (optional for /s global search)")
    parser.add_argument("--min-discount", type=int, default=config.MIN_DISCOUNT, help="Minimum discount percentage threshold")
    parser.add_argument("--inflated-min-discount", type=int, default=config.INFLATED_BRAND_MIN_DISCOUNT, help="Minimum discount percentage threshold for inflated-MRP brands")
    parser.add_argument("--cache", default=config.CACHE_FILE, help="Path to cache JSON file")
    args = parser.parse_args()

    start_time = time.time()
    now = start_time
    ist_now = datetime.now(IST)

    print("=" * 65)
    print("⚡ Amazon Now (Tez) Deals Finder - Global Scheduled Run")
    print(f"⏰ Current IST Time : {ist_now.strftime('%Y-%m-%d %H:%M:%S')} IST")
    print(f"🏪 Brand ID (Store) : {args.brand_id or '[Auto-resolved via Cookie]'}")
    print(f"🔥 Min Discount     : {args.min_discount}% (General)")
    print(f"🏷️ Inflated Filter  : {args.inflated_min_discount}% Min Discount ({len(config.INFLATED_BRANDS)} brands, {len(config.INFLATED_KEYWORDS)} keywords)")
    if getattr(config, "BLACKLIST_BRANDS", None):
        print(f"⛔ Blacklisted      : {len(config.BLACKLIST_BRANDS)} brands unconditionally blocked")
    print(f"🛡️ Dry Run          : {'YES (Alerts & cache writes disabled)' if args.dry_run else 'NO (Live Telegram posting)'}")

    # Inspect Cookie configuration
    cookie_str = config.AMAZON_COOKIE or ""
    has_session = "session-id=" in cookie_str or "; session-id=" in cookie_str
    has_ubid = "ubid-acbin=" in cookie_str or "; ubid-acbin=" in cookie_str

    if cookie_str:
        print(f"🍪 Cookie           : Configured ({len(cookie_str)} chars) [session-id: {'✓' if has_session else '✗'}, ubid: {'✓' if has_ubid else '✗'}]")
    else:
        print("⚠️ Warning: No AMAZON_COOKIE provided. Amazon may serve default pincode instead of your local dark store.")
    print("=" * 65)

    scraper = AmazonNowScraper(brand_id=args.brand_id, cookie_str=cookie_str)
    all_deals = scraper.fetch_global_deals(min_discount=args.min_discount)

    if getattr(scraper, "captcha_blocked", False) and not all_deals:
        print("❌ Scraping blocked by Amazon CAPTCHA with 0 deals retrieved. Refresh AMAZON_COOKIE!")
        sys.exit(1)

    # Sort all collected deals by highest discount first
    all_deals.sort(key=lambda d: d.get("discount", 0), reverse=True)

    print("-" * 65)
    print(f"[*] Total unique qualifying deals found: {len(all_deals)}")

    # Load cache and apply deduplication state machine
    cache = load_cache(args.cache)
    print(f"[*] Loaded {len(cache)} existing records from cache ({args.cache})")

    deals_to_alert, stats = evaluate_deals(all_deals, cache, now, args.inflated_min_discount)
    suppressed_count = stats["suppressed"]
    hidden_keyword_filtered_count = stats["hidden_keyword_filtered"]
    pooja_filtered_count = stats["pooja_filtered"]
    inflated_brand_filtered_count = stats["inflated_filtered"]
    blacklisted_count = stats["blacklisted"]

    if blacklisted_count > 0:
        print(f"[*] Filtered out {blacklisted_count} items from blacklisted brands (BLACKLIST_BRANDS)")
    if hidden_keyword_filtered_count > 0:
        print(f"[*] Filtered out {hidden_keyword_filtered_count} hidden-keyword items with discount <= 95%")
    if pooja_filtered_count > 0:
        print(f"[*] Filtered out {pooja_filtered_count} Trinket/Rakhi/Pooja items with price > ₹{config.TRINKET_MAX_PRICE} (EXCLUDE_POOJA=True)")
    if inflated_brand_filtered_count > 0:
        print(f"[*] Filtered out {inflated_brand_filtered_count} items from inflated-MRP brands / keywords with discount < {args.inflated_min_discount}%")
    print(f"[*] Deals to alert: {len(deals_to_alert)} | Suppressed: {suppressed_count}")

    # Initialize Telegram notifier
    notifier = TelegramNotifier()
    posted_count = 0

    if deals_to_alert:
        print(f"[*] Dispatching {len(deals_to_alert)} deal alerts to Telegram...")

        for idx, (deal, trigger) in enumerate(deals_to_alert, start=1):
            D = deal.get("discount", 0)
            print(f"  [{idx}/{len(deals_to_alert)}] ({trigger}) {deal['title'][:45]}... | {D}% OFF | ₹{deal['fsp']} (MRP: ₹{deal['mrp']})")

        deals_list = [deal for deal, _ in deals_to_alert]

        if args.dry_run:
            print(f"  [Dry Run] Simulated {len(deals_list)} alerts. Skipping cache write so live state stays intact.")
            posted_count = len(deals_list)
        else:
            successful_asins = notifier.send_deals_batch(deals_list)
            success_set = set(successful_asins)
            for deal in deals_list:
                asin = deal["asin"]
                if asin in success_set:
                    D = deal.get("discount", 0)
                    cache[asin] = {
                        "discount": D,
                        "fsp": deal.get("fsp"),
                        "mrp": deal.get("mrp"),
                        "title": deal.get("title", ""),
                        "streak_start_ts": now,
                        "last_seen_ts": now,
                        "last_posted_ts": now,
                        "hidden_until_ts": now + DAY_SECONDS,
                        "muted_until_ts": 0.0
                    }
                    posted_count += 1
                else:
                    print(f"      ❌ Failed to confirm Telegram delivery for ASIN {asin}")

    if not args.dry_run:
        save_cache(cache, args.cache)
        print(f"[*] Cache state saved to {args.cache} (Total entries: {len(cache)})")

    duration = time.time() - start_time
    print("=" * 65)
    print(f"✨ Run completed in {duration:.1f}s | Scraped: {len(all_deals)} | Alerted: {posted_count} | Suppressed: {suppressed_count} | Hidden KW: {hidden_keyword_filtered_count} | Pooja Filtered: {pooja_filtered_count} | Inflated Discarded: {inflated_brand_filtered_count} | Blacklisted: {blacklisted_count}")
    print("=" * 65)

if __name__ == "__main__":
    main()
