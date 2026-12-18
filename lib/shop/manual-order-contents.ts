export type ManualItemDraft = { id: string; quantity: number | string };

type OrderContents = {
  items?: { id: string; quantity: number }[];
  description?: string;
  amountCents?: number;
};

export function manualOrderContents(
  items: ManualItemDraft[],
  description: string,
  amount: string,
): OrderContents | { error: string } {
  const contents: OrderContents = {};
  if (items.length) {
    contents.items = [];
    for (const { id, quantity } of items) {
      const count = Number(quantity);
      if (!Number.isInteger(count) || count < 1 || count > 999)
        return { error: 'Kiekvienos prekės kiekis turi būti nuo 1 iki 999 vnt.' };
      contents.items.push({ id, quantity: count });
    }
  }
  if (description.trim()) contents.description = description.trim();
  const euros = amount.trim().replace(',', '.');
  if (euros) {
    if (!/^\d+(?:\.\d{1,2})?$/.test(euros) || Number(euros) > 999999.99)
      return {
        error:
          'Įrašyk sumą nuo 0 iki 999 999,99 EUR, nurodydamas iki dviejų skaitmenų po kablelio.',
      };
    contents.amountCents = Math.round(Number(euros) * 100);
  }
  return contents;
}
