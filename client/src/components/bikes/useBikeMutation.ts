import { useMutation, useQueryClient } from '@tanstack/react-query';
import { errorMessage } from '../../api';
import { qk } from '../../queryKeys';
import { useToast } from '../Toast';

export function useBikeMutation<A>(
  fn: (args: A) => Promise<unknown>,
  failure: string,
  done?: () => void
) {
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
