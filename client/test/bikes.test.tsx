import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Bike } from '../src/api';
import BikesView from '../src/components/bikes/BikesView';
import GarageStrip from '../src/components/bikes/GarageStrip';
import { ToastProvider } from '../src/components/Toast';

vi.mock('../src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/api')>()),
  getBikes: vi.fn(),
  createBike: vi.fn(),
  updateBike: vi.fn(),
  logMaintenance: vi.fn(),
  deleteMaintenance: vi.fn(),
}));
const api = await import('../src/api');

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
}

const gravel: Bike = {
  id: 1,
  name: 'Gravel bike',
  category: 'gravel',
  wax_interval_km: 200,
  measure_interval_km: 1000,
  replace_at_pct: 0.5,
  retired_at: null,
  created_at: '2026-11-01T10:00:00.000Z',
  status: {
    wax: { since: '2026-11-10T10:00:00.000Z', km: 170, share: 0.85, interval_km: 200 },
    chain: {
      installed_at: '2026-06-01T10:00:00.000Z',
      km: 1500,
      last_reading: { at: '2026-10-01T10:00:00.000Z', value_pct: 0.25 },
      km_since_measure: 400,
      remaining_km_estimate: 1100,
    },
  },
  unassigned_rides: 2,
  open_tasks: [
    {
      id: 'wax-1-3',
      bike_id: 1,
      kind: 'wax',
      title: 'Wax chain – Gravel bike',
      notes: '',
      status: 'open',
      created_at: '2026-11-20T10:00:00.000Z',
      closed_at: null,
    },
  ],
  events: [],
};

describe('BikesView', () => {
  beforeEach(() => {
    vi.mocked(api.getBikes).mockResolvedValue([gravel]);
    vi.mocked(api.logMaintenance).mockResolvedValue(gravel);
    vi.mocked(api.createBike).mockResolvedValue(gravel);
  });

  it('shows wax use, chain figures, open reminders and uncounted rides', async () => {
    render(<BikesView />, { wrapper });
    const card = await screen.findByRole('region', { name: 'Gravel bike' });
    expect(within(card).getByRole('meter')).toHaveAttribute('aria-valuenow', '85');
    expect(within(card).getByText('170 km')).toBeInTheDocument();
    expect(within(card).getByText('Wax chain')).toBeInTheDocument();
    expect(within(card).getByText(/2 rides without a bike type/)).toBeInTheDocument();
    expect(within(card).getByText('0.25')).toBeInTheDocument();
  });

  it('logs a checker reading', async () => {
    const user = userEvent.setup();
    render(<BikesView />, { wrapper });
    const card = await screen.findByRole('region', { name: 'Gravel bike' });
    await user.click(within(card).getByRole('button', { name: 'Measured…' }));
    await user.type(within(card).getByLabelText(/Checker reading/), '0,4');
    await user.click(within(card).getByRole('button', { name: 'Save' }));
    expect(api.logMaintenance).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ kind: 'measure', value_pct: 0.4, at: expect.any(String) })
    );
  });

  it('shows the garage strip and opens the Bikes tab when clicked', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    render(<GarageStrip onOpen={onOpen} />, { wrapper });
    const row = await screen.findByRole('button', { name: /Gravel bike/ });
    expect(row).toHaveAccessibleName(/170 km of 200 km/);
    expect(row).toHaveAccessibleName(/1,500 km/);
    expect(row).toHaveTextContent('170/200');
    expect(row).toHaveTextContent('chain 1500 km');
    await user.click(row);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('prompts to add a bike when none are configured', async () => {
    vi.mocked(api.getBikes).mockResolvedValue([]);
    const user = userEvent.setup();
    const onOpen = vi.fn();
    render(<GarageStrip onOpen={onOpen} />, { wrapper });
    await user.click(await screen.findByRole('button', { name: /Add a bike to track/ }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('adds a bike for a free ride type with the last wax date', async () => {
    const user = userEvent.setup();
    render(<BikesView />, { wrapper });
    await user.click(await screen.findByRole('button', { name: 'Add bike' }));
    await user.type(screen.getByLabelText('Name'), 'Zwift bike');
    await user.selectOptions(screen.getByLabelText('Counts'), 'indoor');
    await user.click(screen.getByRole('button', { name: 'Add bike' }));
    expect(api.createBike).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Zwift bike',
        category: 'indoor',
        waxed_at: expect.any(String),
        chain_installed_at: undefined,
        wax_interval_km: undefined,
      })
    );
  });
});
