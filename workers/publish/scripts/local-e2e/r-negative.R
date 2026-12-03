# the refusals, from stacsdm4r against the local Worker (docs/local-e2e.md)
suppressMessages(library(stacsdm4r))
api  <- Sys.getenv("E2E_API", "http://127.0.0.1:8799/v1")
# where the public bucket is read: the local storage route, or on staging the bucket's r2.dev url
storage <- sub("/+$", "", Sys.getenv("E2E_STORAGE", "http://127.0.0.1:8799/_storage"))
work <- file.path(Sys.getenv("E2E"), "r-neg")
unlink(work, recursive = TRUE)
say  <- function(...) cat(sprintf(...), "\n")
caught <- function(expr) tryCatch({ expr; NULL }, error = function(e) e)
show <- function(what, e) {
  if (is.null(e)) return(say("%s: NO ERROR", what))
  say("%s: class=%s status=%s error=%s", what, paste(setdiff(class(e), c("rlang_error", "error", "condition")), collapse = ","),
      if (is.null(e$status)) "-" else e$status, if (is.null(e$error)) "-" else e$error)
  say("  message: %s", gsub("\\s+", " ", substr(paste(conditionMessage(e), collapse = " "), 1, 300)))
}
props <- sdm_props(response_type = "probability", method = "gam", source_authority = "Example Marine Institute",
                   taxon = sdm_taxon("Gadus morhua", "Atlantic cod"))
make <- function(id, n, dir) {
  set.seed(2)
  r    <- terra::rast(nrows = n, ncols = n, xmin = -71, xmax = -65, ymin = 40, ymax = 45, crs = "EPSG:4326", vals = runif(n * n))
  cog  <- sdm_cog(r, file.path(work, "src", paste0(id, ".tif")), web_mercator = FALSE)
  item <- sdm_item_from_raster(cog, props, id = id, datetime = "2019-01-01")
  sdm_write_catalog(dir, sdm_collection("e2e-refused", "Local end-to-end refusals", list(item)), list(item))
  dir
}

# 1. an invalid Item: the client stops it; with validate = FALSE the server answers 422 with pointers
bad  <- make("e2e-invalid", 40, file.path(work, "invalid"))
path <- list.files(bad, "e2e-invalid\\.json$", recursive = TRUE, full.names = TRUE)
doc  <- jsonlite::read_json(path)
doc$properties[["sdm:response_type"]] <- "likelihood"
doc$properties[["sdm:method"]] <- NULL
jsonlite::write_json(doc, path, auto_unbox = TRUE, digits = NA)
show("invalid, client", caught(sdm_publish(bad, "hosted", api = api)))
e <- caught(sdm_publish(bad, "hosted", api = api, validate = FALSE))
show("invalid, server", e)
if (!is.null(e$errors)) print(e$errors)
say("  response keys: %s", paste(names(e$response), collapse = ","))

# 2. over the 10 MB quota: the client's own check; then the server's 402 with the check switched off
big <- make("e2e-big", 1800, file.path(work, "big"))
say("big file: %s bytes", file.size(list.files(file.path(work, "src"), "e2e-big", full.names = TRUE)))
e <- caught(sdm_publish(big, "hosted", api = api))
show("quota, client", e); say("  upgrade_url: %s", e$upgrade_url)
options(stacsdm4r.quota_check = FALSE)
e <- caught(sdm_publish(big, "hosted", api = api))
options(stacsdm4r.quota_check = TRUE)
show("quota, server", e)
say("  quota_bytes=%s used_bytes=%s upgrade_url=%s", e$response$quota_bytes, e$response$used_bytes, e$response$upgrade_url)

# 3. a wrong token, and none
show("wrong token", caught(sdm_me(token = paste0("omp_", strrep("x", 43)), api = api)))
tok <- Sys.getenv("STACSDM_TOKEN"); Sys.unsetenv("STACSDM_TOKEN")
show("no token", caught(sdm_me(api = api)))
Sys.setenv(STACSDM_TOKEN = tok)

# 4. unpublish: the bytes come back
me0 <- sdm_me(api = api)
out <- sdm_unpublish(me0$user, "e2e-models", "e2e-gadus-morhua", api = api)
me1 <- sdm_me(api = api)
say("unpublish: deleted=%s released=%s used %s -> %s items %s -> %s", out$deleted, out$released_bytes, me0$used_bytes, me1$used_bytes, me0$items, me1$items)
say("  released == difference: %s", identical(as.numeric(out$released_bytes), as.numeric(me0$used_bytes) - as.numeric(me1$used_bytes)))
show("unpublish again", caught(sdm_unpublish(me0$user, "e2e-models", "e2e-gadus-morhua", api = api)))
h <- curl::curl_fetch_memory(sprintf("%s/community/%s/e2e-models/items/e2e-gadus-morhua/gadus_morhua.tif", storage, me0$user))
say("the file after unpublish: http %s", h$status_code)
