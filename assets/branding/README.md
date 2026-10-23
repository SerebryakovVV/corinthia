# Corinthia app icon

The artwork is `corinthia-capital-master.png`; the final icon export is `corinthia-capital.png`. The master is the supplied image selected by the user, preserved unchanged. It was created earlier with the built-in ImageGen tool. The export normalizes near-opaque pixels to full opacity while preserving the transparent outer corners and smooth edges.

The museum photograph in `references/` belongs to a previous icon design and is not used by the selected artwork.

## Packaged assets

Desktop PNG sizes, Windows ICO, macOS ICNS, and Windows tile assets are in `src-tauri/icons/corinthia/`. Tauri references the desktop assets in `src-tauri/tauri.conf.json`. The browser favicon is `public/corinthia.ico`.

To regenerate the icon sizes from the master artwork (Python needs Pillow):

```sh
python assets/branding/prepare_icon.py
npm run tauri -- icon assets/branding/corinthia-capital.png --output src-tauri/icons/corinthia
```

The command also creates optional Android and iOS assets; those directories are not used by this desktop project. Copy the generated `icon.ico` to `public/corinthia.ico` after regeneration.

## Design brief

A symmetric ivory Corinthian capital with a stepped abacus, corner volutes, two bold tiers of stylized acanthus leaves, and a short fluted neck on a slate-blue rounded square. A continuous opaque stone core sits behind the leaves, with no blue gaps inside the capital. This summarizes the earlier ImageGen design; it is not an exact generation prompt.
