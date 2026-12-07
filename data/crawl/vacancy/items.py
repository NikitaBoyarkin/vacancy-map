import scrapy


class VacancyItem(scrapy.Item):
    id = scrapy.Field()
    url = scrapy.Field()
    status = scrapy.Field()
    fetched = scrapy.Field()
    title = scrapy.Field()
    skills = scrapy.Field()
    description_html = scrapy.Field()
