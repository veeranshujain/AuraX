# AuraX — Complete Digital Products Website Plan

Transform the AuraX 3D shelf hero into a complete, scrollable digital products storefront featuring live USD/INR/EUR currency switching, a searchable product grid, editorial brand and FAQ sections, and Firebase-backed customer login with a saved downloads library and order history.

## User Review & Critical Decisions

> [!IMPORTANT]
> Approving this plan will prompt you to confirm **Firebase setup** so we can provision Google Sign-In authentication and a Firestore database for customer libraries and orders.

- **Currency & Pricing (Confirmed)**: Prices default to **USD ($)** with a live header/footer currency switcher for **INR (₹)** and **EUR (€)** that converts shelf captions, catalog cards, product details, bag totals, and receipts consistently.
- **Customer Accounts & Persistence (Confirmed)**: Customers sign in with **Google Sign-In** (via Firebase Auth) to save their **Purchased Library** (instant file downloads + generated license keys) and **Order History** in Firestore. Guests can browse, inspect products, and build their bag freely before signing in at checkout.
- **Page Structure (Confirmed)**: Keeps the **3D Interactive Shelf Hero** as the full-screen opening section, followed below the fold by a scrollable editorial storefront (Filterable Catalog Grid, Format & Licensing Craft section, FAQ Accordion, and Footer).
- **Catalog Scope (Confirmed)**: Curated 12-product AuraX catalog across **Ebooks**, **Templates**, **Software**, and **Notes** (no creator admin dashboard).
- **Architecture Upgrade**: Moves the storefront into a modular React + TypeScript application while preserving 100% of the existing 3D shelf physics, procedural Risograph spine/cover artwork, custom ring cursor, masked caption animations, and ink-blot product detail reveal.

---

## 1. Overview & Core Concept

- **What It Does**: AuraX presents digital goods—ebooks, Notion/Figma templates, desktop/plugin software, and technical field notes—both as tactile, 3D-turnable collector slipcases on an endless interactive shelf and as a browsable editorial store below the fold.
- **Target Audience**: Independent designers, developers, writers, and founders looking for curated, DRM-free digital tools and reference editions.
- **Key Value**: Combines memorable tactile discovery (3D shelf + ink-blot product inspection) with frictionless digital commerce (multi-currency pricing, fast search/filtering, slide-over bag, and persistent customer download library).

---

## 2. User Experience & Visual Design

### Key User Flows

1. **Above-the-Fold 3D Shelf Hero**: Opens onto the warm paper canvas (`#EDEBE6`) with the lowered **AuraX** header (`Catalog`, `Library`, `Currency`, `Bag`), category tabs (`All`, `Ebooks`, `Templates`, `Software`, `Notes`), the 3D turning shelf, masked captions, and a subtle `Explore Full Store ↓` cue at the bottom.
2. **Product Inspection (Ink-Blot Sheet)**: Clicking an active cover, inspect ring, or catalog card opens the full-screen paper detail sheet (`#F4F2ED`) with clipped rotation expansion, masked text reveals, SVG ink-blot poster reveal, live converted price, included deliverables, and `Add to Bag` / `In Library` status.
3. **Scrollable Storefront Below the Fold**:
   - **Store Catalog Grid**: Search input, category filter tabs, sort selector (`Featured`, `Price: Low–High`, `Price: High–Low`), and a 3-column (desktop) / 2-column (tablet) / 1-column (mobile) grid displaying each product's Risograph cover artwork, format metadata, converted price, `Inspect` action, and `Add to Bag` button.
   - **Licensing & Delivery Craft**: Clean 3-column editorial strip detailing DRM-free formats, perpetual updates, and commercial usage rights.
   - **FAQ Accordion**: Interactive hairline-ruled questions covering refunds, team seats, formats, and currency billing.
   - **Footer**: Copyright, navigation anchors, currency switcher, and support/license links.
4. **Shopping Bag & Checkout Drawer**: Slide-over drawer with quantity steppers, itemized subtotal in the active currency, delivery email display, and `Complete Purchase` flow. Guests are prompted with a single click to sign in with Google before finalizing their order; completed orders persist to Firestore and immediately unlock items in the customer's **Library**.
5. **Customer Library & Orders Drawer**: Accessible from the top bar (`Library`), showing all owned digital products with one-click file package downloads (generated instant manifest/readme/asset bundles), license keys, and past order receipts.

### Visual Identity & Theme

- **Aesthetic Direction**: Tactile Swiss-Japanese print catalog on warm rag paper—hairline 1px ink borders, subtle paper grain, zero pill badge clutter, and crisp editorial contrast.
- **Color Palette**:
  - `--paper`: `#EDEBE6` (primary canvas)
  - `--sheet`: `#F4F2ED` (detail sheet, drawers, elevated surfaces)
  - `--ink`: `#141414` (primary text and 1px rules)
  - `--muted`: `#6D6A63` (secondary metadata and specs)
  - `--cobalt`: `#1F3FB0` (brand mark, active tabs, primary CTAs, cursor accent)
  - `--vermilion`: `#D63B24` (secondary print accent on artwork)
- **Typography**: Self-hosted `Newsreader` (optical serif 400 regular & italic for titles, synopses, and editorial headings) paired with `Inter Tight` (500/600 uppercase labels, prices with `tabular-nums`, and controls).
- **Interactive Feedback & Motion**:
  - `requestAnimationFrame` spring loop (`k = 5.2` / `18` dragging) and Web Animations API mask slides on the 3D shelf and detail sheet.
  - Custom fine-pointer ring cursor active over the 3D shelf (`open`, `spine`, `btn`) that cleanly restores native pointer or `.btn` precision over scrollable storefront sections and forms.
  - Full `prefers-reduced-motion` support across both the 3D shelf and storefront transitions.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1 — Client-Side Currency Conversion (`USD` / `INR` / `EUR`)**
  - *Chosen Approach*: Base prices defined in USD (`$16`–`$49`) and formatted cleanly with fixed display rates (`1 USD ≈ ₹85`, `1 USD ≈ €0.92`) via `Intl.NumberFormat` and persisted in `localStorage`.
  - *Why*: Instantaneous zero-latency UI updates across every shelf spine, caption, grid card, and cart line without external rate-API failures.
  - *Alternatives Considered*: Fetching live FX APIs on load (adds external failure risk for static digital pricing).
- **Decision 2 — Firebase Auth + Firestore for Customer Library & Orders**
  - *Chosen Approach*: Google Sign-In (`signInWithPopup`) paired with user-scoped Firestore collections (`/users/{uid}`, `/users/{uid}/orders/{orderId}`, `/users/{uid}/library/{productId}`) guarded by strict owner-only security rules.
  - *Why*: Real cross-session persistence of purchased digital products, license keys, and order receipts with zero backend server maintenance.
  - *Alternatives Considered*: Browser-only `localStorage` (loses library when switching devices or clearing storage).
- **Decision 3 — Procedural Risograph Cover Cache**
  - *Chosen Approach*: Generate the 12 spine and 12 cover WebP textures once after `document.fonts.ready` in a shared texture cache and reuse them across the 3D shelf, storefront grid cards, detail ink-blot SVG, and library drawer.
  - *Why*: Guarantees visual consistency across every view, zero external image failures, and sub-50ms startup performance.

---

## 4. Technical Architecture & Data Strategy

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         AuraX Storefront App                            │
│                                                                         │
│  ┌──────────────┐   ┌───────────────────────┐   ┌────────────────────┐  │
│  │ Auth & Cloud │   │  Storefront State     │   │ Procedural Artwork │  │
│  │  (Firebase)  │◄─►│  • Currency (USD/INR/ │◄─►│  Cache (12 Spines  │  │
│  │  • Google    │   │    EUR)               │   │   & 12 Covers in   │  │
│  │    Sign-In   │   │  • Bag Items          │   │   WebP Data URLs)  │  │
│  │  • Firestore │   │  • Active Product     │   └─────────┬──────────┘  │
│  │    Orders &  │   │  • Open Overlay/Drawer│             │             │
│  │    Library   │   └───────────┬───────────┘             │             │
│  └──────────────┘               │                         │             │
│                                 ▼                         ▼             │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  1. Sticky Top Bar (Catalog · AuraX Logo · Currency · Library ·   │  │
│  │     Bag · Sign In)                                                │  │
│  │  2. Full-Viewport 3D Shelf Hero (rAF spring + category tabs +     │  │
│  │     masked captions + custom cursor)                              │  │
│  │  3. Scrollable Storefront (Search & Filter Grid · Craft &         │  │
│  │     Licensing Strip · FAQ Accordion · Footer)                     │  │
│  │  4. Overlays (Ink-Blot Product Detail · Catalog Drawer ·          │  │
│  │     Bag & Checkout Drawer · Customer Library & Orders Drawer)     │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────┘
```

### Data Model & Firestore Collections

- **Static Product Catalog** (12 curated items): `id`, `no`, `title`, `category` (`EBOOKS` | `TEMPLATES` | `SOFTWARE` | `NOTES`), `badge`, `format`, `shortFormat`, `version`, `priceUsd`, `accent`, `paperColor`, `synopsis`, `includes`, `highlights[]`.
- **User Profile** (`/users/{uid}`): `uid`, `email`, `displayName`, `preferredCurrency`, `createdAt`.
- **Order Record** (`/users/{uid}/orders/{orderId}`): `orderId`, `uid`, `email`, `currency`, `totalAmount`, `items[]` (`productId`, `title`, `qty`, `unitAmount`), `createdAt`.
- **Owned Library Item** (`/users/{uid}/library/{productId}`): `productId`, `title`, `category`, `shortFormat`, `version`, `licenseKey`, `orderId`, `purchasedAt`.

### Interactive Component & State Mapping

- **Shelf Hero <-> Storefront Grid**: Clicking `Inspect` on any grid card or row in the Catalog drawer scrolls smoothly or opens the ink-blot Product Detail sheet for that item, keeping the 3D shelf synchronized to the selected product.
- **Bag & Checkout Validation**: Empty bags disable checkout and offer a quick `Browse Catalog` action. Submitting checkout validates signed-in auth state (offering 1-click Google Sign-In if signed out), writes the order and unlocked library entries atomically via Firestore batch write, clears the bag, and transitions immediately to the confirmed download receipt.
- **Library & Instant Download**: Signed-in users see an `OWNED` indicator on purchased products and can download a real generated digital edition bundle/license file from both the **Library** drawer and order confirmation screen.
