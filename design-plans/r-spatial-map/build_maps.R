#!/usr/bin/env Rscript
# R spatial map stand for the vacancy-map main page.
# Applies the `r-spatial-maps` skill contract to the same snapshot the site's
# main page loads (`public/assets/vacancies.json`):
#   - question -> map form;
#   - joins by code, with nrow()/anti_join() checks before drawing;
#   - explicit equal-area CRS for areas/hexes (Albers, lon_0=100);
#   - equal-weight hexmap (`hexmap`) and uncertainty (`ggincerta`: VSUP + pixel);
#   - ggsave() PNGs for manual review (legends/labels not cropped, gaps visible).
#
# Run from the vacancy-map repository root:
#   Rscript design-plans/r-spatial-map/build_maps.R
#
# Required packages: sf, ggplot2, dplyr, jsonlite, ggrepel, ggincerta, hexmap.
# Versions this stand was rendered with:
#   sf 1.1.4, ggplot2 4.0.5, ggincerta 0.2.2, hexmap 0.0.0.9000 (GitHub).

suppressPackageStartupMessages({
  library(jsonlite)
  library(sf)
  library(dplyr)
  library(ggplot2)
  library(ggrepel)
  library(ggincerta)
  library(hexmap)
})

sf_use_s2(FALSE) # GEOS planar predicates; the region GeoJSON has self-touching rings

ROOT <- normalizePath(".")
OUT <- file.path(ROOT, "design-plans", "r-spatial-map")
if (!file.exists(file.path(ROOT, "public", "assets", "vacancies.json"))) {
  stop("Run from the vacancy-map repository root (public/assets/vacancies.json not found).")
}
dir.create(OUT, recursive = TRUE, showWarnings = FALSE)

LOG <- character()
note <- function(...) {
  msg <- paste0(...)
  cat(msg, "\n")
  LOG <<- c(LOG, msg)
}
check <- function(cond, msg) {
  if (!isTRUE(cond)) stop("CHECK FAILED: ", msg, call. = FALSE)
  note("OK: ", msg)
}

num_or_na <- function(x) if (is.null(x) || length(x) == 0) NA_real_ else as.numeric(x)
chr_or_empty <- function(x) if (is.null(x) || length(x) == 0) "" else as.character(x)

# Equal-area Albers conic for Russia. Same CRS for creation (hexmap) and display (coord_sf).
CRS_EA <- "+proj=aea +lat_1=50 +lat_2=70 +lat_0=55 +lon_0=100 +datum=WGS84 +units=m +no_defs"

# ---------------------------------------------------------------------------
# Phase 2: data, sf objects, joins by code, checks
# ---------------------------------------------------------------------------

v <- fromJSON(file.path(ROOT, "public", "assets", "vacancies.json"), simplifyVector = FALSE)

cities <- do.call(rbind, lapply(seq_along(v$cities), function(i) {
  c <- v$cities[[i]]
  data.frame(
    city_idx = i - 1L,
    city = as.character(c[[1]]),
    lat = as.numeric(c[[2]]),
    lng = as.numeric(c[[3]]),
    count = as.integer(c[[4]]),
    # cities[city_idx] = [name, lat, lng, count, median, with_salary]
    median_published = num_or_na(c[[5]]),
    with_salary_published = as.integer(c[[6]]),
    stringsAsFactors = FALSE
  )
}))

vac <- do.call(rbind, lapply(v$vacancies, function(r) {
  # vacancies row: [id, title, city_idx, lat, lng, company, salary_from, salary_to,
  #                 mid, grade, workplace, url, published, role, exp, currency]
  data.frame(
    id = as.character(r[[1]]),
    title = as.character(r[[2]]),
    city_idx = as.integer(r[[3]]),
    lat = as.numeric(r[[4]]),
    lng = as.numeric(r[[5]]),
    company = chr_or_empty(r[[6]]),
    salary_from = num_or_na(r[[7]]),
    salary_to = num_or_na(r[[8]]),
    mid = num_or_na(r[[9]]),
    currency = chr_or_empty(r[[16]]),
    stringsAsFactors = FALSE
  )
}))

note(sprintf("snapshot generated: %s", v$generated))
note(sprintf("input: %d cities, %d vacancies", nrow(cities), nrow(vac)))
note(sprintf("vacancies with gross RUR mid: %d; cities with >=1 such salary: %d",
             sum(!is.na(vac$mid)), sum(cities$with_salary_published > 0)))

# --- Join 1: vacancies -> cities by city_idx code (not by name) ---
check(nrow(vac) == length(v$vacancies), "vacancy rows parsed == snapshot rows")
check(all(vac$city_idx %in% cities$city_idx), "every city_idx in vacancies exists in cities")
check(nrow(anti_join(vac, cities, by = "city_idx")) == 0L, "anti_join(vacancies, cities, by='city_idx') is empty")
check(sum(cities$count) == nrow(vac), "sum(cities$count) == nrow(vacancies)")
check(nrow(cities) == length(unique(cities$city_idx)), "city_idx is a unique key")

city_recomputed <- vac |>
  group_by(city_idx) |>
  summarise(
    n_vac = n(),
    n_sal = sum(!is.na(mid)),
    median_recomputed = ifelse(n_sal >= 3, median(mid, na.rm = TRUE), NA_real_),
    .groups = "drop"
  )
city_check <- cities |>
  left_join(city_recomputed, by = "city_idx")
check(nrow(city_check) == nrow(cities), "city join preserves nrow")
check(!anyNA(city_check$n_vac), "no city without vacancies after join")
check(all(city_check$count == city_check$n_vac), "city counts recomputed from vacancies match")
check(all(city_check$with_salary_published == city_check$n_sal), "city salary counts recomputed match")
check(max(abs(city_check$median_published - city_check$median_recomputed), na.rm = TRUE) < 0.51,
      "published city medians match recomputed medians (rounding <= 0.5)")
note(sprintf("cities with reliable city median (n_salary >= 3): %d of %d",
             sum(city_recomputed$n_sal >= 3L), nrow(cities)))

# --- Boundaries ---
reg_raw <- read_sf(file.path(ROOT, "data", "geo", "russia.geojson"))
check(!any(duplicated(reg_raw$cartodb_id)), "region code (cartodb_id) is unique")
check(!any(duplicated(reg_raw$name)), "region names are unique")
n_invalid_before <- sum(!st_is_valid(reg_raw))
note(sprintf("region polygons: %d features, %d invalid geometries before st_make_valid", nrow(reg_raw), n_invalid_before))
reg <- reg_raw |>
  transmute(region_code = as.character(cartodb_id), region = as.character(name)) |>
  st_transform(CRS_EA) |>
  st_make_valid()
check(nrow(reg) == nrow(reg_raw), "st_transform + st_make_valid preserve region nrow")
check(all(st_is_valid(reg)), "all region geometries valid after st_make_valid")
check(identical(st_crs(reg), st_crs(CRS_EA)), "region CRS is Albers equal-area")

city_ea <- st_as_sf(cities, coords = c("lng", "lat"), crs = 4326, remove = FALSE) |>
  st_transform(CRS_EA)
stopifnot(identical(st_crs(city_ea), st_crs(reg)))

# --- Join 2: cities -> regions spatially, by polygon code (st_intersects) ---
city_joined <- st_join(city_ea, reg["region_code"], join = st_intersects, left = TRUE)
check(nrow(city_joined) == nrow(city_ea), "spatial join does not duplicate city rows")
check(!anyDuplicated(city_joined$city_idx), "each city matches at most one region")
unmatched <- city_joined |>
  st_drop_geometry() |>
  filter(is.na(region_code)) |>
  select(city_idx, city, count, lat, lng)
check(nrow(unmatched) == 2L, "exactly the 2 known cities fall outside the region contour")
check(setequal(unmatched$city, c("Симферополь", "Донецк")),
      "outside-contour cities are Симферополь and Донецк (not silently assigned)")
note(sprintf("outside-contour cities: %s; their vacancies: %d (excluded from regional aggregates, still on point map)",
             paste(unmatched$city, collapse = ", "), sum(unmatched$count)))
moscow_code <- reg$region_code[reg$region == "Москва"]
moscow_cities <- city_joined |>
  st_drop_geometry() |>
  filter(region_code == moscow_code) |>
  pull(city)
note(sprintf("caveat: cities spatially inside region 'Москва' polygon (join by coordinates, not by name): %s",
             paste(moscow_cities, collapse = ", ")))

city_region <- city_joined |>
  st_drop_geometry() |>
  select(city_idx, region_code)
vac_region <- vac |>
  left_join(city_region, by = "city_idx")
check(nrow(vac_region) == nrow(vac), "vacancy -> region join preserves vacancy rows")

region_agg <- vac_region |>
  filter(!is.na(region_code)) |>
  group_by(region_code) |>
  summarise(vacancies = n(), .groups = "drop")
check(nrow(anti_join(region_agg, st_drop_geometry(reg), by = "region_code")) == 0L,
      "anti_join(region aggregates, regions, by='region_code') is empty")
check(sum(region_agg$vacancies) + sum(unmatched$count) == nrow(vac),
      "region-assigned vacancies + outside-contour vacancies == all vacancies")

reg_stats <- reg |>
  left_join(region_agg, by = "region_code") |>
  mutate(vacancies = ifelse(is.na(vacancies), 0L, vacancies))
check(nrow(reg_stats) == nrow(reg), "region join preserves nrow (83 regions)")
check(sum(reg_stats$vacancies) == sum(region_agg$vacancies), "hexmap input total equals assigned vacancies")
note(sprintf("regions: %d; regions with >=1 vacancy: %d; zero-vacancy regions: %d",
             nrow(reg_stats), sum(reg_stats$vacancies > 0), sum(reg_stats$vacancies == 0)))

# --- Salary estimate per region: median + bootstrap SE, only where n >= 3 ---
# Same n >= 3 rule as the site ("median over fewer than 3 salary rows is noise").
set.seed(2026)
BOOTSTRAP_B <- 2000L
boot_median <- function(x, B = BOOTSTRAP_B) {
  x <- x[!is.na(x)]
  n <- length(x)
  if (n < 3L) return(c(med = NA_real_, se = NA_real_, n = n))
  med <- median(x)
  bs <- replicate(B, median(sample(x, n, replace = TRUE)))
  q <- quantile(bs, c(0.025, 0.975), names = FALSE, type = 7)
  c(med = med, se = (q[2] - q[1]) / (2 * 1.96), n = n)
}

sal_rows <- vac_region |>
  filter(!is.na(region_code), !is.na(mid))
sal_by_region <- split(sal_rows$mid, sal_rows$region_code)
sal_region <- do.call(rbind, lapply(names(sal_by_region), function(code) {
  s <- boot_median(sal_by_region[[code]])
  data.frame(
    region_code = code,
    n_salary = as.integer(s[["n"]]),
    median_salary = as.numeric(s[["med"]]),
    se_salary = as.numeric(s[["se"]]),
    stringsAsFactors = FALSE
  )
}))
sal_est <- sal_region |>
  filter(n_salary >= 3L, !is.na(median_salary), !is.na(se_salary)) |>
  mutate(median_k = median_salary / 1000, se_k = se_salary / 1000) |>
  arrange(desc(n_salary))

check(nrow(anti_join(sal_est, st_drop_geometry(reg), by = "region_code")) == 0L,
      "salary estimate regions all exist in region codes")
check(all(sal_est$n_salary >= 3L), "salary estimates only where n_salary >= 3")

reg_salary <- reg_stats |>
  left_join(sal_est |> select(region_code, n_salary, median_salary, se_salary, median_k, se_k),
            by = "region_code")
check(nrow(reg_salary) == nrow(reg_stats), "salary join preserves nrow")
check("region" %in% names(reg_salary), "salary table keeps region name column")

note(sprintf("regions with median salary (n_salary >= 3): %d of %d",
             sum(!is.na(reg_salary$median_k)), nrow(reg_salary)))
for (i in seq_len(nrow(sal_est))) {
  rname <- reg$region[match(sal_est$region_code[i], reg$region_code)]
  note(sprintf("  %s: n=%d, median=%.0f, SE=%.0f (thousand RUB), 95%% bootstrap CI = %.0f..%.0f",
               rname, sal_est$n_salary[i], sal_est$median_salary[i], sal_est$se_salary[i],
               sal_est$median_salary[i] - 1.96 * sal_est$se_salary[i],
               sal_est$median_salary[i] + 1.96 * sal_est$se_salary[i]))
}

# Save the estimate table next to the maps.
write.csv(
  reg_salary |>
    filter(!is.na(median_k)) |>
    st_drop_geometry() |>
    transmute(region, n_salary, median_salary, se_salary, ci_low = median_salary - 1.96 * se_salary,
              ci_high = median_salary + 1.96 * se_salary) |>
    arrange(desc(n_salary)),
  file.path(OUT, "salary_estimates.csv"), row.names = FALSE, fileEncoding = "UTF-8"
)

# --- Mercator vs equal-area: what the main-page map's CRS does to ground area ---
meta <- fromJSON(file.path(ROOT, "public", "assets", "map-meta.json"))
sec2 <- function(lat) 1 / cos(lat * pi / 180)^2
focus_sec2 <- sec2(c(meta$focus$latMin, meta$focus$latMax))
city_lat_range <- range(cities$lat)
city_sec2 <- sec2(city_lat_range)
note(sprintf(paste0("Web Mercator area scale (1/cos^2 lat): focus %.2f..%.2f N -> %.2fx..%.2fx ",
                    "(spread %.1fx); cities %.2f..%.2f N -> %.2fx..%.2fx (spread %.1fx)"),
             meta$focus$latMin, meta$focus$latMax, focus_sec2[1], focus_sec2[2],
             focus_sec2[2] / focus_sec2[1],
             city_lat_range[1], city_lat_range[2], city_sec2[1], city_sec2[2],
             city_sec2[2] / city_sec2[1]))

# ---------------------------------------------------------------------------
# Shared look
# ---------------------------------------------------------------------------

BASE_FILL <- "#e9e3d5"
INK <- "#1d2a2f"
MUTED <- "#4a5559"
TITLE_CEX <- 16
BASE_THEME <- function() {
  theme_void(base_size = 12) +
    theme(
      plot.margin = margin(18, 18, 12, 18),
      plot.title = element_text(face = "bold", size = TITLE_CEX, colour = INK,
                                margin = margin(b = 4)),
      plot.subtitle = element_text(size = 10, colour = MUTED, lineheight = 1.15,
                                   margin = margin(b = 8)),
      plot.caption = element_text(size = 8, colour = "#5b6366", hjust = 0, lineheight = 1.2,
                                  margin = margin(t = 8)),
      plot.caption.position = "plot",
      plot.title.position = "plot",
      legend.text = element_text(size = 8, colour = INK),
      legend.title = element_text(size = 9, face = "bold", colour = INK)
    )
}

fmt_n <- function(x) format(x, big.mark = " ", scientific = FALSE, trim = TRUE)

# ---------------------------------------------------------------------------
# 1. Equal-area city bubble map: "Where are the vacancies?"
# ---------------------------------------------------------------------------

city_xy <- st_coordinates(city_ea)
city_ea$x <- city_xy[, 1]
city_ea$y <- city_xy[, 2]
top_cities <- city_ea |>
  st_drop_geometry() |>
  arrange(desc(count), city) |>
  slice_head(n = 7) |>
  mutate(
    label = paste0(city, " · ", fmt_n(count)),
    # Nudges in Albers metres so labels clear the scaled circles (largest circle is ~13 mm).
    nudge_x = case_when(
      city == "Москва" ~ -520000,
      city == "Санкт-Петербург" ~ -360000,
      city == "Екатеринбург" ~ 360000,
      city == "Ижевск" ~ 260000,
      city == "Новосибирск" ~ -300000,
      city == "Казань" ~ -320000,
      city == "Нижний Новгород" ~ 380000,
      TRUE ~ 0
    ),
    nudge_y = case_when(
      city == "Москва" ~ 300000,
      city == "Санкт-Петербург" ~ 170000,
      city == "Екатеринбург" ~ -260000,
      city == "Ижевск" ~ 240000,
      city == "Новосибирск" ~ -260000,
      city == "Казань" ~ -300000,
      city == "Нижний Новгород" ~ -300000,
      TRUE ~ 0
    )
  )

max_city <- max(cities$count)
size_breaks <- unique(c(1, 5, 10, 50, 100, max_city))
size_breaks <- size_breaks[size_breaks <= max_city]

p1 <- ggplot() +
  geom_sf(data = reg, fill = BASE_FILL, colour = "white", linewidth = 0.22) +
  geom_sf(data = city_ea, aes(size = count), shape = 21, fill = "#0c6577", colour = "white",
          alpha = 0.9, stroke = 0.35) +
  scale_size(
    range = c(2.2, 13), trans = "sqrt", breaks = size_breaks,
    labels = fmt_n, name = "Вакансий в городе"
  ) +
  geom_label_repel(
    data = top_cities, aes(x, y, label = label),
    nudge_x = top_cities$nudge_x, nudge_y = top_cities$nudge_y,
    size = 2.8, fontface = "bold", colour = INK,
    box.padding = 0.3, point.padding = 0.2, min.segment.length = 0,
    seed = 2026, max.overlaps = Inf, fill = "white", label.size = 0, alpha = 0.9
  ) +
  coord_sf(datum = NA, expand = FALSE) +
  BASE_THEME() +
  theme(
    legend.position = "bottom",
    legend.direction = "horizontal",
    legend.title = element_text(size = 9, face = "bold", margin = margin(r = 8))
  ) +
  guides(size = guide_legend(
    nrow = 1, byrow = TRUE, title.position = "left",
    override.aes = list(shape = 21, fill = "#0c6577", colour = "white", alpha = 0.9)
  )) +
  labs(
    title = "Где ищут аналитиков: вакансии по городам",
    subtitle = sprintf(
      "Снимок %s · %d вакансий · %d городов · равновеликая проекция Albers (lat_1=50, lat_2=70, lon_0=100)",
      v$generated, nrow(vac), nrow(cities)
    ),
    caption = paste0(
      "Площадь кружка пропорциональна числу вакансий (шкала радиусов — корень из числа).\n",
      "Счёт — полная перепись снимка, а не выборочная оценка, поэтому неопределённость не кодируется.\n",
      "Границы: click_that_hood (codeforgermany), не официальный национальный источник. ",
      "Точки вне контура (Симферополь, Донецк) видны на карте, но в региональных агрегатах не участвуют."
    )
  )

ggsave(file.path(OUT, "01_cities_equal_area.png"), p1, width = 12, height = 8.5,
       units = "in", dpi = 150, bg = "white")
note("rendered 01_cities_equal_area.png")

# ---------------------------------------------------------------------------
# 2. Equal-weight hexmap of regions (one hex = one region, not land area)
# ---------------------------------------------------------------------------

set.seed(2026)
hex_regions <- hexmap(reg_stats, layout_diffusion(), crs = CRS_EA)
check(nrow(hex_regions) == nrow(reg_stats), "hexmap preserves region rows")
check(identical(st_crs(hex_regions), st_crs(reg_stats)), "hexmap CRS == region equal-area CRS")
check(all(st_is_valid(hex_regions)), "hexmap geometries are valid")
hex_area_ratio <- max(as.numeric(st_area(hex_regions))) / min(as.numeric(st_area(hex_regions)))
check(abs(hex_area_ratio - 1) < 1e-6,
      sprintf("hexmap hexes have equal area in Albers (max/min = %.6f)", hex_area_ratio))

hex_region_lab <- hex_regions |>
  filter(region_code %in% (reg_stats |>
    arrange(desc(vacancies), region) |>
    slice_head(n = 6) |>
    pull(region_code))) |>
  mutate(label = paste0(region, "\n", fmt_n(vacancies)))
hxy <- st_coordinates(st_point_on_surface(st_geometry(hex_region_lab)))
hex_region_lab$x <- hxy[, 1]
hex_region_lab$y <- hxy[, 2]

p2 <- ggplot(hex_regions) +
  geom_sf(aes(fill = vacancies), colour = "white", linewidth = 0.35) +
  scale_fill_gradient(
    low = "#f1ecdf", high = "#0a5563", trans = "log1p",
    breaks = unique(c(0, 1, 5, 10, 50, 100, max(reg_stats$vacancies))),
    labels = fmt_n, name = "Вакансий в регионе"
  ) +
  geom_label_repel(
    data = hex_region_lab, aes(x, y, label = label),
    size = 2.6, fontface = "bold", colour = INK, lineheight = 0.9,
    box.padding = 0.3, min.segment.length = 0, seed = 2026, max.overlaps = Inf,
    fill = "white", label.size = 0, alpha = 0.88
  ) +
  coord_sf(crs = CRS_EA, datum = NA, expand = FALSE) +
  BASE_THEME() +
  theme(legend.position = "right") +
  labs(
    title = "Кто получает вакансии: один регион — один гекс",
    subtitle = sprintf(
      "Равновесный hexmap (hexmap::layout_diffusion), CRS Albers equal-area · %d регионов; с вакансиями %d, ноль — %d · log1p-шкала заливки",
      nrow(reg_stats), sum(reg_stats$vacancies > 0), sum(reg_stats$vacancies == 0)
    ),
    caption = paste0(
      "Гекс — абстрактная равновесная диаграмма, а не граница и не расстояние: один регион = один гекс.\n",
      sprintf(
        "Заливка — число вакансий, отнесённых к региону пространственным соединением городов (st_intersects): %d из %d. ",
        sum(reg_stats$vacancies), nrow(vac)
      ),
      sprintf(
        "Вне контура границ остались %d вакансии (Симферополь, Донецк); они в гексы не входят.\nИсточник границ: click_that_hood (codeforgermany).",
        sum(unmatched$count)
      )
    )
  )

ggsave(file.path(OUT, "02_regions_hexmap.png"), p2, width = 12, height = 8,
       units = "in", dpi = 150, bg = "white")
note("rendered 02_regions_hexmap.png")

# ---------------------------------------------------------------------------
# 3. Region salary medians with uncertainty: VSUP choropleth
#    (estimate + bootstrap SE; noisy small-n regions are desaturated/lightened)
# ---------------------------------------------------------------------------

reg_est <- reg_salary |> filter(!is.na(median_k), !is.na(se_k))
check(nrow(reg_est) == nrow(sal_est), "estimate table row count matches nrow(sal_est)")

lab3_xy <- st_coordinates(st_point_on_surface(st_geometry(reg_est)))
lab3 <- reg_est |>
  st_drop_geometry() |>
  transmute(
    x = lab3_xy[, 1], y = lab3_xy[, 2],
    label = sprintf("%s\n%.0f ± %.0f", region, median_k, se_k)
  )

p3 <- ggplot() +
  geom_sf(data = reg_salary, fill = BASE_FILL, colour = "white", linewidth = 0.22) +
  geom_sf(data = reg_est, aes(fill = duo(median_k, se_k)), colour = "white", linewidth = 0.4) +
  scale_fill_vsup(
    layers = 3, branch = 2,
    title_value = "Медиана, тыс. руб.", title_uncertainty = "SE, тыс. руб."
  ) +
  geom_text_repel(
    data = lab3, aes(x, y, label = label),
    size = 2.9, fontface = "bold", colour = INK, lineheight = 0.95,
    box.padding = 0.45, point.padding = 0.2, min.segment.length = 0,
    seed = 2026, max.overlaps = Inf, bg.colour = "white", bg.r = 0.12
  ) +
  coord_sf(datum = NA, expand = FALSE) +
  BASE_THEME() +
  theme(
    legend.position = "right",
    legend.key.width = grid::unit(5.2, "cm"),
    legend.key.height = grid::unit(5.2, "cm"),
    legend.title = element_text(size = 9, face = "bold"),
    legend.margin = margin(8, 8, 8, 8)
  ) +
  labs(
    title = "Где платят больше — и насколько этому верить",
    subtitle = sprintf(
      "VSUP (ggincerta): медиана и SE по региону, где вилок с зарплатой ≥ 3 · цветных регионов %d из %d · бутстреп %d повторов, seed 2026",
      nrow(reg_est), nrow(reg_salary), BOOTSTRAP_B
    ),
    caption = paste0(
      "Цветные регионы: заливка кодирует и медиану (оттенок), и SE (насыщенность/светлота): шумные оценки светлеют, их нельзя переоценивать.\n",
      sprintf(
        "Светло-бежевые регионы — медианы нет: в снимке меньше 3 вилок с зарплатой (всего вилок с gross-RUR mid — %d). ",
        sum(!is.na(vac$mid))
      ),
      "SE = (95% бутстреп-интервал) / (2·1.96). Подписи: регион, медиана ± SE, тыс. руб.\n",
      "Источник вилок: hh.ru (gross-adjusted mid из public/assets/vacancies.json); регионы — st_intersects по контуру click_that_hood."
    )
  )

ggsave(file.path(OUT, "03_salary_vsup.png"), p3, width = 13.5, height = 8.5,
       units = "in", dpi = 150, bg = "white")
note("rendered 03_salary_vsup.png")

# ---------------------------------------------------------------------------
# 4. Hexmap + pixel: equal weight per region, pixel texture = uncertainty
# ---------------------------------------------------------------------------

hex_salary <- hex_regions |>
  left_join(sal_est |> select(region_code, median_k, se_k, n_salary), by = "region_code")
check(nrow(hex_salary) == nrow(hex_regions), "salary join onto hexmap preserves nrow")
hex_est <- hex_salary |> filter(!is.na(median_k), !is.na(se_k))

lab4_xy <- st_coordinates(st_point_on_surface(st_geometry(hex_est)))
lab4 <- hex_est |>
  st_drop_geometry() |>
  transmute(
    x = lab4_xy[, 1], y = lab4_xy[, 2],
    label = sprintf("%s\n%.0f ± %.0f", region, median_k, se_k)
  )

p4 <- ggplot() +
  geom_sf(data = hex_salary, fill = BASE_FILL, colour = "white", linewidth = 0.3) +
  geom_sf_pixel(
    data = hex_est, aes(fill = duo_pixel(median_k, se_k)),
    n = 80, distribution = "normal", seed = 2026
  ) +
  geom_sf(data = hex_est, fill = NA, colour = "white", linewidth = 0.45, inherit.aes = FALSE) +
  scale_fill_pixel(
    palette = "YlGnBu", direction = 1,
    name = "Медиана, тыс. руб.\n(пиксель — выборка из N(медиана, SE²))"
  ) +
  geom_label_repel(
    data = lab4, aes(x, y, label = label),
    size = 2.6, fontface = "bold", colour = INK, lineheight = 0.95,
    box.padding = 0.35, point.padding = 0.15, min.segment.length = 0,
    seed = 2026, max.overlaps = Inf,
    fill = "white", label.size = 0, alpha = 0.88
  ) +
  coord_sf(crs = CRS_EA, datum = NA, expand = FALSE) +
  BASE_THEME() +
  theme(legend.position = "right") +
  labs(
    title = "Равные гексы + пиксельная неопределённость",
    subtitle = sprintf(
      "Один гекс = один регион, CRS Albers equal-area · цветных гексов %d из %d · n = 80 пикселей на гекс, distribution = normal, seed 2026",
      nrow(hex_est), nrow(hex_salary)
    ),
    caption = paste0(
      "Пиксели внутри цветного гекса — выборки из N(медиана, SE²): чем выше SE, тем пестрее и бледнее гекс (шум видно, а не спрятано).\n",
      "Бежевые гексы — медианы нет (меньше 3 вилок с зарплатой в регионе); гекс одинакового размера у всех 83 регионов — это равный вес, не площадь земли.\n",
      "SE — бутстреп медианы (2000 повторов, seed 2026), тот же расчёт, что на VSUP-карте (03_salary_vsup.png)."
    )
  )

ggsave(file.path(OUT, "04_salary_hex_pixel.png"), p4, width = 12.5, height = 8,
       units = "in", dpi = 150, bg = "white")
note("rendered 04_salary_hex_pixel.png")

# Mirror the rendered maps into the site's public assets for the /eda/ Geography tab.
SITE_MAPS <- c(
  "01_cities_equal_area.png" = "cities-equal-area.png",
  "02_regions_hexmap.png" = "regions-hexmap.png",
  "03_salary_vsup.png" = "salary-vsup.png",
  "04_salary_hex_pixel.png" = "salary-hex-pixel.png"
)
site_dir <- file.path(ROOT, "public", "assets", "r-spatial-map")
dir.create(site_dir, recursive = TRUE, showWarnings = FALSE)
for (src in names(SITE_MAPS)) {
  dst_png <- file.path(site_dir, SITE_MAPS[[src]])
  stopifnot(file.copy(file.path(OUT, src), dst_png, overwrite = TRUE))
  dst_webp <- sub("\\.png$", ".webp", dst_png)
  if (nzchar(Sys.which("cwebp"))) {
    status <- system2("cwebp", c("-quiet", "-q", "92", "-metadata", "none",
                                 shQuote(dst_png), "-o", shQuote(dst_webp)))
    if (status != 0) warning("cwebp failed for ", dst_png)
  }
}
note(sprintf("mirrored %d maps to public/assets/r-spatial-map/ (PNG + WebP when cwebp is available)",
             length(SITE_MAPS)))

writeLines(LOG, file.path(OUT, "checks.txt"), useBytes = TRUE)
cat("\nDONE. Outputs in ", OUT, "\n", sep = "")
