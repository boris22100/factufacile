import { describe, expect, it } from 'vitest';
import { demoData } from '../src/data';
import { catalogItemToLine, catalogValidationError, getActiveCatalogItems, getCatalogItems } from '../src/lib/catalog';
import type { CatalogItem } from '../src/types';

describe('catalogue des articles', () => {
  it('reste compatible avec les anciens stockages sans catalogue', () => {
    expect(getCatalogItems({ ...demoData, catalog: undefined })).toEqual([]);
    expect(getActiveCatalogItems({ ...demoData, catalog: undefined })).toEqual([]);
  });

  it('retourne les articles et exclut les archives des nouveaux documents', () => {
    const archived: CatalogItem = { ...demoData.catalog![0], id: 'catalog-archived', active: false };
    const data = { ...demoData, catalog: [...getCatalogItems(demoData), archived] };
    expect(getCatalogItems(data)).toHaveLength(4);
    expect(getActiveCatalogItems(data).some((item) => item.id === 'catalog-archived')).toBe(false);
  });

  it('copie le nom, le prix HT et la TVA dans une ligne de document', () => {
    const item = demoData.catalog![0];
    expect(catalogItemToLine(item, 'line-catalog')).toEqual({
      id: 'line-catalog',
      description: item.name,
      quantity: 1,
      unitPrice: item.unitPrice,
      vatRate: item.vatRate,
      vatCategory: 'S',
      vatExemptionReason: '',
    });
  });

  it('laisse la catégorie et le motif à saisir pour un article à 0 %', () => {
    const item = { ...demoData.catalog![0], vatRate: 0 };
    expect(catalogItemToLine(item, 'line-zero')).toMatchObject({ vatRate: 0, vatCategory: undefined, vatExemptionReason: '' });
  });

  it('valide les informations nécessaires à la réutilisation', () => {
    const item = demoData.catalog![0];
    expect(catalogValidationError(item)).toBe('');
    expect(catalogValidationError({ ...item, name: '' })).toContain('nom');
    expect(catalogValidationError({ ...item, unitPrice: -1 })).toContain('prix');
    expect(catalogValidationError({ ...item, vatRate: 19 })).toContain('TVA');
  });
});
