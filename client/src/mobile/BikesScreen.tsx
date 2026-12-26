import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { getBikes, type Bike, type MaintenanceEventKind } from '../api';
import { CATEGORY } from '../components/bikes/bikeFormat';
import { BikeStatus, CategoryDot } from '../components/bikes/BikeStatus';
import { LogForm } from '../components/bikes/forms';
import { EmptyState, SkeletonRows } from '../components/ui/states';
import { qk } from '../queryKeys';
import { Chip } from './lists';

const ACTIONS: Array<{ kind: MaintenanceEventKind; label: string }> = [
  { kind: 'wax', label: 'Waxed…' },
  { kind: 'measure', label: 'Measured…' },
  { kind: 'chain_replaced', label: 'New chain…' },
];

/** Wax and chain wear, with logging a service as the only action. Bikes are set up on desktop. */
export function BikesScreen() {
  const { data: bikes, isLoading, isError } = useQuery({ queryKey: qk.bikes(), queryFn: getBikes });
  const active = bikes?.filter((b) => !b.retired_at) ?? [];
  if (isLoading) return <SkeletonRows rows={3} />;
  if (isError) return <EmptyState tone="danger">Could not load your bikes.</EmptyState>;
  if (active.length === 0)
    return <EmptyState>No bikes yet. Add them in the Bikes tab on desktop.</EmptyState>;
  return (
    <div className="space-y-3 px-4 pb-6">
      {active.map((b) => (
        <BikeCard key={b.id} bike={b} />
      ))}
    </div>
  );
}

function BikeCard({ bike }: { bike: Bike }) {
  const [form, setForm] = useState<MaintenanceEventKind | null>(null);
  return (
    <section aria-label={bike.name} className="rounded-lg border border-line bg-raised/40 p-4">
      <div className="flex items-center gap-2">
        <CategoryDot category={bike.category} />
        <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">{bike.name}</h2>
        <span className="shrink-0 text-xs text-faint">{CATEGORY[bike.category].label}</span>
      </div>
      <BikeStatus bike={bike} />
      <div className="mt-4 flex flex-wrap gap-2">
        {ACTIONS.map((a) => (
          <Chip
            key={a.kind}
            pressed={form === a.kind}
            onClick={() => setForm(form === a.kind ? null : a.kind)}
          >
            {a.label}
          </Chip>
        ))}
      </div>
      {form && <LogForm key={form} bike={bike} kind={form} onDone={() => setForm(null)} />}
    </section>
  );
}
