import { useState, type FormEvent } from 'react';
import type { BusinessDocument, DocumentPayment } from '../types';
import { createId, documentTotals, formatCurrency } from '../lib/utils';
import { addDocumentPayment, getAmountPaid, getOutstandingBalance, paymentValidationError } from '../lib/payments';
import { Button, Field, Input, Modal } from './UI';

interface PaymentModalProps {
  document: BusinessDocument;
  onClose: () => void;
  onSave: (document: BusinessDocument) => void;
}

export default function PaymentModal({ document, onClose, onSave }: PaymentModalProps) {
  const balance = getOutstandingBalance(document);
  const [amount, setAmount] = useState(balance.toFixed(2));
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [method, setMethod] = useState(document.paymentMethod || 'Virement bancaire');
  const [reference, setReference] = useState('');
  const [error, setError] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const payment: DocumentPayment = {
      id: createId('payment'),
      amount: Number(amount),
      date,
      method,
      reference: reference.trim(),
      createdAt: new Date().toISOString(),
    };
    const validationError = paymentValidationError(document, payment);
    if (validationError) { setError(validationError); return; }
    try {
      onSave(addDocumentPayment(document, payment));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Le paiement n’a pas pu être enregistré.');
    }
  };

  return <Modal title={`Paiement · ${document.number}`} description="Enregistrez un règlement total ou partiel. Le solde et le statut sont recalculés automatiquement." onClose={onClose}><form onSubmit={submit}>
    <div className="payment-summary"><div><span>Total TTC</span><strong>{formatCurrency(documentTotals(document).total, 2)}</strong></div><div><span>Déjà réglé</span><strong>{formatCurrency(getAmountPaid(document), 2)}</strong></div><div><span>Reste à payer</span><strong>{formatCurrency(balance, 2)}</strong></div></div>
    <div className="form-grid form-grid-2"><Field label="Montant reçu (€) *"><Input required autoFocus type="number" min="0.01" max={balance} step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} /></Field><Field label="Date du paiement *"><Input required type="date" value={date} onChange={(event) => setDate(event.target.value)} /></Field><Field label="Moyen de paiement"><select className="select-input" value={method} onChange={(event) => setMethod(event.target.value)}><option>Virement bancaire</option><option>Chèque</option><option>Espèces</option><option>Carte bancaire</option><option>Prélèvement</option><option>Autre</option></select></Field><Field label="Référence"><Input value={reference} onChange={(event) => setReference(event.target.value)} placeholder="N° de virement, de chèque…" /></Field></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="modal-actions"><Button type="button" onClick={onClose}>Annuler</Button><Button type="submit" variant="primary" disabled={balance <= 0}>Enregistrer le paiement</Button></div>
  </form></Modal>;
}
