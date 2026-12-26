import { useState, type FormEvent, type ReactNode } from 'react';
import { logMaintenance, type Bike, type MaintenanceEventKind } from '../../api';
import { Button } from '../ui/Button';
import { inputClass } from '../ui/fields';
import { fromLocalInput, toLocalInput } from './bikeFormat';
import { useBikeMutation } from './useBikeMutation';

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted">
      {label}
      {children}
    </label>
  );
}

export function FormBox({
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

export function LogForm({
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
