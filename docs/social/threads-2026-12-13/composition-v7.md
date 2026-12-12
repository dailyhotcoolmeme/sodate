# Threads profile: original app logo composition

Output: profile-brand-v7.png
Public image: https://sodate-admin.pages.dev/media/social/threads-2026-12-13/profile-brand-v7.png

## Artwork source
The actual TopBar.tsx source is app/assets/logo-dating-wordmark.png.
Both the heart and the lettering are cropped directly from that transparent PNG and uniformly scaled. No text typesetting, AI redrawing, font replacement, recoloring, or shape modification is used for the final branding.
Heart: crop 270x231+0+0, trim, resize width 80, place x627/y632.
Wordmark: crop 772x231+270+0, trim, resize width 244, place x545/y728.
Both have horizontal center x667 on the paper card.

## Blank-card generation
Built-in image_gen edit was used ONLY to remove the old printing and produce profile-blank-card.png.
Prompt:
Edit only the ink on the held paper card. Remove the pink heart and all pink lettering from the card completely, leaving clean blank off-white paper with the existing subtle paper texture and shading. Do not place any new text, symbol or logo on the paper. Preserve the woman, face, hair, clothes, fingers, paper edges and size, cafe, framing, lighting and entire rest of photograph unchanged. This will be a blank-card base for exact original brand artwork to be composited separately; do not attempt to draw branding. Output the same square photograph with blank paper only.

## Exact composition
ImageMagick composites the two crops directly onto the blank-card base:
```sh
magick profile-blank-card.png \
  \( ../../../app/assets/logo-dating-wordmark.png -crop 270x231+0+0 +repage -trim +repage -resize 80x \) -geometry +627+632 -composite \
  \( ../../../app/assets/logo-dating-wordmark.png -crop 772x231+270+0 +repage -trim +repage -resize 244x \) -geometry +545+728 -composite \
  profile-brand-v7.png
```

Visually checked: the official heart is above the official lettering; both are centered. The original app artwork is unchanged except for uniform scaling.

