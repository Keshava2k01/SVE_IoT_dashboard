import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { Press, Product, Rate } from '../lib/types';
import { CrudSection } from './Crud';
import { ErrorText } from './ui';

/**
 * Press-specific max speeds. Only for the exceptions: a part whose die runs at a
 * different max speed on one press. Everything else uses the product's max speed.
 */
export function RatesSection() {
  const [presses, setPresses] = useState<Press[] | null>(null);
  const [products, setProducts] = useState<Product[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api<Press[]>('/presses'), api<Product[]>('/products')])
      .then(([p, pr]) => {
        setPresses(p);
        setProducts(pr.filter((x) => x.active));
      })
      .catch((e) => setError(e.message));
  }, []);

  if (error) return <ErrorText error={error} />;
  if (!presses || !products) return null;

  return (
    <CrudSection<Rate>
      title="Speed overrides"
      description={
        <>
          OEE uses each product's <b>max strokes/min</b> (set on the Products tab). Add an override only when a part runs at a different
          max speed on a particular press, e.g. a heavier die on a smaller press. The override replaces the product's value for that press only.
        </>
      }
      endpoint="/rates"
      empty="No overrides. Every press uses the product's max speed."
      defaults={{ pressId: presses[0]?.id, productId: products[0]?.id }}
      columns={[
        { label: 'Press', render: (r) => <span className="font-medium">{r.pressName}</span> },
        { label: 'Part', render: (r) => (<><span className="font-medium">{r.partNo}</span> <span className="text-muted">{r.productName}</span></>) },
        { label: 'Max strokes/min', render: (r) => r.maxSpm, right: true },
        { label: 'Product default', render: (r) => r.productMaxSpm ?? '–', right: true },
      ]}
      fields={[
        { key: 'pressId', label: 'Press', type: 'select', required: true, options: presses.map((p) => ({ value: String(p.id), label: p.name })) },
        {
          key: 'productId',
          label: 'Part',
          type: 'select',
          required: true,
          options: products.map((p) => ({ value: String(p.id), label: `${p.partNo} · ${p.name}${p.maxSpm ? ` (default ${p.maxSpm} SPM)` : ''}` })),
        },
        { key: 'maxSpm', label: 'Max strokes per minute on this press', type: 'number', required: true },
      ]}
      toBody={(v) => ({ pressId: Number(v.pressId), productId: Number(v.productId), maxSpm: Number(v.maxSpm) })}
    />
  );
}
