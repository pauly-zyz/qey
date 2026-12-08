# QKEY brand assets (DEX Screener)

| File              | Size      | Use                           |
| ----------------- | --------- | ----------------------------- |
| `qkey-logo.png`   | 1000x1000 | token logo (1:1, static)      |
| `qkey-logo.gif`   | 500x500   | token logo (1:1, 3 s loop)    |
| `qkey-banner.png` | 1500x500  | header banner (3:1, static)   |
| `qkey-banner.gif` | 1500x500  | header banner (3:1, 6 s loop) |

All files are under 4.5 MB. Colors: mint `#7cf3c8`, periwinkle `#8b9bff`, ink `#05070a`
(same as the web app).

Regenerate (needs Playwright + ffmpeg and the Inter Display / JetBrains Mono fonts):

```bash
node marketing/brand/src/render.mjs
```
