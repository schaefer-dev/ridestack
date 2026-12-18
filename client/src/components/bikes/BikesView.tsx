import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link2, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import {
  BIKE_CATEGORIES,
  createBike,
  deleteMaintenance,
  errorMessage,
  getBikes,
  logMaintenance,
  updateBike,
  type Bike,
  type BikeCategory,
  type MaintenanceEvent,
  type MaintenanceEventKind,
} from '../../api';
import { formatDate, formatRelative } from '../../format';
import { qk } from '../../queryKeys';
import { useToast } from '../Toast';
import { Button, IconButton } from '../ui/Button';
import { useConfirm } from '../ui/Confirm';
import { cx } from '../ui/cx';
import { inputClass, Select } from '../ui/fields';
import { Figure } from '../ui/Metrics';
import { EmptyState, SkeletonRows } from '../ui/states';
import { CATEGORY, toLocalInput } from './bikeFormat';

const EVENT_LABEL: Record<MaintenanceEventKind, string> = {
  wax: 'Waxed',
  measure: 'Measured',
  chain_replaced: 'New chain',
};

const fromLocalInput = (v: string) => new Date(v).toISOString();
const km = (v: number | null) => (v == null ? '–' : `${Math.round(v).toLocaleString('en-GB')} km`);
const pct = (v: number) => `${Number(v.toFixed(2))} %`;

function useBikeMutation<A>(fn: (args: A) => Promise<unknown>, failure: string, done?: () => void) {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      done?.();
      return queryClient.invalidateQueries({ queryKey: qk.bikes() });
    },
    onError: (e) => toast.show(`${failure}: ${errorMessage(e)}`, 'error'),
  });
}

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

export function CategoryDot({ category }: { category: BikeCategory }) {
  return (
    <span
      aria-hidden
      className="inline-block size-2 shrink-0 rounded-full"
      style={{ backgroundColor: CATEGORY[category].color }}
    />
  );
}

function BikeCard({ bike }: { bike: Bike }) {
  const [form, setForm] = useState<MaintenanceEventKind | 'edit' | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const { wax, chain } = bike.status;
  const share = wax.share ?? 0;
  const tone = share >= 1 ? 'bg-danger' : share >= 0.8 ? 'bg-warn' : 'bg-signal';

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

      <div className="mt-3">
        <div className="flex items-baseline justify-between gap-2 text-xs">
          <span className="shrink-0 text-muted">Wax</span>
          <span className="tnum min-w-0 text-right text-muted">
            {wax.km == null ? (
              'no wax logged yet'
            ) : (
              <>
                <span className="font-semibold text-fg">{km(wax.km)}</span> of {km(wax.interval_km)}{' '}
                · waxed {formatRelative(wax.since)}
              </>
            )}
          </span>
        </div>
        <div
          role="meter"
          aria-label={`Wax used on ${bike.name}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(share * 100)}
          className="mt-1 h-1.5 overflow-hidden rounded-full bg-line"
        >
          <div className={cx('h-full', tone)} style={{ width: `${Math.min(share, 1) * 100}%` }} />
        </div>
      </div>

      <dl className="mt-3 grid grid-cols-3 gap-2">
        <Figure label="Chain" value={km(chain.km)} />
        <Figure
          label="Last reading"
          value={chain.last_reading ? pct(chain.last_reading.value_pct) : '–'}
        />
        <Figure
          label="Est. left"
          value={chain.remaining_km_estimate == null ? '–' : `≈ ${km(chain.remaining_km_estimate)}`}
        />
      </dl>

      {bike.open_tasks.length > 0 && (
        <ul className="mt-3 space-y-1">
          {bike.open_tasks.map((t) => (
            <li key={t.id} className="flex items-center gap-2 text-sm text-warn">
              <span aria-hidden className="size-1.5 rounded-full bg-warn" />
              <span className="min-w-0">{t.title.replace(` – ${bike.name}`, '')}</span>
            </li>
          ))}
        </ul>
      )}
      {bike.unassigned_rides > 0 && (
        <p className="mt-2 text-xs text-faint">
          {bike.unassigned_rides} ride{bike.unassigned_rides === 1 ? '' : 's'} without a bike type
          since the last wax {bike.unassigned_rides === 1 ? 'is' : 'are'} not counted.
        </p>
      )}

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

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted">
      {label}
      {children}
    </label>
  );
}

function FormBox({
  onSubmit,
  children,
  actions,
}: {
  onSubmit(): void;
  children: ReactNode;
  actions: ReactNode;
}) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit();
  };
  return (
    <form onSubmit={submit} className="mt-3 rounded-md border border-line bg-panel p-3">
      <div className="grid grid-cols-1 gap-2.5">{children}</div>
      <div className="mt-3 flex flex-wrap justify-end gap-2">{actions}</div>
    </form>
  );
}

function LogForm({
  bike,
  kind,
  onDone,
}: {
  bike: Bike;
  kind: MaintenanceEventKind;
  onDone(): void;
}) {
  const [at, setAt] = useState(() => toLocalInput(new Date()));
  const [reading, setReading] = useState('');
  const save = useBikeMutation(
    () =>
      logMaintenance(bike.id, {
        kind,
        at: fromLocalInput(at),
        value_pct: kind === 'measure' && reading ? Number(reading.replace(',', '.')) : null,
      }),
    'Failed to save',
    onDone
  );
  return (
    <FormBox
      onSubmit={() => save.mutate(undefined)}
      actions={
        <>
          <Button size="sm" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
          <Button size="sm" variant="primary" type="submit" disabled={!at || save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <Field label={kind === 'chain_replaced' ? 'New chain installed (and waxed) at' : 'When'}>
        <input
          type="datetime-local"
          required
          value={at}
          onChange={(e) => setAt(e.target.value)}
          className={inputClass}
          data-autofocus
        />
      </Field>
      {kind === 'measure' && (
        <Field label="Checker reading (%), empty = fine">
          <input
            inputMode="decimal"
            pattern="[0-9]+([.,][0-9]+)?"
            placeholder={`limit ${bike.replace_at_pct}`}
            value={reading}
            onChange={(e) => setReading(e.target.value)}
            className={inputClass}
          />
        </Field>
      )}
    </FormBox>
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
