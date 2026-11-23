# Catu's Jewellery — Wholesale-to-Reseller Marketplace & Fulfillment Platform

Transform **Catu's Jewellery** from a single-brand storefront into a complete B2B2C luxury jewellery reselling platform where you list curated pieces from wholesalers, onboard resellers under flexible monthly subscription or per-sale commission plans, and centrally manage packaging and shipping for every order.

---

### User Review & Critical Decisions

> [!IMPORTANT]
> Since the clarifying questions were skipped, this plan uses the recommended defaults below. Please review and let us know if you want to adjust any of these before we start building.

- **Monetization Model (Recommended Default — Hybrid Plans)**: Resellers choose between **Starter Plan ($0/month + 12% platform fee per order)** or **Atelier Pro Plan ($49/month + 0% platform commission)**—both plans let resellers set their own retail markup above your wholesale base price. You can edit fee rates and monthly pricing directly from your Owner Console.
- **How Resellers Sell (Recommended Default — Personal Boutique Link + Manual Order Entry)**: Every approved reseller gets a unique shareable boutique link (e.g., `?boutique=camille-luxe`) showing their curated pieces at their custom retail prices, **plus** a quick manual order form for orders taken via WhatsApp, Instagram, or in person.
- **Wholesaler Catalog Listing (Recommended Default — Owner-Managed Wholesale Intake)**: You list and edit wholesale pieces from your Admin Console with supplier name, wholesale cost, suggested retail price, stock levels, and SKU tracking—so wholesaler identities stay private from resellers and buyers.
- **Data Persistence & Accounts (Recommended Default — Live Cloud Database & Auth)**: Firebase Authentication (Google sign-in) and Cloud Firestore will persist wholesale inventory, reseller profiles, subscription/commission ledgers, end-customer orders, and live shipping status across sessions and devices, protected by role-based security rules. *(When approved, we will prompt you once to confirm Firebase provisioning before writing database code.)*

---

## 1. Overview & Core Concept

- **What It Does**: Combines three connected experiences inside one cohesive luxury application:
  1. **Public Luxury Storefront & Reseller Boutiques**: Shoppers browse Catu's Jewellery directly—or via any reseller's personalized boutique link displaying that reseller's selected catalog and retail prices—and place orders with Card or Cash on Delivery (COD).
  2. **Reseller Partner Portal**: Resellers sign in, choose their membership plan (Monthly Flat Fee vs. % Per Order), browse your wholesale catalog, select pieces for their boutique, customize their profit margins, share their boutique link, place manual orders on behalf of clients, and track shipment milestones & net earnings.
  3. **Owner Admin & Centralized Shipping Hub**: You manage wholesaler records and product listings, approve or manage resellers and their fee plans, review every incoming order (direct or reseller-driven), monitor your platform revenue (monthly dues + per-order commissions), and control the end-to-end shipping pipeline (`Pending` → `Packed in Blush Box` → `Dispatched` → `Delivered`) with courier carrier and tracking numbers.
- **Target Audience / Personas**:
  - **Platform Owner (You)**: Sources wholesale jewellery, controls margins/fees, inspects quality, and ships every parcel under Catu's Jewellery standards.
  - **Independent Resellers**: Boutique owners, stylists, and social sellers who want luxury inventory without holding stock or handling logistics.
  - **End Buyers**: Customers purchasing through your flagship storefront or a reseller's boutique link who receive insured, gift-boxed delivery directly from you.
- **Key Value**: Resellers never touch inventory or shipping, wholesalers remain confidential, and every transaction automatically computes wholesale cost, your platform fee/commission, shipping fee, and reseller net profit in real time.

---

## 2. User Experience & Visual Design

### Key User Flows

1. **Wholesaler Listing Flow (Owner Admin)**:
   - Sign in as Admin → open **Wholesale Catalog** → click **Add Wholesale Piece** → enter wholesaler supplier name, wholesale cost, minimum retail floor, suggested retail price, stock count, plating specs, and photo → publish immediately to the Reseller Wholesale Feed.
2. **Reseller Onboarding & Boutique Setup**:
   - Click **Become a Reseller** → sign in with Google → select **Starter (12% per sale)** or **Atelier Pro ($49/month, 0% commission)** → set boutique display name & handle → pick wholesale pieces to stock in their virtual boutique → set custom retail selling price with live profit calculator (`Retail Price − Wholesale Cost − Platform Fee = Your Net Profit`).
3. **Order Capture & Automatic Payout Breakdown**:
   - Either a buyer checks out through the reseller's shareable boutique URL, **or** the reseller submits a client order manually inside their portal.
   - The system records the exact financial split at checkout: Wholesaler Cost, Your Platform Revenue (monthly subscriber vs. % fee), Shipping Charge, and Reseller Net Margin.
4. **Centralized Fulfillment & Shipping Flow (Owner Admin)**:
   - All orders land in your **Shipping & Fulfillment Desk** regardless of which reseller generated the sale.
   - You advance shipment status (`Order Confirmed` → `Quality Checked & Packed` → `Shipped` → `Delivered`), assign courier & tracking code, and the reseller's portal updates automatically in real time.

### Visual Identity & Theme

- **Aesthetic Direction**: Continues **Catu's Jewellery**'s signature haute boutique aesthetic—warm silk luxury on the storefront, paired with calm, flat, high-density editorial tables in the Reseller and Owner portals (zero neon SaaS clutter, zero nested card sandwiches).
- **Color Palette & Mood** (Directly derived from your blush-and-gold crest):
  - `--background` / Canvas: `#FDF5F2` (blush silk ivory)
  - `--surface` / Alternate bands & Workspace sidebar: `#F6E2DA` (soft logo blush silk)
  - `--card` / Elevated sheets & modals: `#FFFBF9` (porcelain blush white) with `1px` `#E4C8BC` hairline borders
  - `--foreground` / Primary ink & primary buttons: `#522B14` / `#5A3118` (deep logo cocoa-bronze, WCAG AAA contrast)
  - `--muted-foreground`: `#78523B` (warm bronze-taupe)
  - `--accent`: `#B6824B` / `#8C5A2B` (burnished rose-gold for active borders, italic kickers, and focus states)
  - Semantic fulfillment status colors (paired with clear text labels, never color alone): Emerald (`#15803D`) for Delivered/Active, Amber (`#B45309`) for Packing/Pending, Rose-Gold (`#8C5A2B`) for In Transit, Crimson (`#B91C1C`) for Cancelled/Action Needed.
- **Typography & Hierarchy**:
  - *Display & Editorial Headings*: `Cormorant Garamond` (weights 400–600, italic for kickers & taglines).
  - *Interface, Controls & High-Density Tables*: `Plus Jakarta Sans` (weights 400–600) with strict `tabular-nums` alignment across every price, wholesale cost, commission rate, payout ledger, and tracking ID.
- **Component Styling & Layout**:
  - **Storefront View**: Preserves the strict 3-zone single-row header (`Catu's Jewellery` emblem — 4 concise single-line links — `Bag` action), blush-silk split hero, 3-column product grid, and craftsmanship section. A subtle top-bar link (`Reseller Portal` / `Admin Desk`) replaces one static anchor so workspace navigation remains clean and within the 3-zone contract.
  - **Reseller & Owner Dashboards**: Sidebar layout (`256px` desktop sidebar collapsing cleanly on mobile) + contextual breadcrumb header + flat `1px`-bordered KPI summary strip + high-density tabular data grids (`40px` rows, left-aligned text, right-aligned tabular figures).
- **Interactive Feedback & Motion**:
  - Live margin preview while resellers adjust selling prices (`<= 150ms` instant calculation).
  - Skeleton loading rows while Firestore streams connect, clear empty states with one-click setup actions (e.g., *"Add Your First Wholesale Piece"*), non-blocking toast confirmations, and full error boundaries if network or permission errors occur.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1: Hybrid Fee Engine (Monthly Subscription vs. Per-Order % Commission)**
  - *Chosen Approach*: Support both models side-by-side in one unified ledger, configurable per reseller and editable globally by Admin.
  - *Why*: New resellers hesitate to pay upfront monthly fees before making their first sale, while high-volume resellers strongly prefer a predictable flat monthly fee over losing a % of every order. Supporting both maximizes reseller sign-ups and recurring owner revenue.
  - *Alternatives Considered*: Hardcoding only a single commission percentage or only a fixed subscription—passed over because you specifically want flexibility to monetize via monthly fees or % per product.
- **Decision 2: Owner-Controlled Centralized Shipping & Hidden Wholesaler Sources**
  - *Chosen Approach*: Wholesaler details (`supplierName`, `supplierContact`, `wholesaleCost`) are stored in an Admin-only protected collection, while resellers only see the curated `resellerBasePrice` (the price they pay you) and shipping updates you publish.
  - *Why*: Protects your business from disintermediation—resellers cannot bypass you to contact your wholesalers directly, while still getting transparent shipping tracking for their buyers.
  - *Alternatives Considered*: Letting wholesalers ship directly or exposing raw supplier fields on public product documents—rejected due to margin leakage and inconsistent unboxing quality.
- **Decision 3: Live Cloud Persistence via Firebase Auth + Firestore**
  - *Chosen Approach*: Use Firebase Authentication (Google Sign-In) and Cloud Firestore with hardened role-based security rules (Admin, Reseller, Public Buyer) rather than browser-only local storage.
  - *Why*: A real multi-reseller business requires persistent wholesale inventory, real-time order routing from reseller boutiques to your shipping desk, and strict data isolation so Reseller A cannot view Reseller B's customer addresses or your wholesaler costs.
  - *Alternatives Considered*: Browser `localStorage` simulation—rejected because shareable reseller boutique links and multi-user order fulfillment cannot sync across different devices without a live database.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### Architecture & Component Diagram

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                   Cloud Firestore + Firebase Auth                       │
│  ┌──────────────┐  ┌──────────────────┐  ┌───────────┐  ┌────────────┐  │
│  │   products   │  │ supplierCatalog  │  │ resellers │  │   orders   │  │
│  │ (Public Cat) │  │  (Admin Private) │  │ (Plans &  │  │ (Sales &   │  │
│  │              │  │  Wholesaler Info │  │  Markups) │  │  Shipping) │  │
│  └──────┬───────┘  └────────┬─────────┘  └─────┬─────┘  └─────┬──────┘  │
└─────────┼───────────────────┼──────────────────┼──────────────┼─────────┘
          │                   │                  │              │
          ▼                   ▼                  ▼              ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                React Application Shell & Auth/Role Router               │
│  ┌─────────────────────┐  ┌─────────────────────┐  ┌─────────────────┐  │
│  │ Storefront &        │  │ Reseller Partner    │  │ Owner Admin &   │  │
│  │ Reseller Boutique   │  │ Portal              │  │ Shipping Desk   │  │
│  │ (?boutique=slug)    │  │                     │  │                 │  │
│  ├─────────────────────┤  ├─────────────────────┤  ├─────────────────┤  │
│  │ • Hero & Catalog    │  │ • Plan Switcher     │  │ • Wholesaler    │  │
│  │ • Custom Retail     │  │   (Monthly vs %)    │  │   Intake & SKU  │  │
│  │   Pricing Overlay   │  │ • Wholesale Picker  │  │   Management    │  │
│  │ • Product Detail    │  │   & Margin Builder  │  │ • Reseller      │  │
│  │ • Cart & COD/Card   │  │ • Boutique Link     │  │   Approvals &   │  │
│  │   Checkout Drawer   │  │ • Manual Order Form │  │   Fee Settings  │  │
│  │ • Vault & Salon     │  │ • Earnings & Track  │  │ • Shipping Hub  │  │
│  └─────────────────────┘  └─────────────────────┘  └─────────────────┘  │
└─────────────────────────────────────────────────────────────────────────┘
```

### Data Model & Security Boundaries

- **Users & Role Claims (`users/{uid}`)**: Stores display profile, role (`admin` | `reseller` | `customer`), and linked reseller handle. Your account email (`crosscraftedin@gmail.com`) is bootstrapped as the platform Owner/Admin so you immediately have full console access upon sign-in.
- **Public Product Catalog (`products/{productId}`)**: Publicly readable jewelry pieces showing name, category, images, finishes, sizes, gemological specs, `resellerBasePrice`, `suggestedRetailPrice`, `stockCount`, and `active` flag. Contains zero private wholesaler details.
- **Private Wholesaler Ledger (`supplierRecords/{productId}` — Admin Only)**: Strictly locked to Admin via Firestore security rules. Stores `wholesalerName`, `wholesalerCity`, `wholesalerContact`, `rawWholesaleCost`, and `leadTimeDays`.
- **Reseller Profiles & Boutiques (`resellers/{uid}` + public lookup `boutiques/{slug}`)**:
  - Public `boutiques/{slug}`: Boutique name, owner display name, active status, and curated `listedItems` (`productId` → custom `retailPrice`).
  - Private `resellers/{uid}`: Plan type (`commission` vs `monthly`), monthly billing status (`active` / `due`), commission rate override, payout account details, and cumulative metrics.
- **Orders & Centralized Shipping (`orders/{orderId}`)**:
  - Created at checkout (from flagship storefront, reseller boutique, or reseller manual order entry).
  - Records buyer contact & shipping address, itemized pieces, `resellerId` (if reseller-attributed), immutable financial breakdown (`wholesaleBaseTotal`, `platformCommissionFee`, `shippingFee`, `resellerProfit`, `grandTotal`), `paymentMethod` (`card` | `cod`), and centralized shipping fields (`fulfillmentStatus`, `courierName`, `trackingNumber`, `shippedAt`, `deliveredAt`).
  - Security: Admin can read/update all orders & shipping statuses; Resellers can read only orders where `resellerId == request.auth.uid` and cannot tamper with shipping status or platform fees.
- **Platform Settings (`settings/monetization`)**: Stores default monthly subscription fee (e.g., `$49/mo`), default per-order commission rate (e.g., `12%`), and standard shipping fee / free-shipping threshold.

### Interactive Component & State Mapping

- **Wholesale Intake Form (Admin)**: Validates SKU uniqueness, numeric cost ≤ reseller base price ≤ suggested retail price, stock count ≥ 0, and writes atomically to both `products` and private `supplierRecords`.
- **Reseller Margin Configurator**: Real-time slider/numeric input enforces `retailPrice >= resellerBasePrice`; displays exact per-unit commission (0% for Monthly Pro, configured % for Starter) and net profit before saving to the reseller's boutique.
- **Shareable Boutique Resolution**: Detecting `?boutique=<slug>` switches the storefront banner into a personalized partner boutique header (*"Curated by [Boutique Name] · Fulfilled & Shipped by Catu's Jewellery"*), displays that reseller's selected pieces at their retail prices, and tags every checkout order with their `resellerId`.
- **Shipping Fulfillment Pipeline (Admin)**: Inline status progression buttons (`Mark Packed` → `Add Tracking & Dispatch` → `Mark Delivered`) with carrier & tracking number validation, immediately reflecting across both the Admin ledger and the attributing Reseller's shipment tracker.
- **Initial Seeding**: On first Owner sign-in, if the Firestore catalog is empty, a one-click **Seed Initial Catu's Jewellery Collection** action populates your existing 7 luxury pieces with sample wholesaler records so the entire storefront, reseller catalog, and shipping workflow work out of the box immediately.
