import { USER_SEARCH_MIN, type AdminUser, type UserRole } from '@solecheck/contracts';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchUser, fetchUsers, setUserRole, type UsersFilter } from '../../api/admin';
import { useSession } from '../../auth/session';
import { visitorKey } from '../listing-detail/useListing';
import { useStep } from '../steps/useStep';

const USERS = 'admin-users';
const USER = 'admin-user';

const userKey = (id: string, visitor: string) => [USER, visitor, id] as const;

/** Whether there is anything to ask the server for: it never lists all the customers. */
export const isAsking = ({ q, onlyAdmins }: UsersFilter): boolean =>
  q === '' ? onlyAdmins : q.length >= USER_SEARCH_MIN;

export function useUsers(filter: UsersFilter) {
  const { state, withToken } = useSession();
  const query = useInfiniteQuery({
    queryKey: [USERS, visitorKey(state), filter],
    queryFn: ({ pageParam }) => withToken((token) => fetchUsers(token, filter, pageParam)),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
  return { query, users: query.data?.pages.flatMap((page) => page.items) ?? [] };
}

export function useUser(id: string) {
  const { state, withToken } = useSession();
  return useQuery({
    queryKey: userKey(id, visitorKey(state)),
    queryFn: () => withToken((token) => fetchUser(token, id)),
  });
}

export function useRoleChange(id: string) {
  const { state, refresh: reloadMe } = useSession();
  const client = useQueryClient();
  const { busy, run } = useStep<AdminUser>({
    onDone: (user) => {
      client.setQueryData(userKey(id, visitorKey(state)), user);
    },
    refresh: () => {
      for (const key of [USERS, USER]) void client.invalidateQueries({ queryKey: [key] });
    },
  });
  return {
    busy,
    setRole: async (role: UserRole) => {
      const result = await run({ request: role, send: (token) => setUserRole(token, id, role) });
      // It is us who is not an administrator any more; the gate has to know.
      if (result?.outcome === 'failed' && result.code === 'forbidden') void reloadMe();
      return result;
    },
  };
}
