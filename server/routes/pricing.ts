import {Router, type Request, type Response} from 'express';
import {
  calculateAdminPricingPreviewResult,
  calculateOrCreateOrderResult,
  calculateResellerProfitResult,
  getAdminOrdersFinancialResult,
  getAdminPricingSettingsResult,
  getPublicStorefrontCatalogResult,
  listAdminPricingProductsResult,
  listResellerCatalogProductsResult,
  recalculateAdminProductsPricingResult,
  updateAdminPricingSettingsResult,
  upsertAdminPricingProductResult,
  upsertResellerListingResult,
} from '../lib/pricingService.ts';
import {requireAuth, type AuthRequest} from '../middleware/auth.ts';

export const pricingRouter = Router();

// Admin pricing defaults & live calculator
pricingRouter.get('/pricing/settings', requireAuth, async (req: AuthRequest, res: Response) => {
  const result = await getAdminPricingSettingsResult(req.authUser!);
  res.status(result.status).json(result.body);
});

pricingRouter.put('/pricing/settings', requireAuth, async (req: AuthRequest, res: Response) => {
  const result = await updateAdminPricingSettingsResult(req.authUser!, req.body);
  res.status(result.status).json(result.body);
});

pricingRouter.post('/pricing/calculate', requireAuth, async (req: AuthRequest, res: Response) => {
  const result = await calculateAdminPricingPreviewResult(req.authUser!, req.body);
  res.status(result.status).json(result.body);
});

pricingRouter.post('/pricing/recalculate', requireAuth, async (req: AuthRequest, res: Response) => {
  const result = await recalculateAdminProductsPricingResult(req.authUser!, req.body);
  res.status(result.status).json(result.body);
});

pricingRouter.get('/pricing/products', requireAuth, async (req: AuthRequest, res: Response) => {
  const result = await listAdminPricingProductsResult(req.authUser!);
  res.status(result.status).json(result.body);
});

pricingRouter.post('/pricing/products', requireAuth, async (req: AuthRequest, res: Response) => {
  const result = await upsertAdminPricingProductResult(req.authUser!, req.body);
  res.status(result.status).json(result.body);
});

pricingRouter.put('/pricing/products/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  const result = await upsertAdminPricingProductResult(req.authUser!, req.body, req.params.id);
  res.status(result.status).json(result.body);
});

pricingRouter.get('/pricing/orders', requireAuth, async (req: AuthRequest, res: Response) => {
  const result = await getAdminOrdersFinancialResult(req.authUser!);
  res.status(result.status).json(result.body);
});

// Reseller catalog, profit calculator & independent store pricing
pricingRouter.get('/reseller/products', requireAuth, async (req: AuthRequest, res: Response) => {
  const storeId = typeof req.query.storeId === 'string' ? req.query.storeId : undefined;
  const result = await listResellerCatalogProductsResult(req.authUser!, storeId);
  res.status(result.status).json(result.body);
});

pricingRouter.post('/reseller/calculator', requireAuth, async (req: AuthRequest, res: Response) => {
  const result = await calculateResellerProfitResult(req.authUser!, req.body);
  res.status(result.status).json(result.body);
});

pricingRouter.put('/reseller/listings', requireAuth, async (req: AuthRequest, res: Response) => {
  const result = await upsertResellerListingResult(req.authUser!, req.body);
  res.status(result.status).json(result.body);
});

// Public sanitized storefront & server-verified checkout
pricingRouter.get('/storefront/catalog', async (req: Request, res: Response) => {
  const boutiqueSlug = typeof req.query.boutiqueSlug === 'string' ? req.query.boutiqueSlug : undefined;
  const result = await getPublicStorefrontCatalogResult(boutiqueSlug);
  res.status(result.status).json(result.body);
});

pricingRouter.post('/checkout/calculate', async (req: Request, res: Response) => {
  const result = await calculateOrCreateOrderResult(req.body, false);
  res.status(result.status).json(result.body);
});

pricingRouter.post('/orders', async (req: Request, res: Response) => {
  const result = await calculateOrCreateOrderResult(req.body, true);
  res.status(result.status).json(result.body);
});
