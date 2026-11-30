import type {
  CatalogTaxonomy,
  DamageClaim,
  FinishOption,
  JewelryPiece,
  PlatformOrder,
  PlatformSettings,
  ResellerAccount,
  SupplierAccount,
  SupplierSettlement,
  WithdrawalRequest,
} from '../types';

export const BRAND_NAME = 'Luxuraa';
export const BRAND_TAGLINE = 'A little sparkle. A lot of style.';
export const BRAND_LOGO = '/src/assets/images/luxuraa_gold_emblem_1795368375174.jpg';
export const CATU_EMBLEM = '/src/assets/images/Catu_s_Blush_Gold_Jewelry_Emblem_53b647bd.png';
export const HERO_IMAGE = '/src/assets/images/hero_couture_necklace_1795361885558.jpg';

export const STUDIO_IMAGE_PRESETS = [
  {label: 'Sculpted Pavé Collar', url: HERO_IMAGE},
  {
    label: 'Emerald-Cut Pendant',
    url: '/src/assets/images/product_seraphina_necklace_1795361881655.jpg',
  },
  {
    label: 'Articulated Tennis Choker',
    url: '/src/assets/images/product_lumiere_choker_1795361882188.jpg',
  },
  {
    label: 'Baroque Pearl Drops',
    url: '/src/assets/images/product_celeste_earrings_1795361881948.jpg',
  },
  {
    label: 'Hammered Baguette Cuff',
    url: '/src/assets/images/product_aurelia_cuff_1795361882006.jpg',
  },
  {
    label: 'Emerald Octagon Ring',
    url: '/src/assets/images/product_solstice_ring_1795361880888.jpg',
  },
  {
    label: 'Braided Pavé Hoops',
    url: '/src/assets/images/product_velours_hoops_1795361881185.jpg',
  },
];

export const STANDARD_FINISHES: FinishOption[] = [
  {name: '18K Champagne Gold', swatchHex: '#C9A96E', priceDelta: 0},
  {name: '18K Rose Vermeil', swatchHex: '#CFA08D', priceDelta: 150},
  {name: 'Platinum Rhodium', swatchHex: '#C5C7CA', priceDelta: 250},
];

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  primaryDomain: 'luxuraa.in',
  standardShippingFee: 60,
  freeShippingThreshold: 699,
  weeklyPayoutDay: 'Every Monday',
  damagedReturnWindowHours: 48,
  defaultDeliveryCost: 60,
  defaultMarkupPercent: 26.1,
};

export const DEFAULT_CATALOG_TAXONOMY: CatalogTaxonomy = {
  categories: {
    Necklaces: ['Chokers', 'Pendants', 'Layered Chains', 'Bridal Haar', 'Mangalsutra'],
    Earrings: ['Studs', 'Hoops & Huggies', 'Drops & Danglers', 'Jhumkas', 'Chandbalis'],
    Bracelets: ['Cuffs', 'Bangles', 'Tennis Bracelets', 'Charm Bracelets', 'Kada'],
    Rings: ['Solitaire', 'Cocktail Rings', 'Stacking Bands', 'Adjustable'],
    Sets: ['Bridal Sets', 'Festive Sets', 'Minimalist Sets'],
  },
  variantOptions: [
    {
      id: 'opt-finish',
      name: 'Finish / Plating',
      values: ['18K Champagne Gold', '18K Rose Vermeil', 'Platinum Rhodium'],
    },
    {
      id: 'opt-size',
      name: 'Size / Length',
      values: ['One Size', '15 in', '16 in', '18 in', '2.4', '2.6', 'Indian 12', 'Indian 14', 'Adjustable'],
    },
    {
      id: 'opt-stone',
      name: 'Stone Color',
      values: ['Clear Zirconia', 'Emerald Green', 'Ruby Red', 'Pearl White', 'Sapphire Blue'],
    },
  ],
  attributes: [
    {
      id: 'attr-plating',
      name: 'Gold Plating',
      options: ['3.0 µm 18K Gold Vermeil', '2.5 µm 18K Gold Plated', 'Anti-Tarnish Rhodium'],
    },
    {
      id: 'attr-metal',
      name: 'Core Metal',
      options: ['Hypoallergenic Recycled Brass', '925 Sterling Silver', '316L Stainless Steel'],
    },
    {
      id: 'attr-stone',
      name: 'Stone Setting',
      options: ['AAA Cubic Zirconia', 'Polki Kundan', 'Simulated Baroque Pearl', 'Lab Crystal'],
    },
    {
      id: 'attr-occasion',
      name: 'Occasion',
      options: ['Bridal & Festive', 'Evening Couture', 'Everyday Luxury', 'Gifting'],
    },
  ],
  tags: [
    'New Arrival',
    'Best Seller',
    'Bridal',
    'Festive',
    'Daily Wear',
    'Waterproof',
    'Hypoallergenic',
    'Gift Ready',
    'Limited Edition',
  ],
};

// Zero mock products, suppliers, orders, claims, or payouts — ready for live Admin listings.
export const INITIAL_CATALOG_PIECES: JewelryPiece[] = [];
export const INITIAL_SUPPLIERS: SupplierAccount[] = [];
export const INITIAL_ORDERS: PlatformOrder[] = [];
export const INITIAL_WITHDRAWALS: WithdrawalRequest[] = [];
export const INITIAL_DAMAGE_CLAIMS: DamageClaim[] = [];
export const INITIAL_SUPPLIER_SETTLEMENTS: SupplierSettlement[] = [];

// Real Admin-Handled Store (Catu's Jewellery) preserved with empty initial listings.
export const INITIAL_RESELLERS: ResellerAccount[] = [
  {
    id: 'res-catu',
    ownerName: 'Catherine',
    email: 'catherine@catusjewellery.in',
    boutiqueName: "Catu's Jewellery",
    slug: 'catus-jewellery',
    status: 'active',
    managedByAdmin: true,
    emblemUrl: CATU_EMBLEM,
    joinedAt: 'Nov 29, 2026',
    bankDetails: {
      accountHolderName: 'Catherine',
      bankName: '',
      accountNumber: '',
      routingOrIfsc: '',
    },
    payoutAccount: 'Bank account pending (Add later)',
    customDomain: '',
    customDomainStatus: 'none',
    storeTagline: "Curated 18K gold-vermeil jewellery by Catherine · Handled by Luxuraa",
    whatsappNumber: '',
    listings: [],
  },
];
