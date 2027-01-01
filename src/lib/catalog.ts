import type { AppData, CatalogItem, DocumentLine } from '../types';

export const getCatalogItems = (data: AppData) => data.catalog ?? [];

export const getActiveCatalogItems = (data: AppData) => getCatalogItems(data).filter((item) => item.active);

export const catalogItemToLine = (item: CatalogItem, id: string): DocumentLine => ({
  id,
  description: item.name,
  quantity: 1,
  unitPrice: item.unitPrice,
  vatRate: item.vatRate,
  vatCategory: item.vatRate > 0 ? 'S' : undefined,
  vatExemptionReason: '',
});

export const catalogValidationError = (item: CatalogItem) => {
  if (!item.name.trim()) return 'Le nom de l’article est requis.';
  if (!['Produit', 'Prestation'].includes(item.kind)) return 'Le type de l’article est invalide.';
  if (!item.unit.trim()) return 'L’unité est requise.';
  if (!Number.isFinite(item.unitPrice) || item.unitPrice < 0) return 'Le prix unitaire doit être positif ou nul.';
  if (![0, 2.1, 5.5, 10, 20].includes(item.vatRate)) return 'Le taux de TVA est invalide.';
  return '';
};
