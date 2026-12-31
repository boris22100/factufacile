import { useMemo, useState } from 'react';
import { Package, Pencil, Plus } from 'lucide-react';
import type { AppData, CatalogItem } from '../types';
import { formatCurrency } from '../lib/utils';
import { getCatalogItems } from '../lib/catalog';
import { Badge, Button, Card, EmptyState, PageHeader, SearchInput } from '../components/UI';

interface CatalogProps {
  data: AppData;
  onAdd: () => void;
  onEdit: (item: CatalogItem) => void;
}

export default function Catalog({ data, onAdd, onEdit }: CatalogProps) {
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('Tous');
  const [status, setStatus] = useState('Tous');
  const items = getCatalogItems(data);
  const filtered = useMemo(() => items.filter((item) => {
    const matchesKind = kind === 'Tous' || item.kind === kind;
    const matchesStatus = status === 'Tous' || (status === 'Actif' ? item.active : !item.active);
    return matchesKind && matchesStatus && `${item.name} ${item.description}`.toLowerCase().includes(search.toLowerCase());
  }), [items, kind, status, search]);

  return <div className="page catalog-page">
    <PageHeader eyebrow="Référentiel" title="Catalogue" description="Centralisez vos produits et prestations pour les réutiliser dans vos devis et factures." actions={<Button variant="primary" icon={Plus} onClick={onAdd}>Nouvel article</Button>} />
    <div className="mini-stat-grid"><Card><span className="kpi-icon violet"><Package size={19} /></span><div><strong>{items.length}</strong><span>Articles au catalogue</span></div></Card><Card><span className="kpi-icon green"><Package size={19} /></span><div><strong>{items.filter((item) => item.active).length}</strong><span>Articles actifs</span></div></Card><Card><span className="kpi-icon blue"><Package size={19} /></span><div><strong>{items.filter((item) => item.kind === 'Prestation').length}</strong><span>Prestations réutilisables</span></div></Card></div>
    <Card className="list-card"><div className="list-toolbar"><div className="list-tools"><SearchInput value={search} onChange={setSearch} placeholder="Rechercher un article…" /><div className="select-with-icon"><select className="select-input" value={kind} onChange={(event) => setKind(event.target.value)}><option>Tous</option><option>Produit</option><option>Prestation</option></select></div><div className="select-with-icon"><select className="select-input" value={status} onChange={(event) => setStatus(event.target.value)}><option>Tous</option><option>Actif</option><option>Archivé</option></select></div></div><Button size="sm" variant="ghost" icon={Plus} onClick={onAdd}>Ajouter</Button></div>
      {filtered.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Article</th><th>Type</th><th>Unité</th><th>Prix unitaire HT</th><th>TVA</th><th>Statut</th><th /></tr></thead><tbody>{filtered.map((item) => <tr key={item.id}><td><span className="document-ref"><span className="doc-icon"><Package size={15} /></span><span><strong>{item.name}</strong><small>{item.description || 'Aucune description'}</small></span></span></td><td><Badge tone={item.kind === 'Produit' ? 'info' : 'success'}>{item.kind}</Badge></td><td>{item.unit}</td><td><strong>{formatCurrency(item.unitPrice, 2)}</strong></td><td>{item.vatRate} %</td><td><Badge tone={item.active ? 'success' : 'neutral'} dot>{item.active ? 'Actif' : 'Archivé'}</Badge></td><td><Button size="sm" variant="ghost" icon={Pencil} onClick={() => onEdit(item)}>Modifier</Button></td></tr>)}</tbody></table></div> : <EmptyState title="Aucun article" description="Créez un article ou modifiez vos filtres pour afficher le catalogue." action={<Button variant="primary" icon={Plus} onClick={onAdd}>Créer un article</Button>} />}
      <div className="table-footer"><span><strong>{filtered.length}</strong> article{filtered.length > 1 ? 's' : ''} affiché{filtered.length > 1 ? 's' : ''}</span><span>Prix HT et TVA réutilisés dans les documents</span></div>
    </Card>
  </div>;
}
