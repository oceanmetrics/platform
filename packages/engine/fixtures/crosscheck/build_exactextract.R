#!/usr/bin/env Rscript
# build the engine's cross-check fixture with exactextractr, not with the engine ----
#
# usage: Rscript fixtures/crosscheck/build_exactextract.R        (from packages/engine, or anywhere)
#
# writes fixtures/crosscheck/exactextract.json next to this script. nothing here re-implements the
# engine: the fraction of every grid cell inside a sanctuary outline is exactextractr's
# coverage_fraction, and the day's statistics are base R over the cells it returns. the TypeScript
# engine (gridMask and the stats_daily template) is asserted to reproduce them in
# test/crosscheck.test.ts.
#
# inputs, all in the repository:
#   ../FKNMS.geojson, ../CINMS.geojson, ../HIHWNMS.geojson   NOAA sanctuary outlines (public domain)
#   crw_sst_fknms_20261218.nc    NOAA Coral Reef Watch daily 5 km SST, 18 Dec 2026, the box of the
#                                Florida Keys, as ERDDAP serves it in NetCDF (see README.md for the URL)

librarian::shelf(exactextractr, jsonlite, sf, terra, quiet = TRUE)

# paths ----
f_arg   <- sub("^--file=", "", grep("^--file=", commandArgs(FALSE), value = TRUE))
dir_out <- if (length(f_arg)) dirname(normalizePath(f_arg[1])) else normalizePath("fixtures/crosscheck")
dir_fix <- dirname(dir_out)
f_nc    <- file.path(dir_out, "crw_sst_fknms_20261218.nc")
f_out   <- file.path(dir_out, "exactextract.json")
stopifnot(file.exists(f_nc))

# the CRW 5 km lattice: cell centres at ORIGIN + k * RES ----
RES    <- 0.05
ORIGIN <- -179.975

outline <- function(name) {
  g <- sf::st_read(file.path(dir_fix, paste0(name, ".geojson")), quiet = TRUE) |>
    sf::st_geometry() |>
    sf::st_union()
  sf::st_sf(geometry = g)
}

# a raster of ones on the lattice, a cell beyond the outline's box on every side (the engine's test axes)
lattice <- function(g) {
  bb <- sf::st_bbox(g)
  k  <- function(v) round((v - ORIGIN) / RES)
  x  <- ORIGIN + ((k(bb[["xmin"]]) - 1):(k(bb[["xmax"]]) + 1)) * RES
  y  <- ORIGIN_LAT + ((k_lat(bb[["ymin"]]) - 1):(k_lat(bb[["ymax"]]) + 1)) * RES
  r  <- terra::rast(
    xmin = min(x) - RES / 2, xmax = max(x) + RES / 2, ymin = min(y) - RES / 2, ymax = max(y) + RES / 2,
    resolution = RES, crs = "EPSG:4326")
  terra::values(r) <- 1
  r
}
# latitude shares the lattice (centres at -89.975 + k * 0.05, the same remainder as longitude)
ORIGIN_LAT <- ORIGIN
k_lat      <- function(v) round((v - ORIGIN_LAT) / RES)

# the cells an outline covers, with the fraction of each inside it ----
covered <- function(r, g) {
  d <- exactextractr::exact_extract(r, g, include_xy = TRUE)[[1]]
  names(d)[1] <- "value"
  d[d$coverage_fraction > 0, ]
}
cells_out <- function(d) {
  d <- d[order(-d$y, d$x), ]
  mapply(function(x, y, f) list(round(x, 3), round(y, 3), f), d$x, d$y, d$coverage_fraction, SIMPLIFY = FALSE) |>
    unname()
}
axes_out <- function(r) list(
  lon = round(terra::xFromCol(r, seq_len(ncol(r))), 3),
  lat = round(terra::yFromRow(r, seq_len(nrow(r))), 3))   # north to south, as ERDDAP's descending axis

cases <- list()

# Florida Keys with the day's real values ----
r_sst <- terra::rast(f_nc)
terra::crs(r_sst) <- "EPSG:4326"
g     <- outline("FKNMS")
d     <- covered(r_sst, g)
ok    <- d[!is.na(d$value), ]
cases$FKNMS <- list(
  axes  = axes_out(r_sst),
  cells = cells_out(d),
  day   = "2026-12-18",
  stats = list(
    n          = nrow(ok),
    mean       = mean(ok$value),
    mean_wt    = sum(ok$value * ok$coverage_fraction) / sum(ok$coverage_fraction),
    sd         = sd(ok$value),
    min        = min(ok$value),
    max        = max(ok$value),
    p10        = unname(quantile(ok$value, 0.10, type = 7)),
    p90        = unname(quantile(ok$value, 0.90, type = 7)),
    weight_sum = sum(ok$coverage_fraction)))

# two more outlines, fractions alone ----
for (name in c("CINMS", "HIHWNMS")) {
  g <- outline(name)
  r <- lattice(g)
  cases[[name]] <- list(axes = axes_out(r), cells = cells_out(covered(r, g)))
}

# write ----
out <- list(
  about = paste(
    "Fractions of CRW 5 km grid cells inside NOAA sanctuary outlines and one day's statistics, by exactextractr.",
    "Built by build_exactextract.R; never edit by hand."),
  built_with = list(
    r             = R.version.string,
    exactextractr = as.character(packageVersion("exactextractr")),
    terra         = as.character(packageVersion("terra")),
    sf            = as.character(packageVersion("sf"))),
  cases = cases)
jsonlite::write_json(out, f_out, auto_unbox = TRUE, digits = NA, pretty = FALSE)

for (name in names(cases)) {
  n <- length(cases[[name]]$cells)
  message(sprintf("%-8s %5d cells, fraction sum %.6f", name, n, sum(vapply(cases[[name]]$cells, function(c) c[[3]], 0))))
}
message(sprintf("FKNMS %s: n %d, mean %.6f, mean_wt %.6f", cases$FKNMS$day, cases$FKNMS$stats$n, cases$FKNMS$stats$mean, cases$FKNMS$stats$mean_wt))
message("wrote ", f_out, " (", file.size(f_out), " bytes)")
