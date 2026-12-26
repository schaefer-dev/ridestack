import { useQuery } from '@tanstack/react-query';
import { Link2, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  BIKE_CATEGORIES,
  createBike,
  deleteMaintenance,
  getBikes,
  updateBike,
  type Bike,
  type BikeCategory,
  type MaintenanceEvent,
  type MaintenanceEventKind,
} from '../../api';
import { formatDate } from '../../format';
import { qk } from '../../queryKeys';
import { Button, IconButton } from '../ui/Button';
import { useConfirm } from '../ui/Confirm';
import { inputClass, Select } from '../ui/fields';
import { EmptyState, SkeletonRows } from '../ui/states';
import { CATEGORY, fromLocalInput, pct, toLocalInput } from './bikeFormat';
import { BikeStatus, CategoryDot } from './BikeStatus';
import { Field, FormBox, LogForm } from './forms';
import { useBikeMutation } from './useBikeMutation';

const EVENT_LABEL: Record<MaintenanceEventKind, string> = {
  wax: 'Waxed',
  measure: 'Measured',
  chain_replaced: 'New chain',
};

/** Chain wax and wear per bike; reminders also go to the task feed (server/src/maintenance/task-feed.md). */
export default function BikesView() {
  const { data: bikes, isLoading } = useQuery({ queryKey: qk.bikes(), queryFn: getBikes });
  const [adding, setAdding] = useState(false);
  const active = bikes?.filter((b) => !b.retired_at) ?? [];
  const retired = bikes?.filter((b) => b.retired_at) ?? [];
  const free = BIKE_CATEGORIES.filter((c) => !active.some((b) => b.category === c));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex-1 overflow-y-auto p-3">
        {isLoading && <SkeletonRows rows={4} />}
        {adding && <BikeForm categories={free} onDone={() => setAdding(false)} />}
        {bikes && active.length === 0 && !adding && (
          <EmptyState>
            Add a bike per ride type to track drip-wax life and chain wear. Reminders show up here
            and in the task feed.
          </EmptyState>
        )}
        <div className="space-y-3">
          {active.map((b) => (
            <BikeCard key={b.id} bike={b} />
          ))}
        </div>
        {retired.length > 0 && (
          <div className="mt-4 space-y-1">
            <h3 className="text-2xs font-semibold tracking-wide text-faint uppercase">Retired</h3>
            {retired.map((b) => (
              <RetiredRow key={b.id} bike={b} />
            ))}
          </div>
        )}
      </div>
      {!adding && free.length > 0 && (
        <div className="border-t border-line p-3">
          <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setAdding(true)}>
            Add bike
          </Button>
        </div>
      )}
    </div>
  );
}

function RetiredRow({ bike }: { bike: Bike }) {
  const reactivate = useBikeMutation(
    () => updateBike(bike.id, { retired: false }),
    'Failed to reactivate'
  );
  return (
    <div className="flex items-center gap-2 text-sm text-muted">
      <CategoryDot category={bike.category} />
      <span className="flex-1">{bike.name}</span>
      <Button size="sm" variant="ghost" onClick={() => reactivate.mutate(undefined)}>
        Reactivate
      </Button>
    </div>
  );
}

function BikeCard({ bike }: { bike: Bike }) {
  const [form, setForm] = useState<MaintenanceEventKind | 'edit' | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  return (
    <section
      aria-label={bike.name}
      className="rounded-md border border-line bg-raised/40 px-3 py-3"
    >
      <div className="flex items-center gap-2">
        <CategoryDot category={bike.category} />
        <h3 className="min-w-0 flex-1 truncate font-semibold">{bike.name}</h3>
        <span className="min-w-0 truncate text-2xs text-faint">
          {CATEGORY[bike.category].label}
        </span>
        <Button size="sm" variant="ghost" onClick={() => setForm(form === 'edit' ? null : 'edit')}>
          Edit
        </Button>
      </div>

      <BikeStatus bike={bike} />

      <div className="mt-3 flex flex-wrap gap-1.5">
        {(['wax', 'measure', 'chain_replaced'] as const).map((k) => (
          <Button
            key={k}
            size="sm"
            aria-pressed={form === k}
            onClick={() => setForm(form === k ? null : k)}
          >
            {k === 'measure' ? 'Measured…' : k === 'wax' ? 'Waxed…' : 'New chain…'}
          </Button>
        ))}
        <Button size="sm" variant="ghost" onClick={() => setShowHistory((s) => !s)}>
          {showHistory ? 'Hide history' : `History (${bike.events.length})`}
        </Button>
      </div>

      {form === 'edit' && <BikeForm bike={bike} onDone={() => setForm(null)} />}
      {form && form !== 'edit' && <LogForm bike={bike} kind={form} onDone={() => setForm(null)} />}
      {showHistory && <History bike={bike} />}
    </section>
  );
}

function BikeForm({
  bike,
  categories,
  onDone,
}: {
  bike?: Bike;
  categories?: readonly BikeCategory[];
  onDone(): void;
}) {
  const confirm = useConfirm();
  const [name, setName] = useState(bike?.name ?? '');
  const [category, setCategory] = useState<BikeCategory>(
    bike?.category ?? categories?.[0] ?? 'road'
  );
  const [waxKm, setWaxKm] = useState(bike ? String(bike.wax_interval_km) : '');
  const [measureKm, setMeasureKm] = useState(bike ? String(bike.measure_interval_km) : '');
  const [limit, setLimit] = useState(bike ? String(bike.replace_at_pct) : '');
  const [waxedAt, setWaxedAt] = useState(() => toLocalInput(new Date()));
  const [chainAt, setChainAt] = useState('');
  const num = (v: string) => (v.trim() ? Number(v.replace(',', '.')) : undefined);

  const save = useBikeMutation(
    () => {
      const settings = {
        name: name.trim(),
        wax_interval_km: num(waxKm),
        measure_interval_km: num(measureKm),
        replace_at_pct: num(limit),
      };
      return bike
        ? updateBike(bike.id, settings)
        : createBike({
            ...settings,
            category,
            waxed_at: waxedAt ? fromLocalInput(waxedAt) : undefined,
            chain_installed_at: chainAt ? fromLocalInput(chainAt) : undefined,
          });
    },
    'Failed to save bike',
    onDone
  );
  const retire = useBikeMutation(
    () => updateBike(bike!.id, { retired: true }),
    'Failed to retire',
    onDone
  );
  const askRetire = async () => {
    const ok = await confirm({
      title: `Retire ${bike!.name}?`,
      message: 'It stops getting reminders, and another bike can take its ride type.',
      confirmLabel: 'Retire',
      danger: true,
    });
    if (ok) retire.mutate(undefined);
  };

  return (
    <FormBox
      onSubmit={() => save.mutate(undefined)}
      actions={
        <>
          {bike && (
            <Button size="sm" variant="danger" className="mr-auto" onClick={askRetire}>
              Retire
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
          <Button
            size="sm"
            variant="primary"
            type="submit"
            disabled={!name.trim() || save.isPending}
          >
            {bike ? 'Save' : 'Add bike'}
          </Button>
        </>
      }
    >
      <Field label="Name">
        <input
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Gravel bike"
          className={inputClass}
          data-autofocus
        />
      </Field>
      {!bike && (
        <Field label="Counts">
          <Select value={category} onChange={(e) => setCategory(e.target.value as BikeCategory)}>
            {(categories ?? BIKE_CATEGORIES).map((c) => (
              <option key={c} value={c}>
                {CATEGORY[c].label}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <Field label="Wax every (km)">
        <input
          inputMode="numeric"
          value={waxKm}
          onChange={(e) => setWaxKm(e.target.value)}
          placeholder={String(CATEGORY[category].waxKm)}
          className={inputClass}
        />
      </Field>
      <Field label="Measure every (km)">
        <input
          inputMode="numeric"
          value={measureKm}
          onChange={(e) => setMeasureKm(e.target.value)}
          placeholder="1000"
          className={inputClass}
        />
      </Field>
      <Field label="Replace at (%)">
        <input
          inputMode="decimal"
          value={limit}
          onChange={(e) => setLimit(e.target.value)}
          placeholder="0.5"
          className={inputClass}
        />
      </Field>
      {!bike && (
        <>
          <Field label="Last waxed">
            <input
              type="datetime-local"
              value={waxedAt}
              onChange={(e) => setWaxedAt(e.target.value)}
              className={inputClass}
            />
          </Field>
          <Field label="Chain installed (optional)">
            <input
              type="datetime-local"
              value={chainAt}
              onChange={(e) => setChainAt(e.target.value)}
              className={inputClass}
            />
          </Field>
        </>
      )}
    </FormBox>
  );
}

function History({ bike }: { bike: Bike }) {
  const confirm = useConfirm();
  const remove = useBikeMutation(
    (e: MaintenanceEvent) => deleteMaintenance(bike.id, e.id),
    'Failed to delete'
  );
  const askDelete = async (e: MaintenanceEvent) => {
    const ok = await confirm({
      title: `Delete "${EVENT_LABEL[e.kind]}" from ${formatDate(e.at)}?`,
      message: 'A reminder it completed opens again.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (ok) remove.mutate(e);
  };
  if (bike.events.length === 0)
    return <p className="mt-3 text-xs text-faint">Nothing logged yet.</p>;
  return (
    <ul className="mt-3 divide-y divide-line text-sm">
      {bike.events.map((e) => (
        <li key={e.id} className="flex items-center gap-2 py-1.5">
          <span className="tnum w-28 shrink-0 text-xs text-muted">{formatDate(e.at)}</span>
          <span className="min-w-0 flex-1 truncate">
            {EVENT_LABEL[e.kind]}
            {e.kind === 'measure' && (
              <span className="text-muted">
                {' '}
                {e.value_pct == null ? '(fine)' : pct(e.value_pct)}
              </span>
            )}
            {e.note && <span className="text-faint"> · {e.note}</span>}
          </span>
          {e.task_id && (
            <span title="Logged from a todo" className="text-faint">
              <Link2 aria-label="Logged from a todo" className="size-3.5" />
            </span>
          )}
          <IconButton label="Delete entry" onClick={() => askDelete(e)}>
            <Trash2 className="size-3.5" />
          </IconButton>
        </li>
      ))}
    </ul>
  );
}
