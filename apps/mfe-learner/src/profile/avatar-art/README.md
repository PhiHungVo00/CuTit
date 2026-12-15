# Cu Tít avatar raster assets

The untouched default portrait is shared with `packages/ui/assets/cutit/cutit-chan-dung.webp` via `CU_PORTRAIT`. Its SHA-256 begins `87fc73d4d0a9c49e`.

These transparent WebP layers are targeted artwork edits of that portrait, not a second mascot or third-party UI asset. The approved moss-green shirt and round-glasses choices (`green.webp`, `glasses.webp`) keep the approved full-portrait samples. The other raster variations retain the same framing. Backgrounds are the studio's own pastels. The browser only reads static bundled assets; it does not use an image generation provider at runtime.

The original pose, hat, scarf and outlines remain in the source. For mix-and-match, the editor uses aligned raster crops for eye/mouth, clothing and hat decoration, plus the thin glasses outline at the same anchor. Existing upload limits and server behavior are unchanged. This folder intentionally contains no original large PNG exports or learner images.

The bare portrait and hair/blouse variants provide matching bare short and long hairstyles, braids, ponytail, and a blouse with no hat or scarf pixels. The no-hat/no-scarf mode starts from these raster assets. The closed hat prop is sampled from the app hat, with its hidden underside restored. The renderer draws its underside behind hair and its brim in front. The checked scarf samples the canonical portrait separately; glasses stay independent. The Male/Female shortcuts set visual choices only, not account gender.

`items/` contains item-only thumbnail crops. The hat uses the standalone raster, the checked scarf samples and joins the two fabric panels from the official portrait, the glasses isolate the approved outline, and the bow/flower come from their transparent color masks. These are static display assets only. Choosing an item still uses the original composition and API.
