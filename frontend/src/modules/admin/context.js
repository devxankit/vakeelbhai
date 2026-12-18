import { createContext, useContext, useEffect, useState } from 'react'
import { adminApi } from '@/lib/api'

export const AdminCtx = createContext(null)
/** { admin, isSuper, setAdmin, logout } */
export const useAdmin = () => useContext(AdminCtx)

/** Load data from the admin API with loading and error state. */
export function useAdminData(path) {
  const [state, setState] = useState({ path, data: null, meta: null, error: null, loading: true })
  const [n, setN] = useState(0)
  useEffect(() => {
    let live = true
    setState((s) => (s.path === path ? { ...s, loading: true, error: null } : { path, data: null, meta: null, error: null, loading: true }))
    adminApi(path)
      .then((j) => live && setState({ path, data: j.data, meta: j.meta ?? null, error: null, loading: false }))
      .catch((e) => live && setState({ path, data: null, meta: null, error: e.message, loading: false }))
    return () => {
      live = false
    }
  }, [path, n])
  const current = state.path === path
  return {
    data: current ? state.data : null,
    meta: current ? state.meta : null,
    error: current ? state.error : null,
    loading: current ? state.loading : true,
    reload: () => setN((x) => x + 1),
    setData: (data) => setState((s) => ({ ...s, data })),
  }
}
