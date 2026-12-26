import { useMutation, useQueryClient } from '@tanstack/react-query';
import { errorMessage, rateRoute, type RouteDetail, type RouteRating } from '../api';
import { invalidateRouteData, qk } from '../queryKeys';
import { useToast } from './Toast';

/** Rates a route; the open route page shows the new rating right away. */
export function useRateRoute(routeId: string): (rating: RouteRating) => void {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { mutate } = useMutation({
    mutationFn: (rating: RouteRating) => rateRoute(routeId, rating),
    onMutate: (rating) =>
      queryClient.setQueryData<RouteDetail>(qk.route(routeId), (r) => r && { ...r, ...rating }),
    onError: (e) => toast.show(errorMessage(e), 'error'),
    onSettled: () => invalidateRouteData(queryClient),
  });
  return mutate;
}
