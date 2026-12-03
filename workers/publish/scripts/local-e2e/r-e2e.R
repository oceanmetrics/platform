# local end-to-end run of stacsdm4r against the om-sdm-publish Worker on 127.0.0.1 (docs/local-e2e.md)
suppressMessages(library(stacsdm4r))
api  <- Sys.getenv("E2E_API", "http://127.0.0.1:8799/v1")   # staging: its workers.dev url + /v1 (docs/deploy-checklist.md)
work <- file.path(Sys.getenv("E2E"), "r")
unlink(work, recursive = TRUE)
say  <- function(...) cat(sprintf(...), "\n")

props <- sdm_props(
  response_type    = "probability",
  method           = "gam",
  source_authority = "Example Marine Institute",
  taxon            = sdm_taxon("Gadus morhua", "Atlantic cod"),
  predictors       = c("depth", "bottom_temperature"),
  evaluation       = sdm_evaluation(sdm_metric("auc", 0.88, "cv")))
set.seed(1)
r    <- terra::rast(nrows = 60, ncols = 80, xmin = -71, xmax = -65, ymin = 40, ymax = 45,
                    crs = "EPSG:4326", vals = runif(4800))
cog  <- sdm_cog(r, file.path(work, "src", "gadus_morhua.tif"), web_mercator = FALSE)
item <- sdm_item_from_raster(cog, props, id = "e2e-gadus-morhua", datetime = "2019-01-01",
                             title = "Atlantic cod, probability of occurrence", version = "1")
bundle <- sdm_diagnostics(
  response_curves = list(sdm_response_curve("depth", x = c(0, 50, 100, 200), y = c(0.9, 0.7, 0.4, 0.1))),
  path = file.path(work, "src", "diagnostics.json"))
item <- sdm_add_diagnostic(item, file.path(work, "src", "diagnostics.json"))
catalog <- file.path(work, "catalog")
sdm_write_catalog(catalog, sdm_collection("e2e-models", "Local end-to-end models", list(item)), list(item))
v <- sdm_validate(catalog, advice = FALSE)
say("validate: ok=%s", v$ok)

me0 <- sdm_me(api = api)
say("me before: user=%s tier=%s used=%s quota=%s items=%s max_item=%s", me0$user, me0$tier, me0$used_bytes, me0$quota_bytes, me0$items, me0$max_item_bytes)
dry <- sdm_publish(catalog, "hosted", api = api, dry_run = TRUE)
say("dry run: %s", dry$quota$message)
out <- sdm_publish(catalog, "hosted", api = api)
print(out)
resp <- out$responses[[1]]
say("published: item_id=%s bytes=%s used=%s", resp$item_id, resp$bytes, resp$used_bytes)
say("links: %s", paste(names(resp$links$assets), unlist(resp$links$assets), sep = "=", collapse = " "))
me1 <- sdm_me(api = api)
say("me after: used=%s items=%s", me1$used_bytes, me1$items)

# read back from the local storage route: the Item, then each file, bytes and checksum
stored <- jsonlite::fromJSON(resp$links$item, simplifyVector = FALSE)
say("stored item: id=%s collection=%s review=%s", stored$id, stored$collection, stored$properties[["om:review_status"]])
local <- list(data = file.path(work, "src", "gadus_morhua.tif"), diagnostics = file.path(work, "src", "diagnostics.json"))
for (k in names(stored$assets)) {
  a   <- stored$assets[[k]]
  tmp <- tempfile()
  h   <- curl::curl_fetch_disk(a$href, tmp)
  same <- identical(unname(tools::md5sum(tmp)), unname(tools::md5sum(local[[k]])))
  say("asset %s: http=%s type=%s size=%s(file:size %s) identical=%s checksum_match=%s", k, h$status_code,
      curl::parse_headers_list(h$headers)[["content-type"]], file.size(tmp), a[["file:size"]], same,
      identical(a[["file:checksum"]], sdm_checksum(local[[k]])))
}
say("used_bytes == bytes: %s", identical(as.numeric(me1$used_bytes), as.numeric(resp$bytes)))
coll <- jsonlite::fromJSON(resp$links$collection, simplifyVector = FALSE)
say("collection: id=%s items=%s title=%s", coll$id, coll[["om:item_count"]], coll$title)
say("stored catalog validates: %s", sdm_validate(stored, advice = FALSE)$ok)
