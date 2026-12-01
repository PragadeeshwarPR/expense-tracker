import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS, parseUserAmount, type PaymentMethod, type TransactionDTO } from '@expense-tracker/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { fieldErrors, FieldError, errorMessage } from '@/components/common/states';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Input, Label, Select, Textarea } from '@/components/ui/input';
import { Segmented } from '@/components/ui/tabs-lite';
import { useCategories } from '@/hooks/useCategories';
import { today } from '@/lib/dates';

import { useSaveTransaction } from './api';

type Props = { open: boolean; onOpenChange: (o: boolean) => void; transaction?: TransactionDTO | null; defaultType?: 'expense' | 'income' };

export function TransactionFormDialog({ open, onOpenChange, transaction, defaultType = 'expense' }: Props) {
  const { categories } = useCategories();
  const save = useSaveTransaction();
  const editing = !!transaction;

  const [type, setType] = useState<'expense' | 'income'>(defaultType);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today());
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('upi');
  const [merchant, setMerchant] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Reset the form each time the dialog opens.
  useEffect(() => {
    if (!open) return;
    setErrors({});
    if (transaction) {
      setType(transaction.type);
      setAmount((transaction.amountMinor / 100).toFixed(2));
      setDate(transaction.date);
      setDescription(transaction.description);
      setCategoryId(transaction.categoryId);
      setMethod(transaction.paymentMethod);
      setMerchant(transaction.merchantName ?? '');
      setNotes(transaction.notes ?? '');
    } else {
      setType(defaultType);
      setAmount('');
      setDate(today());
      setDescription('');
      setCategoryId('');
      setMethod('upi');
      setMerchant('');
      setNotes('');
    }
  }, [open, transaction, defaultType]);

  const options = categories.filter((c) => c.kind === type);
  // Keep the selected category valid for the chosen type.
  useEffect(() => {
    if (open && !options.some((c) => c.id === categoryId)) setCategoryId(options[0]?.id ?? '');
  }, [open, type, categories]); // eslint-disable-line react-hooks/exhaustive-deps

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const next: Record<string, string> = {};
    const amountMinor = parseUserAmount(amount);
    if (amountMinor === null) next.amountMinor = 'Enter an amount greater than 0 (up to 2 decimals).';
    if (!description.trim()) next.description = 'Add a short description.';
    if (!categoryId) next.categoryId = 'Choose a category.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) next.date = 'Choose a date.';
    setErrors(next);
    if (Object.keys(next).length) return;

    const input = { type, amountMinor: amountMinor!, date, description: description.trim(), categoryId, paymentMethod: method, ...(merchant.trim() ? { merchantName: merchant.trim() } : {}), ...(notes.trim() || editing ? { notes: notes.trim() } : {}) };
    try {
      await save.mutateAsync({ ...(transaction ? { id: transaction.id } : {}), input });
      toast.success(editing ? 'Transaction updated' : 'Transaction added');
      onOpenChange(false);
    } catch (err) {
      const fe = fieldErrors(err);
      if (Object.keys(fe).length) setErrors(fe);
      else toast.error(errorMessage(err));
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={editing ? 'Edit transaction' : 'Add transaction'} description="Amounts are in rupees; paise are stored exactly.">
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <Segmented label="Transaction type" value={type} onChange={setType} options={[{ value: 'expense', label: 'Expense' }, { value: 'income', label: 'Income' }]} className="w-full [&>button]:flex-1" />
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="tx-amount">Amount (₹)</Label>
              <Input id="tx-amount" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={!!errors.amountMinor} autoFocus />
              <FieldError>{errors.amountMinor}</FieldError>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tx-date">Date</Label>
              <Input id="tx-date" type="date" value={date} max="2100-12-31" onChange={(e) => setDate(e.target.value)} aria-invalid={!!errors.date} />
              <FieldError>{errors.date}</FieldError>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tx-desc">Description</Label>
            <Input id="tx-desc" placeholder={type === 'expense' ? 'e.g. Lunch with team' : 'e.g. November salary'} value={description} maxLength={200} onChange={(e) => setDescription(e.target.value)} aria-invalid={!!errors.description} />
            <FieldError>{errors.description}</FieldError>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="tx-cat">Category</Label>
              <Select id="tx-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} aria-invalid={!!errors.categoryId}>
                {options.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
              <FieldError>{errors.categoryId}</FieldError>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tx-method">Payment method</Label>
              <Select id="tx-method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>)}
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tx-merchant">Merchant <span className="font-normal text-muted-foreground">(optional)</span></Label>
            <Input id="tx-merchant" value={merchant} maxLength={120} onChange={(e) => setMerchant(e.target.value)} placeholder="e.g. Swiggy" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tx-notes">Notes <span className="font-normal text-muted-foreground">(optional)</span></Label>
            <Textarea id="tx-notes" value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : editing ? 'Save changes' : 'Add transaction'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
