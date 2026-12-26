import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { formatLocation, parseLocation, useAppLocation } from '../src/nav';

describe('app location', () => {
  beforeEach(() => window.history.replaceState(null, '', '/'));

  it('round-trips a tab with a selected ride in its route', () => {
    const location = { tab: 'routes', routeId: 'r 1', rideId: 'x&y' } as const;
    expect(parseLocation(formatLocation(location))).toEqual(location);
  });

  it('links to a climb', () => {
    expect(parseLocation('#/climbs?climb=7')).toMatchObject({ tab: 'climbs', climbId: 7 });
    expect(parseLocation('#/climbs?climb=x').climbId).toBeUndefined();
  });

  it('accepts the short link used by the task feed and ignores unknown tabs', () => {
    expect(parseLocation('#bikes').tab).toBe('bikes');
    expect(parseLocation('#/nope')).toEqual({ tab: null, routeId: null, rideId: null });
    expect(parseLocation('')).toEqual({ tab: null, routeId: null, rideId: null });
  });

  it('adds history entries unless asked to replace', () => {
    const { result } = renderHook(() => useAppLocation());
    const before = window.history.length;
    act(() => result.current[1]({ tab: 'rides', routeId: null, rideId: 'a' }));
    expect(result.current[0].rideId).toBe('a');
    expect(window.history.length).toBe(before + 1);
    act(() => result.current[1]({ tab: 'rides', routeId: null, rideId: 'b' }, { replace: true }));
    expect(result.current[0].rideId).toBe('b');
    expect(window.history.length).toBe(before + 1);
  });
});
