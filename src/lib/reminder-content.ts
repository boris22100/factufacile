import type { BusinessDocument, Company, Party } from '../types';
import { formatCurrency, formatDate } from './utils';

interface ReminderContentInput {
  document: Pick<BusinessDocument, 'number' | 'dueDate' | 'partyName'>;
  company: Pick<Company, 'name' | 'ownerName' | 'email'>;
  customer?: Pick<Party, 'contact' | 'email'>;
  balance: number;
}

export const buildReminderContent = ({ document, company, customer, balance }: ReminderContentInput) => {
  const subject = `Relance facture ${document.number} – ${company.name}`;
  const body = [
    `Bonjour ${customer?.contact || document.partyName},`,
    '',
    `Sauf erreur de notre part, la facture ${document.number} présente un solde de ${formatCurrency(balance, 2)}.`,
    `Sa date d’échéance était le ${formatDate(document.dueDate)}.`,
    '',
    'Merci de nous indiquer si le règlement a déjà été effectué ou de nous préciser la date prévue.',
    '',
    'Cordialement,',
    company.ownerName,
    company.name,
    company.email,
  ].join('\n');
  return { subject, body };
};
