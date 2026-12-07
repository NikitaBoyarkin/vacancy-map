"""Settings for vacancy.

Values differ from the `scrapy startproject` template on purpose; see each comment.
Library fallbacks (scrapy/settings/default_settings.py) differ again: ROBOTSTXT_OBEY
is False there and DOWNLOAD_DELAY is 0.
"""

BOT_NAME = "vacancy"
SPIDER_MODULES = ["vacancy.spiders"]
NEWSPIDER_MODULE = "vacancy.spiders"

# --- politeness -------------------------------------------------------------
ROBOTSTXT_OBEY = True
CONCURRENT_REQUESTS = 2
CONCURRENT_REQUESTS_PER_DOMAIN = 1  # template uses 1 (slow), library fallback is 8
# Карточка — 800 КБ, и на всплеск hh отвечает капчей: 0.35 с выдержали 102 карточки
# и закрылись. 1 с + паузы между порциями (`data/crawl/crawl_all.py`) — цена
# того, чтобы дойти до конца снимка, не выпрашивая разбан.
DOWNLOAD_DELAY = 1.0
DOWNLOAD_DELAY_JITTER = 0.6  # RANDOMIZE_DOWNLOAD_DELAY is deprecated since 2.19
AUTOTHROTTLE_ENABLED = True
AUTOTHROTTLE_START_DELAY = 2.0
AUTOTHROTTLE_MAX_DELAY = 60.0
AUTOTHROTTLE_TARGET_CONCURRENCY = 0.5

# --- reliability ------------------------------------------------------------
RETRY_ENABLED = True
RETRY_TIMES = (
    3  # initial + 3 retries: hh рвёт соединение по одному хосту и не рвёт по другому
)
# Страница карточки отдаётся только браузерному UA: строка вида `vacancy-bot/0.1`
# получает челлендж DDoS-Guard вместо вакансии. Тот же вывод, что в `data/enrich.py`.
USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
DEFAULT_REQUEST_HEADERS = {
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "ru-RU,ru;q=0.9,en;q=0.8",  # default is "en"
}

# --- output -----------------------------------------------------------------
FEED_EXPORT_ENCODING = "utf-8"  # without it JSON is \uXXXX-escaped
LOG_LEVEL = "INFO"
TELNETCONSOLE_ENABLED = False

# --- run guard --------------------------------------------------------------
# Override per run: -s CLOSESPIDER_PAGECOUNT=20
CLOSESPIDER_PAGECOUNT = 0
