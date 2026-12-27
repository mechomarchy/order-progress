# Order Progress

Zero-build unified bakery **Order Board** and **Mixed Pallets** progress tracker PWA styled in Omarchy **Flexoki Light** & **Flexoki Dark**.

**Live site:** https://mechomarchy.github.io/order-progress/

## Features

- **Three Workspace Views + Global Per-Device `All` / `Open` Filter**: Top bar switcher (`Alt+1` / `Alt+2` / `Alt+3`) for **Order Board**, **Split** (*Order Board on the left, Mixed Pallets on the right*), or **Mixed Pallets**, paired with a single global **All / Open** toggle stored strictly in local browser storage per computer so switching views never affects coworkers' screens.
- **Multi-Week Staging (`Current` + `+ Next Week` / Multiple Weeks Ahead)**: Stage next week's `WED` and `THURS` POs and Mixed Pallets orders ahead of time without overwriting the live **Current Week** while Wednesday/Thursday production is still finishing. Freezer cases and Mixed Pallets leftover `On Hand` (*On Hand − Ordered*) sync forward automatically, and **Roll Current → Make Active** alerts on any still-open items, saves a snapshot first, and promotes Next Week live across all devices.
- **Canonical US Foods & PFG PO Auto-Sort + Manual Reorder Freedom**: Automatically sorts Mixed Pallets active items (`Ordered > 0`) to the left column and inactive items to the right column in exact US Foods PO sequence (and sorts Order Board categories with active items on top in PO order, inactive below), while preserving full drag-and-drop manual reordering and one-click **↓ Sort PO** restore buttons on both boards.
- **Smart Day Defaults & Vertical Column Entry**: Clicking `+ Order` on any of the 5 orange Wednesday items (*6" Sub, House, Lincoln, Red Cow, Willy*) auto-selects `WED` and focuses pallet count immediately, while other items default to `THURS` (or `PFG` in PFG categories) alongside a 4-way `WED | THURS | PFG | None` selector. Pressing `Enter` on Mixed Pallets steps vertically straight down the same column.
- **Omarchy Flexoki Light & Flexoki Dark**: 100% verbatim `/usr/share/omarchy/themes/flexoki-light/colors.toml` inks, `JetBrainsMono Nerd Font` / `JetBrains Mono` typography, unshaded bordered cards and inputs, sharp `2px` Hyprland-style active/inactive window borders, and an instant toggle to **Flexoki Dark**.
- **Rolling 5-Snapshot Archive (Daily Clock-Cycle Auto + Manual)**:
  - **Automatic Daily Pre-Edit Snapshot**: Tracks local wall-clock calendar day rollovers (even when left open overnight) and automatically captures the previous day's untouched boards right before your first edit/use of the new day.
  - **Manual Anytime Snapshots**: Click **+ Snapshot** anytime throughout the day.
  - **Read-Only 5-Slot Viewer**: Retains the 5 most recent snapshots (automatically cycling out anything older) and opens directly to the latest snapshot in a dedicated read-only viewer without ever overwriting or populating the live front page.
- **Clean Read-Only `View` Mode & Per-Device PIN Unlock**: Starts in distraction-free read-only `View` mode by default (hiding editing controls, snapshot buttons, and sync settings while live updates continue silently in the background); unlock editing per-device with your shared PIN.
- **Live Multi-Device Sync**: Zero-SDK Firebase Realtime Database REST + SSE sync across Order Board (`/order_boards/MAIN`), Mixed Pallets (`/mixed_pallets/MAIN`), and Snapshots (`/order_boards/MAIN_SNAPSHOTS`).
- **Printable Per-Order Pallet Lists**: Single-page US Letter printable sheets (`pallet-list.html`) styled consistently in Flexoki Light/Dark (`JetBrains Mono`), with right-aligned checkboxes, `Mixed Pallets` defaulting to `0` at the bottom right above `Total Pallet Count`, `6" Sub` pinned to the top on `WED`, and A→Z sorting on `THURS`.
